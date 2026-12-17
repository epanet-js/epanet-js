import { describe, it, expect } from "vitest";
import { AssetsMap } from "./assets-map";
import { CustomerPoint } from "./customer-points";
import { CustomerPointsLookup } from "./customer-points-lookup";
import { Demand, createEmptyDemands } from "./demands";
import { buildJunction } from "./test-helpers";
import {
  CONSTANT_PATTERN,
  demandAdjustmentFactor,
  computeDemandDistribution,
  withDefaultFactor,
  withPatternFactor,
  withPatternSwap,
  withoutPatternRule,
  ownPatternSwap,
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustments,
  type DemandPatternKey,
  areDemandAdjustmentListsEqual,
  demandAdjustmentDefaultFactor,
  demandAdjustmentsFromMultiplier,
  isDemandAdjustmentAvailable,
  isDemandAdjustmentLabelAvailable,
  newDemandAdjustmentId,
  buildUpdatedDemandAdjustments,
  withActiveDemandAdjustment,
  areDemandRulesEqual,
  computePatternAverages,
  totalAdjustedAverageDemand,
  adjustedAverageDemand,
  weightedPatternFactor,
  factorForAverageDemand,
  isPatternUsedByDemandAdjustments,
  resolveDemands,
  adjustedBaseDemand,
  averageAdjustedDemand,
  type DemandDistribution,
} from "./demand-adjustments";
import type { Patterns } from "./patterns";

const RESIDENTIAL = 1;
const LEAKAGE = 2;

const maxDay: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
};
const minNight: DemandAdjustment = {
  id: "min-night",
  version: "min-night-v1",
  label: "Min night",
};

describe("demandAdjustmentDefaultFactor", () => {
  it("returns the stored factor", () => {
    expect(demandAdjustmentDefaultFactor(maxDay)).toEqual(1.5);
  });

  it("falls back to 1 when unset", () => {
    expect(demandAdjustmentDefaultFactor(minNight)).toEqual(1);
  });
});

describe("demandAdjustmentsFromMultiplier", () => {
  it("has nothing to add for a multiplier of 1", () => {
    expect(demandAdjustmentsFromMultiplier(1)).toBeUndefined();
  });

  it("creates an active adjustment named after the multiplier", () => {
    const { adjustments, activeId } = demandAdjustmentsFromMultiplier(0.9)!;

    expect(adjustments).toHaveLength(1);
    expect(adjustments[0].label).toEqual("×0.9");
    expect(adjustments[0].defaultFactor).toEqual(0.9);
    expect(activeId).toEqual(adjustments[0].id);
    expect(activeId).not.toEqual(BASE_DEMAND_ADJUSTMENT_ID);
  });
});

describe("withActiveDemandAdjustment", () => {
  it("keeps a listed active adjustment", () => {
    expect(withActiveDemandAdjustment([maxDay], maxDay.id).activeId).toEqual(
      maxDay.id,
    );
  });

  it("keeps Base active", () => {
    expect(
      withActiveDemandAdjustment([maxDay], BASE_DEMAND_ADJUSTMENT_ID).activeId,
    ).toEqual(BASE_DEMAND_ADJUSTMENT_ID);
  });

  it("falls back to Base when no active adjustment is stored", () => {
    expect(withActiveDemandAdjustment([maxDay], null).activeId).toEqual(
      BASE_DEMAND_ADJUSTMENT_ID,
    );
  });

  it("falls back to Base when the active adjustment is not listed", () => {
    expect(withActiveDemandAdjustment([maxDay], "deleted").activeId).toEqual(
      BASE_DEMAND_ADJUSTMENT_ID,
    );
  });
});

describe("isDemandAdjustmentAvailable", () => {
  const demandAdjustments: DemandAdjustments = {
    adjustments: [maxDay],
    activeId: BASE_DEMAND_ADJUSTMENT_ID,
  };

  it("is true for Base", () => {
    expect(
      isDemandAdjustmentAvailable(demandAdjustments, BASE_DEMAND_ADJUSTMENT_ID),
    ).toBe(true);
  });

  it("is true for a listed adjustment", () => {
    expect(isDemandAdjustmentAvailable(demandAdjustments, maxDay.id)).toBe(
      true,
    );
  });

  it("is false for an unknown id", () => {
    expect(isDemandAdjustmentAvailable(demandAdjustments, "unknown")).toBe(
      false,
    );
  });
});

describe("buildUpdatedDemandAdjustments", () => {
  it("keeps the active adjustment when it is still listed", () => {
    const current = {
      adjustments: [maxDay],
      activeId: maxDay.id,
    };

    const { adjustments, activeId } = buildUpdatedDemandAdjustments(current, [
      maxDay,
      minNight,
    ]);

    expect(adjustments.map((adjustment) => adjustment.id)).toEqual([
      maxDay.id,
      minNight.id,
    ]);
    expect(activeId).toEqual(maxDay.id);
  });

  it("falls back to Base when the active adjustment was removed", () => {
    const current = {
      adjustments: [maxDay, minNight],
      activeId: maxDay.id,
    };

    expect(buildUpdatedDemandAdjustments(current, [minNight])).toEqual({
      adjustments: [minNight],
      activeId: BASE_DEMAND_ADJUSTMENT_ID,
    });
  });

  it("keeps Base active", () => {
    const current = {
      adjustments: [maxDay],
      activeId: BASE_DEMAND_ADJUSTMENT_ID,
    };

    expect(buildUpdatedDemandAdjustments(current, []).activeId).toEqual(
      BASE_DEMAND_ADJUSTMENT_ID,
    );
  });
});

describe("buildUpdatedDemandAdjustments versions", () => {
  const current = { adjustments: [maxDay, minNight], activeId: maxDay.id };

  it("keeps the version of an adjustment whose factors did not change", () => {
    const renamed = { ...maxDay, label: "Peak day" };

    const { adjustments } = buildUpdatedDemandAdjustments(current, [
      renamed,
      minNight,
    ]);

    expect(adjustments[0].version).toEqual(maxDay.version);
  });

  it("gives a new version to an adjustment whose factors changed", () => {
    const { adjustments } = buildUpdatedDemandAdjustments(current, [
      withPatternFactor(maxDay, RESIDENTIAL, 2),
      minNight,
    ]);

    expect(adjustments[0].version).not.toEqual(maxDay.version);
    expect(adjustments[1].version).toEqual(minNight.version);
  });

  it("gives a new adjustment a fresh version", () => {
    const added: DemandAdjustment = {
      id: "added",
      version: "added-draft",
      label: "Added",
    };

    const { adjustments } = buildUpdatedDemandAdjustments(current, [
      maxDay,
      minNight,
      added,
    ]);

    expect(adjustments[2].version).not.toEqual("added-draft");
  });

  it("does not share a version between an edited duplicate and its source", () => {
    const duplicate = withPatternFactor(
      { ...maxDay, id: "max-day-copy", label: "Max day copy" },
      RESIDENTIAL,
      2,
    );

    const { adjustments } = buildUpdatedDemandAdjustments(current, [
      maxDay,
      minNight,
      duplicate,
    ]);

    expect(adjustments[0].version).toEqual(maxDay.version);
    expect(adjustments[2].version).not.toEqual(maxDay.version);
  });
});

describe("areDemandRulesEqual", () => {
  it("is true for adjustments with the same factors and different labels", () => {
    expect(
      areDemandRulesEqual(maxDay, { ...maxDay, id: "other", label: "Other" }),
    ).toBe(true);
  });

  it("is false when a pattern factor differs", () => {
    expect(
      areDemandRulesEqual(maxDay, withPatternFactor(maxDay, LEAKAGE, 0)),
    ).toBe(false);
  });

  it("is false when a pattern swap differs", () => {
    expect(
      areDemandRulesEqual(
        maxDay,
        withPatternSwap(maxDay, LEAKAGE, RESIDENTIAL),
      ),
    ).toBe(false);
  });

  it("treats Base as equal only to Base", () => {
    expect(areDemandRulesEqual(undefined, undefined)).toBe(true);
    expect(areDemandRulesEqual(undefined, minNight)).toBe(false);
  });
});

describe("newDemandAdjustmentId", () => {
  it("returns a unique id that is not Base", () => {
    const first = newDemandAdjustmentId();
    const second = newDemandAdjustmentId();

    expect(first).not.toEqual(second);
    expect(first).not.toEqual(BASE_DEMAND_ADJUSTMENT_ID);
  });
});

describe("isDemandAdjustmentLabelAvailable", () => {
  const adjustments = [maxDay, minNight];
  const reserved = ["Base"];

  it("accepts a new label", () => {
    expect(
      isDemandAdjustmentLabelAvailable(adjustments, "Peak hour", reserved),
    ).toBe(true);
  });

  it("rejects an empty or blank label", () => {
    expect(isDemandAdjustmentLabelAvailable(adjustments, "", reserved)).toBe(
      false,
    );
    expect(isDemandAdjustmentLabelAvailable(adjustments, "   ", reserved)).toBe(
      false,
    );
  });

  it("rejects a reserved label regardless of case", () => {
    expect(
      isDemandAdjustmentLabelAvailable(adjustments, "base", reserved),
    ).toBe(false);
  });

  it("rejects an existing label regardless of case and surrounding spaces", () => {
    expect(
      isDemandAdjustmentLabelAvailable(adjustments, "  MAX DAY ", reserved),
    ).toBe(false);
  });

  it("accepts the label of the excluded adjustment", () => {
    expect(
      isDemandAdjustmentLabelAvailable(
        adjustments,
        "max day",
        reserved,
        maxDay.id,
      ),
    ).toBe(true);
  });
});

describe("areDemandAdjustmentListsEqual", () => {
  it("is true for the same adjustments", () => {
    expect(
      areDemandAdjustmentListsEqual([maxDay, minNight], [maxDay, minNight]),
    ).toBe(true);
  });

  it("treats an unset factor as 1", () => {
    expect(
      areDemandAdjustmentListsEqual(
        [minNight],
        [{ ...minNight, defaultFactor: 1 }],
      ),
    ).toBe(true);
  });

  it("is false when a label changes", () => {
    expect(
      areDemandAdjustmentListsEqual([maxDay], [{ ...maxDay, label: "Peak" }]),
    ).toBe(false);
  });

  it("is false when a factor changes", () => {
    expect(
      areDemandAdjustmentListsEqual(
        [maxDay],
        [{ ...maxDay, defaultFactor: 2 }],
      ),
    ).toBe(false);
  });

  it("is false when the order or length changes", () => {
    expect(
      areDemandAdjustmentListsEqual([maxDay, minNight], [minNight, maxDay]),
    ).toBe(false);
    expect(areDemandAdjustmentListsEqual([maxDay], [maxDay, minNight])).toBe(
      false,
    );
  });
});

describe("demandAdjustmentFactor", () => {
  const minNightFactors: DemandAdjustment = {
    ...minNight,
    defaultFactor: 0.4,
    byPattern: { [LEAKAGE]: { factor: 1 } },
  };

  it("uses the pattern's own factor", () => {
    expect(demandAdjustmentFactor(minNightFactors, LEAKAGE)).toEqual(1);
  });

  it("falls back to the default factor for a pattern without its own", () => {
    expect(demandAdjustmentFactor(minNightFactors, RESIDENTIAL)).toEqual(0.4);
  });

  it("falls back to the default factor for demands without a pattern", () => {
    expect(demandAdjustmentFactor(minNightFactors)).toEqual(0.4);
  });

  it("uses the constant pattern factor for demands without a pattern", () => {
    const adjustment = withPatternFactor(minNightFactors, CONSTANT_PATTERN, 2);

    expect(demandAdjustmentFactor(adjustment)).toEqual(2);
  });

  it("is 1 when nothing is set", () => {
    expect(demandAdjustmentFactor(minNight, RESIDENTIAL)).toEqual(1);
  });

  it("keeps an own factor of 0", () => {
    const adjustment = withPatternFactor(minNightFactors, RESIDENTIAL, 0);

    expect(demandAdjustmentFactor(adjustment, RESIDENTIAL)).toEqual(0);
  });
});

describe("withDefaultFactor", () => {
  it("sets the default factor", () => {
    expect(withDefaultFactor(minNight, 0.4).defaultFactor).toEqual(0.4);
  });

  it("removes the default factor when cleared", () => {
    expect(withDefaultFactor(maxDay, undefined)).toEqual({
      id: maxDay.id,
      version: maxDay.version,
      label: maxDay.label,
    });
  });
});

describe("withPatternFactor", () => {
  it("sets a pattern's own factor and keeps the others", () => {
    const adjustment = withPatternFactor(
      withPatternFactor(minNight, RESIDENTIAL, 1.8),
      LEAKAGE,
      1.2,
    );

    expect(adjustment.byPattern).toEqual({
      [RESIDENTIAL]: { factor: 1.8 },
      [LEAKAGE]: { factor: 1.2 },
    });
  });

  it("removes a pattern's own factor when cleared", () => {
    const adjustment = withPatternFactor(
      withPatternFactor(
        withPatternFactor(minNight, RESIDENTIAL, 1.8),
        LEAKAGE,
        1.2,
      ),
      RESIDENTIAL,
      undefined,
    );

    expect(adjustment.byPattern).toEqual({ [LEAKAGE]: { factor: 1.2 } });
  });

  it("drops the factors when the last one is cleared", () => {
    const adjustment = withPatternFactor(
      withPatternFactor(minNight, RESIDENTIAL, 1.8),
      RESIDENTIAL,
      undefined,
    );

    expect(adjustment).toEqual(minNight);
  });
});

describe("areDemandAdjustmentListsEqual with pattern factors", () => {
  it("is false when a pattern factor changes", () => {
    expect(
      areDemandAdjustmentListsEqual(
        [withPatternFactor(minNight, RESIDENTIAL, 1.8)],
        [withPatternFactor(minNight, RESIDENTIAL, 1.5)],
      ),
    ).toBe(false);
  });

  it("is false when a pattern factor is added", () => {
    expect(
      areDemandAdjustmentListsEqual(
        [minNight],
        [withPatternFactor(minNight, RESIDENTIAL, 1.8)],
      ),
    ).toBe(false);
  });

  it("is true for the same pattern factors", () => {
    expect(
      areDemandAdjustmentListsEqual(
        [withPatternFactor(minNight, RESIDENTIAL, 1.8)],
        [withPatternFactor(minNight, RESIDENTIAL, 1.8)],
      ),
    ).toBe(true);
  });
});

describe("computeDemandDistribution", () => {
  const IDS = { J1: 1, J2: 2, J3: 3, P1: 4, CP1: 5 } as const;

  const buildModel = ({
    junctionDemands,
    customerDemands = [],
    inactiveJunction = false,
  }: {
    junctionDemands: [number, Demand[]][];
    customerDemands?: Demand[];
    inactiveJunction?: boolean;
  }) => {
    const assets: AssetsMap = new Map();
    assets.set(IDS.J1, buildJunction({ id: IDS.J1 }));
    assets.set(IDS.J2, buildJunction({ id: IDS.J2 }));
    assets.set(
      IDS.J3,
      buildJunction({ id: IDS.J3, isActive: !inactiveJunction }),
    );

    const customerPointsLookup = new CustomerPointsLookup();
    const customerPoint = new CustomerPoint(IDS.CP1, [0, 0], { label: "CP1" });
    customerPoint.connect({
      pipeId: IDS.P1,
      snapPoint: [0, 0],
      junctionId: IDS.J1,
    });
    customerPointsLookup.addConnection(customerPoint);

    const demands = createEmptyDemands();
    junctionDemands.forEach(([id, list]) => demands.junctions.set(id, list));
    demands.customerPoints.set(IDS.CP1, customerDemands);

    return { assets, demands, customerPointsLookup };
  };

  it("sums junction base demands per pattern, with constant demands apart", () => {
    const distribution = computeDemandDistribution(
      buildModel({
        junctionDemands: [
          [
            IDS.J1,
            [
              { baseDemand: 5, patternId: RESIDENTIAL },
              { baseDemand: 0.4, patternId: LEAKAGE },
            ],
          ],
          [
            IDS.J2,
            [{ baseDemand: 3, patternId: RESIDENTIAL }, { baseDemand: 2 }],
          ],
        ],
      }),
    );

    expect(distribution).toEqual(
      new Map<DemandPatternKey, number>([
        [RESIDENTIAL, 8],
        [LEAKAGE, 0.4],
        [CONSTANT_PATTERN, 2],
      ]),
    );
  });

  it("adds the demands of connected customer points", () => {
    const distribution = computeDemandDistribution(
      buildModel({
        junctionDemands: [
          [IDS.J1, [{ baseDemand: 5, patternId: RESIDENTIAL }]],
        ],
        customerDemands: [{ baseDemand: 1.5, patternId: RESIDENTIAL }],
      }),
    );

    expect(distribution.get(RESIDENTIAL)).toEqual(6.5);
  });

  it("skips inactive junctions and zero demands", () => {
    const distribution = computeDemandDistribution(
      buildModel({
        junctionDemands: [
          [IDS.J2, [{ baseDemand: 0, patternId: LEAKAGE }]],
          [IDS.J3, [{ baseDemand: 7, patternId: RESIDENTIAL }]],
        ],
        inactiveJunction: true,
      }),
    );

    expect(distribution.size).toEqual(0);
  });
});

describe("average demand under an adjustment", () => {
  const patterns: Patterns = new Map([
    [
      RESIDENTIAL,
      { id: RESIDENTIAL, label: "RESIDENTIAL", multipliers: [1, 2] },
    ],
    [LEAKAGE, { id: LEAKAGE, label: "LEAKAGE", multipliers: [1] }],
  ]);
  const distribution: DemandDistribution = new Map<DemandPatternKey, number>([
    [RESIDENTIAL, 10],
    [LEAKAGE, 30],
    [CONSTANT_PATTERN, 4],
  ]);
  const averages = computePatternAverages(distribution, patterns);
  const adjustment: DemandAdjustment = {
    id: "max-day",
    version: "v1",
    label: "Max day",
    defaultFactor: 0.5,
    byPattern: { [RESIDENTIAL]: { factor: 2 } },
  };

  it("averages the multipliers of each pattern in the distribution, constant demands as 1", () => {
    expect(averages).toEqual(
      new Map<DemandPatternKey, number>([
        [RESIDENTIAL, 1.5],
        [LEAKAGE, 1],
        [CONSTANT_PATTERN, 1],
      ]),
    );
  });

  it("averages a swapped pattern's demand over the pattern it swaps to", () => {
    const swapped = withPatternSwap(adjustment, RESIDENTIAL, LEAKAGE);

    expect(adjustedAverageDemand(10, swapped, RESIDENTIAL, averages)).toEqual(
      10 * 2 * 1,
    );
  });

  it("weights the factors by the average demand after the swap", () => {
    const swapped = withPatternSwap(adjustment, RESIDENTIAL, LEAKAGE);
    const totalAverageAfterSwap = 10 * 1 + 30 + 4;

    expect(
      totalAverageAfterSwap *
        weightedPatternFactor(distribution, swapped, averages),
    ).toBeCloseTo(totalAdjustedAverageDemand(distribution, swapped, averages));
  });

  it("averages over the own pattern when the swap target does not exist", () => {
    const swapped = withPatternSwap(adjustment, RESIDENTIAL, 99);

    expect(adjustedAverageDemand(10, swapped, RESIDENTIAL, averages)).toEqual(
      10 * 2 * 1.5,
    );
  });

  it("scales each pattern's base by its factor and its average multiplier", () => {
    expect(
      totalAdjustedAverageDemand(distribution, adjustment, averages),
    ).toEqual(10 * 2 * 1.5 + 30 * 0.5 + 4 * 0.5);
  });

  it("sums only the patterns asked for", () => {
    expect(
      totalAdjustedAverageDemand(distribution, adjustment, averages, [
        CONSTANT_PATTERN,
      ]),
    ).toEqual(2);
  });

  it("weights the factor of each pattern by its average demand", () => {
    expect(
      weightedPatternFactor(distribution, adjustment, averages, [
        RESIDENTIAL,
        LEAKAGE,
      ]),
    ).toEqual((10 * 1.5 * 2 + 30 * 0.5) / (10 * 1.5 + 30));
  });

  it("gives the factor that turns the total average demand into the scaled one", () => {
    const totalAverage = 10 * 1.5 + 30 + 4;

    expect(
      totalAverage * weightedPatternFactor(distribution, adjustment, averages),
    ).toBeCloseTo(
      totalAdjustedAverageDemand(distribution, adjustment, averages),
    );
  });

  it("uses the default factor when there is no demand to weight", () => {
    expect(
      weightedPatternFactor(distribution, adjustment, averages, []),
    ).toEqual(0.5);
  });

  it("finds the factor that gives an average demand", () => {
    expect(factorForAverageDemand(30, 10, RESIDENTIAL, averages)).toEqual(2);
    expect(factorForAverageDemand(8, 4, CONSTANT_PATTERN, averages)).toEqual(2);
  });

  it("gives a factor of 0 for an average demand of 0, and none without base demand", () => {
    expect(factorForAverageDemand(0, 0, RESIDENTIAL, averages)).toEqual(0);
    expect(factorForAverageDemand(5, 0, RESIDENTIAL, averages)).toBeUndefined();
  });
});

describe("resolveDemands", () => {
  const demands: Demand[] = [
    { baseDemand: 10, patternId: RESIDENTIAL },
    { baseDemand: 4, patternId: LEAKAGE },
    { baseDemand: 2 },
  ];
  const adjustment: DemandAdjustment = {
    id: "adjusted",
    version: "v1",
    label: "Adjusted",
    defaultFactor: 0.5,
    byPattern: {
      [RESIDENTIAL]: { factor: 2 },
      [CONSTANT_PATTERN]: { factor: -1 },
    },
  };

  const patterns: Patterns = new Map([
    [RESIDENTIAL, { id: RESIDENTIAL, label: "RES", multipliers: [1, 2] }],
    [LEAKAGE, { id: LEAKAGE, label: "LEAK", multipliers: [1] }],
  ]);

  it("returns the demands as they are without an adjustment", () => {
    expect(resolveDemands(demands, undefined, patterns)).toBe(demands);
  });

  it("swaps the pattern and keeps scaling by the base pattern's factor", () => {
    const swapped = withPatternSwap(adjustment, RESIDENTIAL, LEAKAGE);

    expect(resolveDemands(demands, swapped, patterns)).toEqual([
      { baseDemand: 20, patternId: LEAKAGE },
      { baseDemand: 2, patternId: LEAKAGE },
      { baseDemand: -2 },
    ]);
  });

  it("swaps a pattern for the constant pattern", () => {
    const swapped = withPatternSwap(minNight, RESIDENTIAL, CONSTANT_PATTERN);

    expect(resolveDemands(demands, swapped, patterns)[0]).toEqual({
      baseDemand: 10,
      patternId: undefined,
    });
  });

  it("swaps the constant pattern for a pattern", () => {
    const swapped = withPatternSwap(minNight, CONSTANT_PATTERN, LEAKAGE);

    expect(resolveDemands(demands, swapped, patterns)[2]).toEqual({
      baseDemand: 2,
      patternId: LEAKAGE,
    });
  });

  it("does not chain swaps", () => {
    const chained = withPatternSwap(
      withPatternSwap(minNight, RESIDENTIAL, LEAKAGE),
      LEAKAGE,
      RESIDENTIAL,
    );

    expect(
      resolveDemands(demands, chained, patterns).map((d) => d.patternId),
    ).toEqual([LEAKAGE, RESIDENTIAL, undefined]);
  });

  it("keeps the pattern when the swap target does not exist", () => {
    const MISSING = 99;
    const swapped = withPatternSwap(minNight, RESIDENTIAL, MISSING);

    expect(resolveDemands(demands, swapped, patterns)).toEqual(demands);
  });

  it("scales each demand by its pattern's factor, falling back to the default", () => {
    expect(resolveDemands(demands, adjustment, patterns)).toEqual([
      { baseDemand: 20, patternId: RESIDENTIAL },
      { baseDemand: 2, patternId: LEAKAGE },
      { baseDemand: -2 },
    ]);
  });
});

describe("pattern swaps", () => {
  it("stores no swap to the rule's own pattern", () => {
    expect(withPatternSwap(minNight, RESIDENTIAL, RESIDENTIAL)).toEqual(
      minNight,
    );
  });

  it("keeps the factor when the swap is cleared", () => {
    const both = withPatternSwap(
      withPatternFactor(minNight, RESIDENTIAL, 2),
      RESIDENTIAL,
      LEAKAGE,
    );

    expect(ownPatternSwap(both, RESIDENTIAL)).toEqual(LEAKAGE);
    expect(withPatternSwap(both, RESIDENTIAL, undefined).byPattern).toEqual({
      [RESIDENTIAL]: { factor: 2 },
    });
  });

  it("removes a whole rule", () => {
    const both = withPatternSwap(
      withPatternFactor(minNight, RESIDENTIAL, 2),
      RESIDENTIAL,
      LEAKAGE,
    );

    expect(withoutPatternRule(both, RESIDENTIAL)).toEqual(minNight);
  });
});

describe("isPatternUsedByDemandAdjustments", () => {
  const withRule: DemandAdjustment = {
    id: "with-rule",
    version: "v1",
    label: "With rule",
    byPattern: { [RESIDENTIAL]: { factor: 2 } },
  };

  it("is true when an adjustment has a rule for the pattern", () => {
    expect(isPatternUsedByDemandAdjustments([withRule], RESIDENTIAL)).toBe(
      true,
    );
  });

  it("is true when a rule swaps to the pattern", () => {
    const swapped = withPatternSwap(withRule, RESIDENTIAL, LEAKAGE);

    expect(isPatternUsedByDemandAdjustments([swapped], LEAKAGE)).toBe(true);
  });

  it("is false for a rule without a factor or a swap", () => {
    const emptyRule: DemandAdjustment = {
      ...withRule,
      byPattern: { [RESIDENTIAL]: {} },
    };

    expect(isPatternUsedByDemandAdjustments([emptyRule], RESIDENTIAL)).toBe(
      false,
    );
  });

  it("is false when no adjustment has a rule for the pattern", () => {
    expect(isPatternUsedByDemandAdjustments([withRule], LEAKAGE)).toBe(false);
  });
});

describe("adjusted demand values", () => {
  const demands: Demand[] = [
    { baseDemand: 10, patternId: RESIDENTIAL },
    { baseDemand: 2 },
  ];
  const adjustment: DemandAdjustment = {
    id: "adjusted",
    version: "v1",
    label: "Adjusted",
    defaultFactor: 0.5,
    byPattern: { [RESIDENTIAL]: { factor: 2 } },
  };
  const patterns: Patterns = new Map([
    [
      RESIDENTIAL,
      { id: RESIDENTIAL, label: "RESIDENTIAL", multipliers: [1, 2] },
    ],
  ]);

  it("scales a single demand by its pattern's factor", () => {
    expect(adjustedBaseDemand(demands[0], adjustment)).toEqual(20);
    expect(adjustedBaseDemand(demands[1], adjustment)).toEqual(1);
    expect(adjustedBaseDemand(demands[0], undefined)).toEqual(10);
    expect(adjustedBaseDemand(undefined, adjustment)).toEqual(0);
  });

  it("averages the adjusted demands over their patterns", () => {
    expect(averageAdjustedDemand(demands, adjustment, patterns)).toEqual(
      10 * 2 * 1.5 + 2 * 0.5,
    );
    expect(averageAdjustedDemand(demands, undefined, patterns)).toEqual(
      10 * 1.5 + 2,
    );
  });
});
