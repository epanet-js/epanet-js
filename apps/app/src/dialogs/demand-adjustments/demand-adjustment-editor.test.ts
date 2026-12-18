import {
  CONSTANT_PATTERN,
  type DemandAdjustment,
  type DemandPatternKey,
  type Patterns,
} from "@epanet-js/hydraulic-model";
import {
  type DemandDistribution,
  type PatternAverages,
} from "src/hydraulic-model/demand-adjustments";
import {
  type AdjustmentRow,
  applyRowEdits,
  buildAdjustmentRows,
  existingPatternKeys,
  swapOptions,
  unadjustedKeys,
} from "./demand-adjustment-editor";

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
  buildAdjustmentRows(keys, adjustment, distribution, averages, labelOf);

const edit = (
  rows: AdjustmentRow[],
  key: DemandPatternKey,
  change: Partial<AdjustmentRow>,
) => rows.map((row) => (row.key === key ? { ...row, ...change } : row));

describe("buildAdjustmentRows", () => {
  it("gives each pattern its base demand scaled by the pattern's average multiplier", () => {
    const rows = rowsFor([RESIDENTIAL, CONSTANT_PATTERN]);

    expect(rows.map((row) => row.averageDemand)).toEqual([15, 4]);
  });

  it("gives a swapped pattern its base demand averaged over the pattern it swaps to", () => {
    const swapped: DemandAdjustment = {
      ...maxDay,
      byPattern: { [LEAKAGE]: { swapTo: RESIDENTIAL } },
    };

    expect(rowsFor([LEAKAGE], swapped)[0].averageDemand).toEqual(30 * 1.5);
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

describe("swapOptions", () => {
  const patterns: Patterns = new Map([
    [
      RESIDENTIAL,
      {
        id: RESIDENTIAL,
        label: "RESIDENTIAL",
        type: "demand",
        multipliers: [],
      },
    ],
    [
      LEAKAGE,
      { id: LEAKAGE, label: "LEAKAGE", type: "demand", multipliers: [] },
    ],
    [INDUSTRIAL, { id: INDUSTRIAL, label: "INDUSTRIAL", multipliers: [] }],
  ]);

  it("offers the demand patterns by name and the constant pattern last", () => {
    expect(swapOptions(patterns, labelOf).map((o) => o.value)).toEqual([
      LEAKAGE,
      RESIDENTIAL,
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

  it("turns a typed scaled demand into the factor that gives it", () => {
    const rows = rowsFor([RESIDENTIAL]);

    const result = applyRowEdits(
      maxDay,
      rows,
      edit(rows, RESIDENTIAL, { scaled: 45 }),
      averages,
    );

    expect(result.byPattern).toEqual({ [RESIDENTIAL]: { factor: 3 } });
  });

  it("sets a picked pattern as the pattern's swap and keeps its factor", () => {
    const rows = rowsFor([RESIDENTIAL]);

    const result = applyRowEdits(
      maxDay,
      rows,
      edit(rows, RESIDENTIAL, { swapTo: LEAKAGE }),
      averages,
    );

    expect(result.byPattern).toEqual({
      [RESIDENTIAL]: { factor: 2, swapTo: LEAKAGE },
    });
  });

  it("clears the swap when no change is picked", () => {
    const swapped: DemandAdjustment = {
      ...maxDay,
      byPattern: { [RESIDENTIAL]: { swapTo: CONSTANT_PATTERN } },
    };
    const rows = rowsFor([RESIDENTIAL], swapped);

    const result = applyRowEdits(
      swapped,
      rows,
      edit(rows, RESIDENTIAL, { swapTo: null }),
      averages,
    );

    expect(result.byPattern).toBeUndefined();
  });

  it("turns a typed scaled demand into a factor over the pattern it swaps to", () => {
    const swapped: DemandAdjustment = {
      ...maxDay,
      byPattern: { [RESIDENTIAL]: { swapTo: LEAKAGE } },
    };
    const rows = rowsFor([RESIDENTIAL], swapped);

    const result = applyRowEdits(
      swapped,
      rows,
      edit(rows, RESIDENTIAL, { scaled: 30 }),
      averages,
    );

    expect(result.byPattern).toEqual({
      [RESIDENTIAL]: { factor: 3, swapTo: LEAKAGE },
    });
  });

  it("ignores rows that were not in the table, such as ones a paste added", () => {
    const rows = rowsFor([RESIDENTIAL]);
    const pasted: AdjustmentRow = {
      key: -1,
      label: "",
      swapTo: null,
      base: 0,
      averageDemand: 0,
      factor: 4,
      scaled: null,
    };

    const result = applyRowEdits(maxDay, rows, [...rows, pasted], averages);

    expect(result).toBe(maxDay);
  });
});
