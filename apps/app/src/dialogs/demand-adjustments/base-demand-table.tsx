import { useMemo } from "react";
import {
  type DemandDistribution,
  type PatternAverages,
} from "src/hydraulic-model/demand-adjustments";
import { useAtomValue } from "jotai";
import { type DemandPatternKey } from "@epanet-js/hydraulic-model";
import { localizeDecimal } from "@epanet-js/i18n";
import {
  DataGrid,
  type ExtraRow,
  type GridColumn,
  floatColumn,
  textColumn,
} from "src/components/data-grid";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { projectSettingsAtom } from "src/state/project-settings";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import {
  withPatternNameSorting,
  fixedWidth,
  wrappedHeader,
  patternLabel,
  sortPatternKeys,
} from "./adjustment-rows";

const DECIMALS = 3;

type BaseRow = {
  key: DemandPatternKey;
  label: string;
  averageDemand: number;
};

type BaseDemandTableProps = {
  distribution: DemandDistribution;
  averages: PatternAverages;
};

export const BaseDemandTable = ({
  distribution,
  averages,
}: BaseDemandTableProps) => {
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const projectSettings = useAtomValue(projectSettingsAtom);
  const { patterns } = useAtomValue(stagingModelDerivedAtom);
  const flowUnit = translateUnit(projectSettings.units.flow);
  const constantLabel = translate("constant");

  const rows: BaseRow[] = useMemo(() => {
    const labelOf = (key: DemandPatternKey) =>
      patternLabel(key, patterns, constantLabel);
    return sortPatternKeys([...distribution.keys()], labelOf).map((key) => {
      return {
        key,
        label: labelOf(key),
        averageDemand: (distribution.get(key) ?? 0) * (averages.get(key) ?? 1),
      };
    });
  }, [distribution, averages, patterns, constantLabel]);

  const columns: GridColumn<BaseRow>[] = useMemo(() => {
    return withPatternNameSorting<BaseRow, GridColumn<BaseRow>>(
      [
        textColumn("label", {
          header: translate("demandAdjustments.patternColumn"),
          size: 200,
          isReadOnly: true,
        }),
        fixedWidth(
          wrappedHeader(
            floatColumn("averageDemand", {
              header: `${translate("demandAdjustments.averageDemand")} (${flowUnit})`,
              size: 128,
              isReadOnly: true,
              decimals: DECIMALS,
            }),
          ),
        ),
      ],
      rows,
    );
  }, [translate, flowUnit, rows]);

  const format = (value: number) =>
    localizeDecimal(value, { decimals: DECIMALS });
  const totalAverage = rows.reduce(
    (total, row) => total + row.averageDemand,
    0,
  );

  const footerRows: ExtraRow[] = [
    {
      id: "total",
      className: "bg-base font-semibold border-t border-base",
      cells: {
        label: (
          <>
            {translate("demandAdjustments.total")}
            <span className="font-normal text-subtle">
              &nbsp;({rows.length})
            </span>
          </>
        ),
        averageDemand: format(totalAverage),
      },
    },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <DataGrid
        variant="form"
        data={rows}
        columns={columns}
        onChange={() => {}}
        createRow={() => rows[0]}
        getRowId={(row) => String(row.key)}
        sortable
        readOnly
        footerRows={footerRows}
      />
    </div>
  );
};
