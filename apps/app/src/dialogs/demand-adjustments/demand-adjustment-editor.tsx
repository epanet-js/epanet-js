import { useMemo } from "react";
import { useAtomValue } from "jotai";
import {
  CONSTANT_PATTERN,
  type DemandAdjustment,
  type DemandDistribution,
  type DemandPatternKey,
  type PatternAverages,
  type Patterns,
  adjustedAverageDemand,
  factorForAverageDemand,
  ownPatternFactor,
  patternFactor,
  totalAdjustedAverageDemand,
  totalBaseDemand,
  weightedPatternFactor,
  withDefaultFactor,
  withPatternFactor,
} from "@epanet-js/hydraulic-model";
import { localizeDecimal } from "@epanet-js/i18n";
import { NumericField } from "src/components/form/numeric-field";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { projectSettingsAtom } from "src/state/project-settings";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";

const DECIMALS = 3;

type PatternRow = { key: DemandPatternKey; label: string; base: number };

const buildPatternRows = (
  distribution: DemandDistribution,
  patterns: Patterns,
  constantLabel: string,
): PatternRow[] => {
  const rows: PatternRow[] = [];
  for (const [key, base] of distribution) {
    if (key === CONSTANT_PATTERN) continue;
    const label = patterns.get(key)?.label ?? String(key);
    rows.push({ key, label, base });
  }
  rows.sort((a, b) => a.label.localeCompare(b.label));
  const constantBase = distribution.get(CONSTANT_PATTERN);
  if (constantBase !== undefined) {
    rows.push({
      key: CONSTANT_PATTERN,
      label: constantLabel,
      base: constantBase,
    });
  }
  return rows;
};

type DemandAdjustmentEditorProps = {
  distribution: DemandDistribution;
  averages: PatternAverages;
  adjustment: DemandAdjustment;
  readOnly: boolean;
  onChange: (adjustment: DemandAdjustment) => void;
};

export const DemandAdjustmentEditor = ({
  distribution,
  averages,
  adjustment,
  readOnly,
  onChange,
}: DemandAdjustmentEditorProps) => {
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const projectSettings = useAtomValue(projectSettingsAtom);
  const { patterns } = useAtomValue(stagingModelDerivedAtom);
  const flowUnit = translateUnit(projectSettings.units.flow);
  const constantLabel = translate("constant");

  const rows = useMemo(
    () => buildPatternRows(distribution, patterns, constantLabel),
    [distribution, patterns, constantLabel],
  );

  const totalBase = totalBaseDemand(distribution);
  const totalAverage = totalAdjustedAverageDemand(
    distribution,
    adjustment,
    averages,
  );
  const totalFactor = weightedPatternFactor(distribution, adjustment);

  const format = (value: number) =>
    localizeDecimal(value, { decimals: DECIMALS });

  const setPatternFactor = (key: DemandPatternKey, factor?: number) =>
    onChange(withPatternFactor(adjustment, key, factor));

  const headerCell =
    "px-3 py-2 text-left text-size-small font-medium text-subtle";
  const numericHeaderCell = `${headerCell} text-right w-32`;
  const cell = "px-3 py-1 text-size-base";
  const numericCell = `${cell} text-right tabular-nums`;
  const inputStyle = { padding: "sm", textSize: "sm" } as const;

  return (
    <div className="bg-base border rounded-base overflow-auto">
      <table className="w-full">
        <thead className="bg-panel">
          <tr className="border-b">
            <th className={headerCell}>
              {translate("demandAdjustments.patternColumn")}
            </th>
            <th className={numericHeaderCell}>
              {translate("demandAdjustments.baseColumn")} ({flowUnit})
            </th>
            <th className={numericHeaderCell}>
              {translate("demandAdjustments.factorColumn")}
            </th>
            <th className={numericHeaderCell}>
              {translate("demandAdjustments.averageDemandColumn")} ({flowUnit})
            </th>
          </tr>
          <tr className="border-b">
            <td className={`${cell} whitespace-nowrap`}>
              {translate("demandAdjustments.fallbackFactor")}
            </td>
            <td />
            <td className={numericCell}>
              <NumericField
                label={translate("demandAdjustments.fallbackFactor")}
                displayValue={
                  adjustment.defaultFactor === undefined
                    ? ""
                    : format(adjustment.defaultFactor)
                }
                placeholder={format(1)}
                disabled={readOnly}
                styleOptions={inputStyle}
                onChangeValue={(value, isEmpty) =>
                  onChange(
                    withDefaultFactor(adjustment, isEmpty ? undefined : value),
                  )
                }
              />
            </td>
            <td />
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.length === 0 && (
            <tr>
              <td
                colSpan={4}
                className={`${cell} py-4 text-center text-subtle`}
              >
                {translate("demandAdjustments.noDemands")}
              </td>
            </tr>
          )}
          {rows.map((row) => {
            const own = ownPatternFactor(adjustment, row.key);
            const factor = patternFactor(adjustment, row.key);
            const average = adjustedAverageDemand(
              row.base,
              adjustment,
              row.key,
              averages,
            );
            const averageFactor = (value: number) =>
              factorForAverageDemand(value, row.base, row.key, averages);
            return (
              <tr key={row.key}>
                <td className={cell}>{row.label}</td>
                <td className={numericCell}>{format(row.base)}</td>
                <td className={numericCell}>
                  <NumericField
                    label={`${row.label} ${translate("demandAdjustments.factorColumn")}`}
                    displayValue={own === undefined ? "" : format(own)}
                    placeholder={format(factor)}
                    disabled={readOnly}
                    styleOptions={inputStyle}
                    onChangeValue={(value, isEmpty) =>
                      setPatternFactor(row.key, isEmpty ? undefined : value)
                    }
                  />
                </td>
                <td className={numericCell}>
                  <NumericField
                    label={`${row.label} ${translate("demandAdjustments.averageDemandColumn")}`}
                    displayValue={own === undefined ? "" : format(average)}
                    placeholder={format(average)}
                    validate={(value) => averageFactor(value) !== undefined}
                    disabled={readOnly}
                    styleOptions={inputStyle}
                    onChangeValue={(value, isEmpty) =>
                      setPatternFactor(
                        row.key,
                        isEmpty ? undefined : averageFactor(value),
                      )
                    }
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="bg-panel border-t font-semibold">
          <tr>
            <td className={`${cell} py-2`}>
              {translate("demandAdjustments.total")}
            </td>
            <td className={numericCell}>{format(totalBase)}</td>
            <td className={`${numericCell} pr-5`}>×{format(totalFactor)}</td>
            <td className={`${numericCell} pr-5`}>{format(totalAverage)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};
