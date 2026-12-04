import { describe, it, expect } from "vitest";
import { computeAssetsStats } from "./asset-stats";
import type {
  PropertyStats,
  QuantityStats,
  CategoryStats,
  BooleanStats,
} from "./summary-stats";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import {
  type DemandAdjustment,
  buildRoughnessInferrer,
} from "@epanet-js/hydraulic-model";
import { presets, FormattingSpec } from "@epanet-js/project-settings";
import { createMockResultsReader } from "src/__helpers__/state";

describe("computeAssetsStats (light summary)", () => {
  const units = presets.LPS.units;
  const formatting: FormattingSpec = {
    decimals: presets.LPS.decimals,
    defaultDecimals: 3,
  };

  const find = (stats: PropertyStats[], property: string): PropertyStats => {
    const stat = stats.find((s) => s.property === property);
    expect(stat, `expected stat for ${property}`).toBeDefined();
    return stat as PropertyStats;
  };

  const compute = (
    hydraulicModel: ReturnType<HydraulicModelBuilder["build"]>,
  ) =>
    computeAssetsStats(
      Array.from(hydraulicModel.assets.values()),
      units,
      formatting,
      hydraulicModel,
      defaultSimulationSettings,
      null,
      inferRoughnessFor(hydraulicModel),
    );

  it("groups assets by type and counts them", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .build();

    const result = compute(hydraulicModel);

    expect(result.counts.junction).toBe(2);
    expect(result.counts.pipe).toBe(1);
    expect(result.counts.pump).toBe(0);
  });

  describe("pipe roughness", () => {
    const IDS = { P1: 1, P2: 2 } as const;

    const modelWithMaterial = (roughness: number | null) =>
      HydraulicModelBuilder.with()
        .aPipe(IDS.P1, { roughness, material: "Cast Iron" })
        .aPipeMaterial({
          label: "Cast Iron",
          entries: [{ age: 0, roughness: 120 }],
        })
        .build();

    const roughnessStats = (
      hydraulicModel: ReturnType<HydraulicModelBuilder["build"]>,
    ) => find(compute(hydraulicModel).data.pipe.modelAttributes, "roughness");

    it("reports the inferred value when the pipe has none", () => {
      const stats = roughnessStats(modelWithMaterial(null)) as QuantityStats;

      expect(stats.distinctCount).toBe(1);
      expect(stats.singleValue).toBe(120);
      expect(stats.emptyBucket).toBeUndefined();
    });

    it("prefers the value stored on the pipe", () => {
      const stats = roughnessStats(modelWithMaterial(90)) as QuantityStats;

      expect(stats.singleValue).toBe(90);
    });

    it("stays empty when nothing can be inferred", () => {
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.P1, { roughness: null, material: "PVC" })
        .build();

      const stats = roughnessStats(hydraulicModel) as QuantityStats;

      expect(stats.emptyBucket).toMatchObject({ count: 1 });
    });
  });

  describe("pipe leakage", () => {
    const IDS = { J1: 1, J2: 2, P1: 3, P2: 4 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .aPipe(IDS.P2, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .build();

    const leakageStats = (
      pipes: NonNullable<
        Parameters<typeof createMockResultsReader>[0]
      >["pipes"],
    ) =>
      find(
        computeAssetsStats(
          Array.from(hydraulicModel.assets.values()),
          units,
          formatting,
          hydraulicModel,
          defaultSimulationSettings,
          createMockResultsReader({ pipes }),
          inferRoughnessFor(hydraulicModel),
        ).data.pipe.simulationResults,
        "leakage",
      ) as QuantityStats;

    it("summarises the leakage of the selected pipes in flow units", () => {
      const stats = leakageStats({
        [IDS.P1]: { leakage: 0.5 },
        [IDS.P2]: { leakage: 2 },
      });

      expect(stats.distinctCount).toBe(2);
      expect(stats.unit).toBe(units.flow);
    });

    it("summarises the leakage of the selected junctions", () => {
      const IDS = { J1: 1, J2: 2 } as const;
      const junctions = HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aJunction(IDS.J2)
        .build();

      const stats = find(
        computeAssetsStats(
          Array.from(junctions.assets.values()),
          units,
          formatting,
          junctions,
          defaultSimulationSettings,
          createMockResultsReader({
            junctions: {
              [IDS.J1]: { leakage: 0.5 },
              [IDS.J2]: { leakage: null },
            },
          }),
          inferRoughnessFor(junctions),
        ).data.junction.simulationResults,
        "leakage",
      ) as QuantityStats;

      expect(stats.distinctCount).toBe(2);
      expect(stats.unit).toBe(units.flow);
    });

    it("counts pipes without a leakage result as zero", () => {
      const stats = leakageStats({
        [IDS.P1]: { leakage: null },
        [IDS.P2]: { leakage: null },
      });

      expect(stats.singleValue).toBe(0);
    });
  });

  describe("pipe leak inputs", () => {
    const IDS = { J1: 1, J2: 2, P1: 3, P2: 4 } as const;

    const leakStats = (leakArea?: number) => {
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aJunction(IDS.J2)
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          leakArea,
          leakExpansion: 0.2,
        })
        .aPipe(IDS.P2, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
        .build();
      const { leakage } = compute(hydraulicModel).data.pipe;
      return {
        area: find(leakage, "leakArea") as QuantityStats,
        expansion: find(leakage, "leakExpansion") as QuantityStats,
      };
    };

    it("summarises leak area and expansion in the leakage units", () => {
      const { area, expansion } = leakStats(1.5);

      expect(area.distinctCount).toBe(2);
      expect(area.unit).toBe("mm^2/100m");
      expect(expansion.distinctCount).toBe(2);
      expect(expansion.unit).toBe("mm^2/m");
    });

    it("counts pipes without a leak area as zero", () => {
      const { area } = leakStats();

      expect(area.singleValue).toBe(0);
      expect(area.emptyBucket).toBeUndefined();
    });
  });

  it("reports a valve whose setting is set by a flow modulating control", () => {
    const IDS = { J1: 1, J2: 2, J3: 3, V1: 4, V2: 5 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aJunction(IDS.J3)
      .aValve(IDS.V1, {
        kind: "prv",
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
        setting: 20,
      })
      .aValve(IDS.V2, {
        kind: "prv",
        startNodeId: IDS.J2,
        endNodeId: IDS.J3,
        setting: 25,
      })
      .aFlowModulatingValveControl({
        linkId: IDS.V1,
        points: [
          { flow: 0, pressure: 20 },
          { flow: 10, pressure: 30 },
        ],
        interpolate: true,
        sensorLinkId: IDS.V1,
        controlNodeId: IDS.J2,
      })
      .build();

    const result = compute(hydraulicModel);
    const setting = find(
      Object.values(result.data.valve).flat(),
      "setting",
    ) as QuantityStats;

    expect(setting.distinctCount).toBe(1);
    expect(setting.singleValue).toBe(25);
    expect(setting.emptyBucket).toMatchObject({
      label: "controls.flowModulating.setByControl",
      count: 1,
    });
  });

  it("reports a single distinct value when all assets share it", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { elevation: 100 })
      .aJunction(IDS.J2, { elevation: 100 })
      .build();

    const result = compute(hydraulicModel);
    const elevation = find(
      result.data.junction.modelAttributes,
      "elevation",
    ) as QuantityStats;

    expect(elevation.type).toBe("quantity");
    expect(elevation.distinctCount).toBe(1);
    expect(elevation.singleValue).toBe(100);
  });

  it("reports multiple distinct values without retaining them or ids", () => {
    const IDS = { J1: 1, J2: 2, J3: 3 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { elevation: 100 })
      .aJunction(IDS.J2, { elevation: 150 })
      .aJunction(IDS.J3, { elevation: 150 })
      .build();

    const result = compute(hydraulicModel);
    const elevation = find(
      result.data.junction.modelAttributes,
      "elevation",
    ) as QuantityStats;

    expect(elevation.distinctCount).toBe(2);
    expect(elevation.singleValue).toBeNull();
    // memory-light: no per-value id buckets are retained
    expect(elevation).not.toHaveProperty("values");
    expect(elevation).not.toHaveProperty("seen");
  });

  it("retains the distinct value set for material (openCategory)", () => {
    const IDS = { J1: 1, J2: 2, P1: 3, P2: 4 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aPipe(IDS.P1, {
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
        material: "PVC",
      })
      .aPipe(IDS.P2, {
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
        material: "Steel",
      })
      .build();

    const result = compute(hydraulicModel);
    const material = find(
      result.data.pipe.modelAttributes,
      "material",
    ) as CategoryStats;

    expect(material.type).toBe("category");
    expect(material.distinctCount).toBe(2);
    expect([...material.distinctValues].sort()).toEqual(["PVC", "Steel"]);
  });

  it("counts empties into an empty bucket with a label (no ids)", () => {
    const IDS = { J1: 1, J2: 2, P1: 3, P2: 4 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aPipe(IDS.P1, {
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
        material: "PVC",
      })
      .aPipe(IDS.P2, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .build();

    const result = compute(hydraulicModel);
    const material = find(
      result.data.pipe.modelAttributes,
      "material",
    ) as CategoryStats;

    expect(material.emptyBucket).toBeDefined();
    expect(material.emptyBucket?.label).toBe("none");
    expect(material.emptyBucket?.count).toBe(1);
    expect(material.emptyBucket).not.toHaveProperty("ids");
  });

  it("summarizes boolean topology as a single value", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .build();

    const result = compute(hydraulicModel);
    const isEnabled = find(
      result.data.junction.activeTopology,
      "isEnabled",
    ) as BooleanStats;

    expect(isEnabled.type).toBe("boolean");
    expect(isEnabled.distinctCount).toBe(1);
    expect(isEnabled.singleValue).toBe("yes");
  });

  it("excludes simulation results when there are none", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { elevation: 100 })
      .aJunction(IDS.J2, { elevation: 150 })
      .build();

    const result = compute(hydraulicModel);
    expect(result.data.junction.simulationResults).toHaveLength(0);
  });

  it("includes simulation results when available", () => {
    const IDS = { J1: 1, J2: 2 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { elevation: 100 })
      .aJunction(IDS.J2, { elevation: 150 })
      .build();
    const simulationResults = createMockResultsReader({
      junctions: {
        [IDS.J1]: { pressure: 50, head: 150, demand: 10 },
        [IDS.J2]: { pressure: 60, head: 210, demand: 15 },
      },
    });

    const result = computeAssetsStats(
      Array.from(hydraulicModel.assets.values()),
      units,
      formatting,
      hydraulicModel,
      defaultSimulationSettings,
      simulationResults,
      inferRoughnessFor(hydraulicModel),
    );

    const pressure = find(
      result.data.junction.simulationResults,
      "pressure",
    ) as QuantityStats;
    expect(pressure.distinctCount).toBe(2);
  });

  it("counts pipes with null length in the empty bucket", () => {
    const IDS = { J1: 1, J2: 2, P1: 3, P2: 4, P3: 5 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2, length: 1000 })
      .aPipe(IDS.P2, { startNodeId: IDS.J1, endNodeId: IDS.J2, length: 500 })
      .aPipe(IDS.P3, { startNodeId: IDS.J1, endNodeId: IDS.J2, length: null })
      .build();

    const result = compute(hydraulicModel);
    const length = find(
      result.data.pipe.modelAttributes,
      "length",
    ) as QuantityStats;

    expect(length.distinctCount).toBe(2);
    expect(length.emptyBucket?.label).toBe("none");
    expect(length.emptyBucket?.count).toBe(1);
  });
});

describe("computeAssetsStats demands with a demand adjustment", () => {
  const units = presets.LPS.units;
  const formatting: FormattingSpec = {
    decimals: presets.LPS.decimals,
    defaultDecimals: 3,
  };
  const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4, RESIDENTIAL: 5 } as const;

  const DOUBLE_RESIDENTIAL: DemandAdjustment = {
    id: "double-residential",
    version: "double-residential-v1",
    label: "Double residential",
    defaultFactor: 0.5,
    byPattern: { [IDS.RESIDENTIAL]: { factor: 2 } },
  };

  const hydraulicModel = HydraulicModelBuilder.with()
    .aDemandPattern(IDS.RESIDENTIAL, "RESIDENTIAL", [1])
    .aJunction(IDS.J1)
    .aJunction(IDS.J2)
    .aJunctionDemand(IDS.J1, [{ baseDemand: 10, patternId: IDS.RESIDENTIAL }])
    .aJunctionDemand(IDS.J2, [{ baseDemand: 4 }])
    .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
    .aCustomerPoint(IDS.CP1, {
      connection: { pipeId: IDS.P1, junctionId: IDS.J1 },
    })
    .aCustomerPointDemand(IDS.CP1, [
      { baseDemand: 6, patternId: IDS.RESIDENTIAL },
    ])
    .build();

  const compute = (id: number, demandAdjustment?: DemandAdjustment) =>
    computeAssetsStats(
      [hydraulicModel.assets.get(id)!],
      units,
      formatting,
      hydraulicModel,
      defaultSimulationSettings,
      null,
      inferRoughnessFor(hydraulicModel),
      demandAdjustment,
    );

  const valueOf = (stats: PropertyStats[], property: string) =>
    (stats.find((s) => s.property === property) as QuantityStats).singleValue;

  it("resolves the junction direct and customer demands", () => {
    const { demands } = compute(IDS.J1, DOUBLE_RESIDENTIAL).data.junction;

    expect(valueOf(demands, "directDemand")).toBe(20);
    expect(valueOf(demands, "customerDemand")).toBe(12);
  });

  it("applies the default factor to demands without a pattern rule", () => {
    const { demands } = compute(IDS.J2, DOUBLE_RESIDENTIAL).data.junction;

    expect(valueOf(demands, "directDemand")).toBe(2);
  });

  it("resolves the pipe customer demand", () => {
    const { demands } = compute(IDS.P1, DOUBLE_RESIDENTIAL).data.pipe;

    expect(valueOf(demands, "customerDemand")).toBe(12);
  });

  it("uses the stored demands without an adjustment", () => {
    const { demands } = compute(IDS.J1).data.junction;

    expect(valueOf(demands, "directDemand")).toBe(10);
    expect(valueOf(demands, "customerDemand")).toBe(6);
  });
});

const inferRoughnessFor = (
  hydraulicModel: ReturnType<HydraulicModelBuilder["build"]>,
) => buildRoughnessInferrer(hydraulicModel.pipeMaterials);
