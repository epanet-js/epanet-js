import type { SortingFn } from "@tanstack/react-table";
import {
  CONSTANT_PATTERN,
  type DemandPatternKey,
  type Patterns,
} from "@epanet-js/hydraulic-model";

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

const sortName = (row: { key: DemandPatternKey; label: string }) =>
  row.key === CONSTANT_PATTERN ? "" : row.label;

export const patternNameSortingFn =
  <TRow extends { key: DemandPatternKey; label: string }>(
    rows: TRow[],
  ): SortingFn<TRow> =>
  (a, b) =>
    sortName(rows[a.index]).localeCompare(sortName(rows[b.index]));

export const withPatternNameSorting = <
  TRow extends { key: DemandPatternKey; label: string },
  TColumn extends object,
>(
  columns: TColumn[],
  rows: TRow[],
): (TColumn & { sortingFn?: SortingFn<TRow> })[] => {
  const sortingFn = patternNameSortingFn(rows);
  return columns.map((column) =>
    "accessorKey" in column && column.accessorKey === "label"
      ? { ...column, sortingFn }
      : column,
  );
};

export const fixedWidth = <TColumn extends { meta?: object }>(
  column: TColumn,
): TColumn => ({ ...column, meta: { ...column.meta, grow: false } });

export const wrappedHeader = <TColumn extends { meta?: object }>(
  column: TColumn,
): TColumn => ({ ...column, meta: { ...column.meta, wrapHeader: true } });
