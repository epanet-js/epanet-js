import {
  CONSTANT_PATTERN,
  type DemandPatternKey,
} from "@epanet-js/hydraulic-model";
import {
  patternNameSortingFn,
  sortPatternKeys,
  withPatternNameSorting,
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

describe("patternNameSortingFn", () => {
  const rows: { key: DemandPatternKey; label: string }[] = [
    { key: RESIDENTIAL, label: "RESIDENTIAL" },
    { key: CONSTANT_PATTERN, label: "Constant" },
    { key: LEAKAGE, label: "LEAKAGE" },
  ];
  const sortingFn = patternNameSortingFn(rows);
  const rowAt = (index: number) =>
    ({ index }) as unknown as Parameters<typeof sortingFn>[0];

  it("sorts constant demands as if their pattern had an empty name", () => {
    expect(
      [0, 1, 2]
        .sort((a, b) => sortingFn(rowAt(a), rowAt(b), "label"))
        .map((index) => rows[index].key),
    ).toEqual([CONSTANT_PATTERN, LEAKAGE, RESIDENTIAL]);
  });
});

describe("withPatternNameSorting", () => {
  it("sorts only the pattern column by name", () => {
    const rows = [{ key: RESIDENTIAL, label: "RESIDENTIAL", base: 10 }];
    const columns = withPatternNameSorting(
      [{ accessorKey: "label" }, { accessorKey: "base" }],
      rows,
    );

    expect(columns[0].sortingFn).toBeInstanceOf(Function);
    expect(columns[1].sortingFn).toBeUndefined();
  });
});
