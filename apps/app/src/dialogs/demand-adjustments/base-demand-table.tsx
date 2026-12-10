import { useMemo } from "react";
import { useAtomValue } from "jotai";
import {
  type DemandDistribution,
  type DemandPatternKey,
  type PatternAverages,
  totalBaseDemand,
} from "@epanet-js/hydraulic-model";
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
  constantLastSortingFn,
  fixedWidth,
  patternLabel,
  sortPatternKeys,
} from "./adjustment-rows";

const DECIMALS = 3;

type BaseRow = {
  key: DemandPatternKey;
  label: string;
  base: number;
  average: number;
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
      const base = distribution.get(key) ?? 0;
      return {
        key,
        label: labelOf(key),
        base,
        average: base * (averages.get(key) ?? 1),
      };
    });
  }, [distribution, averages, patterns, constantLabel]);

  const columns: GridColumn<BaseRow>[] = useMemo(() => {
    const sortingFn = constantLastSortingFn(rows);
    return [
      {
        ...textColumn("label", {
          header: translate("demandAdjustments.patternColumn"),
          size: 200,
          isReadOnly: true,
        }),
        sortingFn,
      },
      {
        ...fixedWidth(
          floatColumn("base", {
            header: `${translate("demandAdjustments.baseColumn")} (${flowUnit})`,
            size: 128,
            isReadOnly: true,
            decimals: DECIMALS,
          }),
        ),
        sortingFn,
      },
      {
        ...fixedWidth(
          floatColumn("average", {
            header: `${translate("demandAdjustments.averageDemandColumn")} (${flowUnit})`,
            size: 128,
            isReadOnly: true,
            decimals: DECIMALS,
          }),
        ),
        sortingFn,
      },
    ];
  }, [translate, flowUnit, rows]);

  const format = (value: number) =>
    localizeDecimal(value, { decimals: DECIMALS });
  const totalAverage = rows.reduce((total, row) => total + row.average, 0);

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
        base: format(totalBaseDemand(distribution)),
        average: format(totalAverage),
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
