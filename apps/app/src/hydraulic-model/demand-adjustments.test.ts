import {
  CONSTANT_PATTERN,
  type Demand,
  type DemandAdjustment,
  type DemandPatternKey,
  type HydraulicModel,
  type Patterns,
  withPatternSwap,
} from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import {
  type DemandDistribution,
  adjustedAverageDemand,
  adjustedBaseDemand,
  averageAdjustedDemand,
  computePatternAverages,
  demandAdjustmentKinds,
  demandDistributionSteps,
  factorForAverageDemand,
  firstAdjustedPatternId,
  totalAdjustedAverageDemand,
  weightedPatternFactor,
} from "./demand-adjustments";

const RESIDENTIAL = 1;
const LEAKAGE = 2;

const distributionOf = (model: HydraulicModel): DemandDistribution => {
  const steps = demandDistributionSteps(model);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
};

describe("demandDistributionSteps", () => {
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
    const builder = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aJunction(IDS.J3, { isActive: !inactiveJunction })
      .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .aCustomerPoint(IDS.CP1, {
        connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
      })
      .aCustomerPointDemand(IDS.CP1, customerDemands);
    junctionDemands.forEach(([id, list]) => builder.aJunctionDemand(id, list));
    return builder.build();
  };

  it("sums junction base demands per pattern, with constant demands apart", () => {
    const distribution = distributionOf(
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
    const distribution = distributionOf(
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
    const distribution = distributionOf(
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

  it("gives the pattern the first demand ends up with", () => {
    const swapped = withPatternSwap(adjustment, RESIDENTIAL, LEAKAGE);
    const withLeakage: Patterns = new Map([
      ...patterns,
      [LEAKAGE, { id: LEAKAGE, label: "LEAKAGE", multipliers: [1] }],
    ]);

    expect(firstAdjustedPatternId(demands, swapped, withLeakage)).toEqual(
      LEAKAGE,
    );
    expect(firstAdjustedPatternId(demands, undefined, withLeakage)).toEqual(
      RESIDENTIAL,
    );
    expect(firstAdjustedPatternId([], swapped, withLeakage)).toBeNull();
  });
});

describe("demandAdjustmentKinds", () => {
  const anAdjustment = (
    overrides: Partial<DemandAdjustment>,
  ): DemandAdjustment => ({
    id: "a",
    version: "a-v1",
    label: "A",
    ...overrides,
  });

  it("reports nothing without an adjustment or without changes", () => {
    expect(demandAdjustmentKinds(undefined)).toEqual([]);
    expect(demandAdjustmentKinds(anAdjustment({ defaultFactor: 1 }))).toEqual(
      [],
    );
  });

  it("reports each kind of change once", () => {
    const adjustment = anAdjustment({
      defaultFactor: 1.5,
      byPattern: {
        [RESIDENTIAL]: { factor: 2, swapTo: LEAKAGE },
        [LEAKAGE]: { factor: 3 },
      },
    });

    expect(demandAdjustmentKinds(adjustment)).toEqual([
      "globalScaling",
      "patternScaling",
      "patternSwap",
    ]);
  });

  it("counts a pattern factor only when it differs from the global factor", () => {
    const byPattern = { [RESIDENTIAL]: { factor: 1 } };

    expect(demandAdjustmentKinds(anAdjustment({ byPattern }))).toEqual([]);
    expect(
      demandAdjustmentKinds(anAdjustment({ defaultFactor: 1.5, byPattern })),
    ).toEqual(["globalScaling", "patternScaling"]);
    expect(
      demandAdjustmentKinds(
        anAdjustment({
          defaultFactor: 1.5,
          byPattern: { [RESIDENTIAL]: { factor: 1.5 } },
        }),
      ),
    ).toEqual(["globalScaling"]);
  });
});
