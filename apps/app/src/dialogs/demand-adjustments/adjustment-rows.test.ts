import {
  CONSTANT_PATTERN,
  type DemandAdjustment,
  type DemandDistribution,
  type DemandPatternKey,
  type PatternAverages,
  type Patterns,
} from "@epanet-js/hydraulic-model";
import {
  type AdjustmentRow,
  applyRowEdits,
  buildAdjustmentRows,
  constantLastSortingFn,
  existingPatternKeys,
  sortPatternKeys,
  unadjustedKeys,
} from "./adjustment-rows";

const RESIDENTIAL = 1;
const LEAKAGE = 2;
const INDUSTRIAL = 3;

const labels: Record<string, string> = {
  [RESIDENTIAL]: "RESIDENTIAL",
  [LEAKAGE]: "LEAKAGE",
  [INDUSTRIAL]: "INDUSTRIAL",
  [CONSTANT_PATTERN]: "Constant",
};
const labelOf = (key: DemandPatternKey) => labels[String(key)];

const distribution: DemandDistribution = new Map<DemandPatternKey, number>([
  [RESIDENTIAL, 10],
  [LEAKAGE, 30],
  [INDUSTRIAL, 20],
  [CONSTANT_PATTERN, 4],
]);
const averages: PatternAverages = new Map<DemandPatternKey, number>([
  [RESIDENTIAL, 1.5],
  [LEAKAGE, 1],
  [INDUSTRIAL, 1],
  [CONSTANT_PATTERN, 1],
]);

const maxDay: DemandAdjustment = {
  id: "max-day",
  version: "v1",
  label: "Max day",
  defaultFactor: 0.5,
  byPattern: { [RESIDENTIAL]: { factor: 2 } },
};

const rowsFor = (keys: DemandPatternKey[], adjustment = maxDay) =>
  buildAdjustmentRows(keys, adjustment, distribution, labelOf);

const edit = (
  rows: AdjustmentRow[],
  key: DemandPatternKey,
  change: Partial<AdjustmentRow>,
) => rows.map((row) => (row.key === key ? { ...row, ...change } : row));

describe("sortPatternKeys", () => {
  it("sorts patterns by label and puts constant demands last", () => {
    expect(
      sortPatternKeys(
        [CONSTANT_PATTERN, RESIDENTIAL, LEAKAGE, INDUSTRIAL],
        labelOf,
      ),
    ).toEqual([INDUSTRIAL, LEAKAGE, RESIDENTIAL, CONSTANT_PATTERN]);
  });
});

describe("existingPatternKeys", () => {
  it("leaves out patterns that are no longer in the model", () => {
    const patterns: Patterns = new Map([
      [
        RESIDENTIAL,
        { id: RESIDENTIAL, label: "RESIDENTIAL", multipliers: [1] },
      ],
    ]);

    expect(
      existingPatternKeys([RESIDENTIAL, LEAKAGE, CONSTANT_PATTERN], patterns),
    ).toEqual([RESIDENTIAL, CONSTANT_PATTERN]);
  });
});

describe("unadjustedKeys", () => {
  it("lists the patterns with demand that have no row", () => {
    expect(unadjustedKeys(distribution, [RESIDENTIAL, LEAKAGE])).toEqual([
      INDUSTRIAL,
      CONSTANT_PATTERN,
    ]);
  });
});

describe("applyRowEdits", () => {
  it("sets a typed factor as the pattern's own", () => {
    const rows = rowsFor([RESIDENTIAL, LEAKAGE]);

    const result = applyRowEdits(
      maxDay,
      rows,
      edit(rows, LEAKAGE, { factor: 1.2 }),
      averages,
    );

    expect(result.byPattern).toEqual({
      [RESIDENTIAL]: { factor: 2 },
      [LEAKAGE]: { factor: 1.2 },
    });
  });

  it("drops the rule when a factor is cleared, so the fallback applies", () => {
    const rows = rowsFor([RESIDENTIAL]);

    const result = applyRowEdits(
      maxDay,
      rows,
      edit(rows, RESIDENTIAL, { factor: null }),
      averages,
    );

    expect(result.byPattern).toBeUndefined();
  });

  it("turns a typed average demand into the factor that gives it", () => {
    const rows = rowsFor([RESIDENTIAL]);

    const result = applyRowEdits(
      maxDay,
      rows,
      edit(rows, RESIDENTIAL, { average: 45 }),
      averages,
    );

    expect(result.byPattern).toEqual({ [RESIDENTIAL]: { factor: 3 } });
  });

  it("ignores rows that were not in the table, such as ones a paste added", () => {
    const rows = rowsFor([RESIDENTIAL]);
    const pasted: AdjustmentRow = {
      key: -1,
      label: "",
      base: 0,
      factor: 4,
      average: null,
    };

    const result = applyRowEdits(maxDay, rows, [...rows, pasted], averages);

    expect(result).toBe(maxDay);
  });
});

describe("constantLastSortingFn", () => {
  const rows: { key: DemandPatternKey; base: number }[] = [
    { key: RESIDENTIAL, base: 10 },
    { key: CONSTANT_PATTERN, base: 1 },
    { key: LEAKAGE, base: 30 },
  ];
  const sortingFn = constantLastSortingFn(rows);
  const rowAt = (index: number) =>
    ({ index, getValue: () => rows[index].base }) as unknown as Parameters<
      typeof sortingFn
    >[0];
  const sortedKeys = () =>
    [0, 1, 2]
      .sort((a, b) => sortingFn(rowAt(a), rowAt(b), "base"))
      .map((index) => rows[index].key);

  it("sorts constant demands after every pattern, whatever their value", () => {
    expect(sortedKeys()).toEqual([RESIDENTIAL, LEAKAGE, CONSTANT_PATTERN]);
  });
});
