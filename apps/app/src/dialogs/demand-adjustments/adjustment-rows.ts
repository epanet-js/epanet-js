import type { SortingFn } from "@tanstack/react-table";
import {
  CONSTANT_PATTERN,
  type DemandAdjustment,
  type DemandDistribution,
  type DemandPatternKey,
  type PatternAverages,
  type Patterns,
  factorForAverageDemand,
  ownPatternFactor,
  withPatternFactor,
} from "@epanet-js/hydraulic-model";

export type AdjustmentRow = {
  key: DemandPatternKey;
  label: string;
  base: number;
  factor: number | null;
  average: number | null;
};

export const patternLabel = (
  key: DemandPatternKey,
  patterns: Patterns,
  constantLabel: string,
): string =>
  key === CONSTANT_PATTERN
    ? constantLabel
    : (patterns.get(key)?.label ?? String(key));

export const sortPatternKeys = (
  keys: DemandPatternKey[],
  labelOf: (key: DemandPatternKey) => string,
): DemandPatternKey[] => {
  const patternKeys = keys.filter((key) => key !== CONSTANT_PATTERN);
  patternKeys.sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
  return keys.includes(CONSTANT_PATTERN)
    ? [...patternKeys, CONSTANT_PATTERN]
    : patternKeys;
};

const toPatternKey = (key: string): DemandPatternKey =>
  key === CONSTANT_PATTERN ? CONSTANT_PATTERN : Number(key);

export const existingPatternKeys = (
  keys: DemandPatternKey[],
  patterns: Patterns,
): DemandPatternKey[] =>
  keys.filter((key) => key === CONSTANT_PATTERN || patterns.has(key));

export const ruleKeys = (adjustment: DemandAdjustment): DemandPatternKey[] =>
  Object.keys(adjustment.byPattern ?? {}).map(toPatternKey);

export const buildAdjustmentRows = (
  keys: DemandPatternKey[],
  adjustment: DemandAdjustment,
  distribution: DemandDistribution,
  labelOf: (key: DemandPatternKey) => string,
): AdjustmentRow[] =>
  keys.map((key) => ({
    key,
    label: labelOf(key),
    base: distribution.get(key) ?? 0,
    factor: ownPatternFactor(adjustment, key) ?? null,
    average: null,
  }));

export const unadjustedKeys = (
  distribution: DemandDistribution,
  keys: DemandPatternKey[],
): DemandPatternKey[] => {
  const taken = new Set(keys);
  return [...distribution.keys()].filter((key) => !taken.has(key));
};

export const applyRowEdits = (
  adjustment: DemandAdjustment,
  previous: AdjustmentRow[],
  next: AdjustmentRow[],
  averages: PatternAverages,
): DemandAdjustment => {
  const previousByKey = new Map(previous.map((row) => [row.key, row]));
  let result = adjustment;
  for (const row of next) {
    const before = previousByKey.get(row.key);
    if (!before) continue;
    if (row.average !== null) {
      const factor = factorForAverageDemand(
        row.average,
        row.base,
        row.key,
        averages,
      );
      if (factor !== undefined) {
        result = withPatternFactor(result, row.key, factor);
      }
      continue;
    }
    if (row.factor !== before.factor) {
      result = withPatternFactor(result, row.key, row.factor ?? undefined);
    }
  }
  return result;
};

const compareValues = (a: unknown, b: unknown): number => {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a ?? "").localeCompare(String(b ?? ""));
};

export const constantLastSortingFn =
  <TRow extends { key: DemandPatternKey }>(rows: TRow[]): SortingFn<TRow> =>
  (a, b, columnId) => {
    const aConstant = rows[a.index]?.key === CONSTANT_PATTERN;
    const bConstant = rows[b.index]?.key === CONSTANT_PATTERN;
    if (aConstant !== bConstant) return aConstant ? 1 : -1;
    return compareValues(a.getValue(columnId), b.getValue(columnId));
  };

export const fixedWidth = <TColumn extends { meta?: object }>(
  column: TColumn,
): TColumn => ({ ...column, meta: { ...column.meta, grow: false } });
