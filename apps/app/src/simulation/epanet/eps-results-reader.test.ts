import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { SimulationSettingsBuilder } from "src/__helpers__/simulation-settings-builder";
import { buildInp } from "../build-inp";
import { presets } from "@epanet-js/project-settings";
import { runSimulation as workerRunSimulation } from "./worker";
import { runSimulation } from "./main";
import { lib } from "src/lib/worker";
import { Mock } from "vitest";
import { EPSResultsReader, TimeSeries } from "./eps-results-reader";
import { SimulationMetadata } from "./simulation-metadata";
import { InMemoryStorage } from "src/infra/storage";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { patchEpanetLoader } from "src/__helpers__/epanet-loader";

vi.mock("src/lib/worker", () => ({
  lib: {
    runSimulation: vi.fn(),
  },
}));

describe("EPSResultsReader", () => {
  beforeAll(() => patchEpanetLoader());

  beforeEach(() => {
    (lib.runSimulation as unknown as Mock).mockImplementation(
      workerRunSimulation,
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("getResultsForTimestep", () => {
    it("reads junction results for a single timestep", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-junction-reader";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      expect(reader.timestepCount).toBeGreaterThanOrEqual(1);

      const resultsReader = await reader.getResultsForTimestep(0);
      const junction = resultsReader.getJunction(IDS.J1);

      expect(junction).not.toBeNull();
      expect(junction?.type).toEqual("junction");
      expect(junction?.head).toBeGreaterThan(0);
      expect(junction?.pressure).toBeGreaterThan(0);
    });

    it("reads pipe results for a single timestep", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-pipe-reader";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const pipe = resultsReader.getPipe(IDS.P1);

      expect(pipe).not.toBeNull();
      expect(pipe?.type).toEqual("pipe");
      expect(pipe?.flow).toBeGreaterThan(0);
      expect(pipe?.status).toEqual("open");
    });

    it("reads pipe leakage when pipes leak", async () => {
      const IDS = { R1: 1, J1: 2, J2: 3, P1: 4, P2: 5 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunction(IDS.J2, { elevation: 0 })
        .aJunctionDemand(IDS.J2, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
          leakArea: 10,
          leakExpansion: 0.1,
        })
        .aPipe(IDS.P2, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-pipe-leakage";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const p1Leakage = resultsReader.getPipe(IDS.P1)!.leakage!;
      expect(p1Leakage).toBeGreaterThan(0);
      expect(resultsReader.getPipe(IDS.P2)?.leakage).toEqual(0);
      expect(Array.from(resultsReader.getAllValues("leakage"))).toEqual([
        Math.fround(p1Leakage),
        0,
      ]);
    });

    it("has no pipe leakage when no pipe leaks", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-pipe-no-leakage";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      expect(resultsReader.getPipe(IDS.P1)?.leakage).toBeNull();
      expect(Array.from(resultsReader.getAllValues("leakage"))).toEqual([0]);
    });

    it("reads multiple timesteps correctly", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 7200, hydraulicTimestep: 3600 }) // 2 hours, 1 hour timestep
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-multi-timestep";
      const { status, metadata } = await runSimulation(inp, testAppId);
      const prolog = new SimulationMetadata(metadata);
      expect(status).toEqual("success");
      expect(prolog.reportingStepsCount).toBe(3); // initial + 2 timesteps

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      expect(reader.timestepCount).toBe(3);

      // Read each timestep
      for (let i = 0; i < 3; i++) {
        const resultsReader = await reader.getResultsForTimestep(i);
        const junction = resultsReader.getJunction(IDS.J1);
        expect(junction).not.toBeNull();
      }
    });

    it("reads tank results with volume from separate file", async () => {
      const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 120 })
        .aTank(IDS.T1, {
          elevation: 100,
          initialLevel: 15,
          minLevel: 5,
          maxLevel: 25,
          diameter: 120,
        })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.T1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .aPipe(IDS.P2, {
          startNodeId: IDS.T1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 3600, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-tank-reader";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const tank = resultsReader.getTank(IDS.T1);

      expect(tank).not.toBeNull();
      expect(tank?.type).toEqual("tank");
      expect(tank?.head).toBeGreaterThan(0);
    });

    it("reads tank level", async () => {
      const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
      const tankInitialLevel = 15;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 120 })
        .aTank(IDS.T1, {
          elevation: 100,
          initialLevel: tankInitialLevel,
          minLevel: 5,
          maxLevel: 25,
          diameter: 120,
        })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.T1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .aPipe(IDS.P2, {
          startNodeId: IDS.T1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 3600, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-tank-level-reader";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const tank = resultsReader.getTank(IDS.T1);

      expect(tank).not.toBeNull();
      // Level at timestep 0 should be close to initial level
      expect(tank?.level).toBeCloseTo(tankInitialLevel, 0);
    });

    it("returns null for non-existent assets", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-nonexistent";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);

      const nonExistentId = 999999;
      expect(resultsReader.getJunction(nonExistentId)).toBeNull();
      expect(resultsReader.getPipe(nonExistentId)).toBeNull();
      expect(resultsReader.getValve(nonExistentId)).toBeNull();
      expect(resultsReader.getPump(nonExistentId)).toBeNull();
      expect(resultsReader.getTank(nonExistentId)).toBeNull();
    });

    it("returns null results reader when accessing timestep out of range", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-out-of-range";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const negativeIndexReader = await reader.getResultsForTimestep(-1);
      expect(negativeIndexReader.getJunction(IDS.J1)).toBeNull();

      const highIndexReader = await reader.getResultsForTimestep(100);
      expect(highIndexReader.getPipe(IDS.P1)).toBeNull();
    });

    it("throws error when not initialized", async () => {
      const storage = new InMemoryStorage("test-uninitialized");
      const reader = new EPSResultsReader(storage);

      expect(() => reader.timestepCount).toThrow(/not initialized/i);
      await expect(reader.getResultsForTimestep(0)).rejects.toThrow(
        /not initialized/i,
      );
    });

    it("calculates pipe headloss from unit headloss and length", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const pipeLength = 1000; // 1000 meters
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: pipeLength,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-pipe-headloss";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const pipe = resultsReader.getPipe(IDS.P1);

      expect(pipe).not.toBeNull();
      // headloss = unitHeadloss * (length / 1000)
      // For 1000m pipe: headloss should equal unitHeadloss
      expect(pipe?.headloss).toBeCloseTo(pipe?.unitHeadloss ?? 0, 5);
    });

    it("reads pump results with head and status", async () => {
      const IDS = { R1: 1, J1: 2, PUMP1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 50 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 1 }])
        .aPump(IDS.PUMP1, { startNodeId: IDS.R1, endNodeId: IDS.J1 })
        .aPumpCurve({ id: IDS.PUMP1, points: [{ x: 1, y: 1 }] })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-pump-reader";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const pump = resultsReader.getPump(IDS.PUMP1);

      expect(pump).not.toBeNull();
      expect(pump?.type).toEqual("pump");
      expect(pump?.flow).toBeGreaterThanOrEqual(0);
      expect(pump?.head).toBeGreaterThan(0);
      expect(pump?.status).toMatch(/on|off/);
      // statusWarning should be null or one of the warning types
      expect([null, "cannot-deliver-head", "cannot-deliver-flow"]).toContain(
        pump?.statusWarning,
      );
    });

    it("reads correct pipe length for headloss calculation", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const pipeLength = 500; // 500 meters
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: pipeLength,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-pipe-length";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const pipe = resultsReader.getPipe(IDS.P1);

      expect(pipe).not.toBeNull();
      // For 500m pipe: headloss = unitHeadloss * 0.5
      // So unitHeadloss = headloss / 0.5 = headloss * 2
      if (pipe && pipe.headloss !== 0) {
        expect(pipe.unitHeadloss).toBeCloseTo(pipe.headloss * 2, 5);
      }
    });

    it("reads pump XFLOW status warning when pump exceeds max flow", async () => {
      const IDS = { R1: 1, J1: 2, PUMP1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 50 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 3 }])
        .aPump(IDS.PUMP1, { startNodeId: IDS.R1, endNodeId: IDS.J1 })
        .aPumpCurve({ id: IDS.PUMP1, points: [{ x: 1, y: 1 }] })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 3600, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-pump-xflow";
      const { status } = await runSimulation(inp, testAppId);
      // Expect warning because pump is operating beyond its curve
      expect(status).toEqual("warning");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const pump = resultsReader.getPump(IDS.PUMP1);

      expect(pump).not.toBeNull();
      expect(pump?.type).toEqual("pump");
      expect(pump?.status).toEqual("on");
      expect(pump?.statusWarning).toEqual("cannot-deliver-flow");
    });

    it("reads pump status across multiple timesteps", async () => {
      const IDS = { R1: 1, J1: 2, PUMP1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 50 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPump(IDS.PUMP1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          curve: [{ x: 20, y: 40 }],
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 7200, hydraulicTimestep: 3600 }) // 2 hours, 1 hour timestep
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-pump-multi-timestep";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      // Should have 3 timesteps (initial + 2)
      expect(reader.timestepCount).toBe(3);

      // Read pump status from each timestep
      for (let i = 0; i < reader.timestepCount; i++) {
        const resultsReader = await reader.getResultsForTimestep(i);
        const pump = resultsReader.getPump(IDS.PUMP1);

        expect(pump).not.toBeNull();
        expect(pump?.type).toEqual("pump");
        expect(pump?.status).toMatch(/on|off/);
      }
    });

    it("reads valve results with flow and status", async () => {
      const IDS = { R1: 1, J1: 2, V1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 1 }])
        .aValve(IDS.V1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          diameter: 300,
          setting: 0,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-valve-reader";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const valve = resultsReader.getValve(IDS.V1);

      expect(valve).not.toBeNull();
      expect(valve?.type).toEqual("valve");
      expect(valve?.flow).toBeGreaterThan(0);
      expect(valve?.status).toMatch(/active|open|closed/);
    });

    it("reads the setting the run applied to a pump and a valve", async () => {
      const IDS = {
        R1: 1,
        J1: 2,
        PUMP1: 3,
        R2: 4,
        J2: 5,
        P1: 6,
        J3: 7,
        V1: 8,
      } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 50 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 1 }])
        .aPump(IDS.PUMP1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          speed: 0.8,
        })
        .aPumpCurve({ id: IDS.PUMP1, points: [{ x: 1, y: 1 }] })
        .aReservoir(IDS.R2, { head: 100 })
        .aJunction(IDS.J2, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R2,
          endNodeId: IDS.J2,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .aJunction(IDS.J3, { elevation: 0 })
        .aJunctionDemand(IDS.J3, [{ baseDemand: 1 }])
        .aValve(IDS.V1, {
          startNodeId: IDS.J2,
          endNodeId: IDS.J3,
          kind: "prv",
          diameter: 300,
          setting: 30,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-link-setting";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("success");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);

      expect(resultsReader.getLinkSetting(IDS.PUMP1)).toBeCloseTo(0.8);
      expect(resultsReader.getLinkSetting(IDS.V1)).toBeCloseTo(30);
      expect(resultsReader.getLinkSetting(IDS.J1)).toBeNull();
    });

    it("reads closed valve status", async () => {
      const IDS = { R1: 1, J1: 2, V1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 1 }])
        .aValve(IDS.V1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          initialStatus: "closed",
          diameter: 300,
          setting: 0,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-valve-closed";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("warning"); // Warning due to negative pressures

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);
      const valve = resultsReader.getValve(IDS.V1);

      expect(valve).not.toBeNull();
      expect(valve?.status).toEqual("closed");
    });

    it("returns null results when simulation fails", async () => {
      const IDS = { R1: 1, J1: 2, J2: 3, P1: 4 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 1 }])
        .aJunction(IDS.J2, { elevation: 0 }) // Disconnected junction causes failure
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-failed-simulation";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("failure");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      expect(reader.timestepCount).toEqual(0);
      const resultsReader = await reader.getResultsForTimestep(0);
      expect(resultsReader.getJunction(IDS.J1)).toBeNull();
      expect(resultsReader.getPipe(IDS.P1)).toBeNull();
    });
  });

  describe("getAllValues", () => {
    it("returns node property values consistent with per-asset getters", async () => {
      const IDS = { R1: 1, J1: 2, J2: 3, P1: 4, P2: 5 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aJunction(IDS.J2, { elevation: 20 })
        .aJunctionDemand(IDS.J2, [{ baseDemand: 5 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .aPipe(IDS.P2, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-getallvalues-nodes";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);

      // 3 nodes: R1, J1, J2
      const pressures = resultsReader.getAllValues("pressure");
      expect(pressures).toHaveLength(3);

      const heads = resultsReader.getAllValues("head");
      expect(heads).toHaveLength(3);

      const demands = resultsReader.getAllValues("actualDemand");
      expect(demands).toHaveLength(3);

      // Values should match per-asset getters
      const j1 = resultsReader.getJunction(IDS.J1)!;
      const j2 = resultsReader.getJunction(IDS.J2)!;
      expect(pressures).toContain(j1.pressure);
      expect(pressures).toContain(j2.pressure);
      expect(heads).toContain(j1.head);
      expect(heads).toContain(j2.head);
    });

    it("returns link property values consistent with per-asset getters", async () => {
      const IDS = { R1: 1, J1: 2, J2: 3, P1: 4, P2: 5 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aJunction(IDS.J2, { elevation: 20 })
        .aJunctionDemand(IDS.J2, [{ baseDemand: 5 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .aPipe(IDS.P2, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-getallvalues-links";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const resultsReader = await reader.getResultsForTimestep(0);

      // 2 links: P1, P2
      const flows = resultsReader.getAllValues("flow");
      expect(flows).toHaveLength(2);

      const velocities = resultsReader.getAllValues("velocity");
      expect(velocities).toHaveLength(2);

      const headlosses = resultsReader.getAllValues("unitHeadloss");
      expect(headlosses).toHaveLength(2);

      // Values should match per-asset getters
      const p1 = resultsReader.getPipe(IDS.P1)!;
      const p2 = resultsReader.getPipe(IDS.P2)!;
      expect(flows).toContain(p1.flow);
      expect(flows).toContain(p2.flow);
      expect(velocities).toContain(p1.velocity);
      expect(velocities).toContain(p2.velocity);
    });

    it("returns empty array from null results reader", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-getallvalues-null";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      // Out-of-range timestep returns NullResultsReader
      const resultsReader = await reader.getResultsForTimestep(999);
      expect(resultsReader.getAllValues("pressure")).toHaveLength(0);
      expect(resultsReader.getAllValues("flow")).toHaveLength(0);
    });

    it("leaves out non-finite values", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-getallvalues-non-finite";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();
      const readSlice = storage.readSlice.bind(storage);
      storage.readSlice = async (key, offset, length) => {
        const slice = await readSlice(key, offset, length);
        new Float32Array(slice).fill(NaN);
        return slice;
      };

      const resultsReader = await reader.getResultsForTimestep(0);
      expect(resultsReader.getAllValues("pressure")).toHaveLength(0);
      expect(resultsReader.getAllValues("flow")).toHaveLength(0);
    });
  });

  describe("getTimeSeries", () => {
    describe("pipe leakage", () => {
      const leakyModel = (leakArea?: number) => {
        const IDS = { R1: 1, J1: 2, J2: 3, P1: 4, P2: 5 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunction(IDS.J2, { elevation: 0 })
          .aJunctionDemand(IDS.J2, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
            leakArea,
          })
          .aPipe(IDS.P2, {
            startNodeId: IDS.J1,
            endNodeId: IDS.J2,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        return { IDS, hydraulicModel };
      };

      const runEps = async (
        hydraulicModel: ReturnType<typeof leakyModel>["hydraulicModel"],
        testAppId: string,
      ) => {
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });
        await runSimulation(inp, testAppId);
        const reader = new EPSResultsReader(new InMemoryStorage(testAppId));
        await reader.initialize();
        return reader;
      };

      it("reads a pipe's leakage at every timestep", async () => {
        const { IDS, hydraulicModel } = leakyModel(10);
        const reader = await runEps(hydraulicModel, "test-leakage-series");

        const series = await reader.getTimeSeries(IDS.P1, "pipe", "leakage");

        expect(series!.values.length).toBe(3);
        for (let step = 0; step < 3; step++) {
          const results = await reader.getResultsForTimestep(step);
          expect(series!.values[step]).toEqual(
            Math.fround(results.getPipe(IDS.P1)!.leakage!),
          );
        }
        expect(series!.values[0]).toBeGreaterThan(0);
        const other = await reader.getTimeSeries(IDS.P2, "pipe", "leakage");
        expect(Array.from(other!.values)).toEqual([0, 0, 0]);
      });

      it("reads a junction's leakage at every timestep, within its demand", async () => {
        const { IDS, hydraulicModel } = leakyModel(10);
        const reader = await runEps(hydraulicModel, "test-junction-leakage");

        const series = await reader.getTimeSeries(
          IDS.J1,
          "junction",
          "leakage",
        );

        expect(series!.values.length).toBe(3);
        for (let step = 0; step < 3; step++) {
          const results = await reader.getResultsForTimestep(step);
          const junction = results.getJunction(IDS.J1)!;
          expect(series!.values[step]).toEqual(Math.fround(junction.leakage!));
          expect(junction.leakage).toBeGreaterThan(0);
          expect(junction.demand).toBeCloseTo(junction.leakage!, 3);
        }
        const leaks = await reader.getResultsForTimestep(0);
        expect(leaks.getJunction(IDS.J2)!.leakage).toEqual(0);
        expect(Array.from(leaks.getAllValues("junctionLeakage"))).toEqual([
          Math.fround(leaks.getJunction(IDS.J1)!.leakage!),
          0,
        ]);
      });

      it("reads zero junction leakage when no pipe leaks", async () => {
        const { IDS, hydraulicModel } = leakyModel();
        const reader = await runEps(hydraulicModel, "test-no-junction-leak");

        const series = await reader.getTimeSeries(
          IDS.J1,
          "junction",
          "leakage",
        );
        const results = await reader.getResultsForTimestep(0);

        expect(Array.from(series!.values)).toEqual([0, 0, 0]);
        expect(results.getJunction(IDS.J1)!.leakage).toBeNull();
        expect(Array.from(results.getAllValues("junctionLeakage"))).toEqual([
          0, 0,
        ]);
      });

      it("reads zero leakage when no pipe leaks", async () => {
        const { IDS, hydraulicModel } = leakyModel();
        const reader = await runEps(hydraulicModel, "test-no-leakage-series");

        const series = await reader.getTimeSeries(IDS.P1, "pipe", "leakage");

        expect(Array.from(series!.values)).toEqual([0, 0, 0]);
      });
    });

    describe("junction", () => {
      it("reads junction pressure time series across multiple timesteps", async () => {
        const IDS = { R1: 1, J1: 2, P1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 10 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-junction-time-series";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const timeSeries = await reader.getTimeSeries(
          IDS.J1,
          "junction",
          "pressure",
        );

        expect(timeSeries).not.toBeNull();
        expect(timeSeries!.intervalsCount).toBe(3);
        expect(timeSeries!.values).toBeInstanceOf(Float32Array);
        expect(timeSeries!.values.length).toBe(3);
        expect(timeSeries!.intervalSeconds).toBe(3600);
      });

      it("returns values matching getResultsForTimestep", async () => {
        const IDS = { R1: 1, J1: 2, P1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 10 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-junction-series-values";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const pressureSeries = await reader.getTimeSeries(
          IDS.J1,
          "junction",
          "pressure",
        );
        const headSeries = await reader.getTimeSeries(
          IDS.J1,
          "junction",
          "head",
        );
        const demandSeries = await reader.getTimeSeries(
          IDS.J1,
          "junction",
          "demand",
        );

        for (let t = 0; t < reader.timestepCount; t++) {
          const resultsReader = await reader.getResultsForTimestep(t);
          const junction = resultsReader.getJunction(IDS.J1);

          expect(pressureSeries!.values[t]).toBeCloseTo(junction!.pressure, 5);
          expect(headSeries!.values[t]).toBeCloseTo(junction!.head, 5);
          expect(demandSeries!.values[t]).toBeCloseTo(junction!.demand, 5);
        }
      });

      it("returns null for non-existent junction", async () => {
        const IDS = { R1: 1, J1: 2, P1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        const testAppId = "test-junction-nonexistent";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const timeSeries = await reader.getTimeSeries(
          999,
          "junction",
          "pressure",
        );
        expect(timeSeries).toBeNull();
      });

      it("reads all junction property types", async () => {
        const IDS = { R1: 1, J1: 2, P1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 10 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        const testAppId = "test-junction-all-properties";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const properties = ["demand", "head", "pressure", "quality"] as const;
        for (const property of properties) {
          const timeSeries = await reader.getTimeSeries(
            IDS.J1,
            "junction",
            property,
          );
          expect(timeSeries).not.toBeNull();
          expect(timeSeries!.values).toBeInstanceOf(Float32Array);
        }
      });
    });

    describe("pipe", () => {
      it("reads pipe flow time series across multiple timesteps", async () => {
        const IDS = { R1: 1, J1: 2, P1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-pipe-time-series";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const timeSeries = await reader.getTimeSeries(IDS.P1, "pipe", "flow");

        expect(timeSeries).not.toBeNull();
        expect(timeSeries!.intervalsCount).toBe(3);
        expect(timeSeries!.values).toBeInstanceOf(Float32Array);
        expect(timeSeries!.values.length).toBe(3);
        expect(timeSeries!.intervalSeconds).toBe(3600);
      });

      it("returns values matching getResultsForTimestep", async () => {
        const IDS = { R1: 1, J1: 2, P1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-pipe-series-values";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const flowSeries = await reader.getTimeSeries(IDS.P1, "pipe", "flow");
        const velocitySeries = await reader.getTimeSeries(
          IDS.P1,
          "pipe",
          "velocity",
        );

        for (let t = 0; t < reader.timestepCount; t++) {
          const resultsReader = await reader.getResultsForTimestep(t);
          const pipe = resultsReader.getPipe(IDS.P1);

          expect(flowSeries!.values[t]).toBeCloseTo(pipe!.flow, 5);
          expect(velocitySeries!.values[t]).toBeCloseTo(pipe!.velocity, 5);
        }
      });

      it("returns null for non-existent pipe", async () => {
        const IDS = { R1: 1, J1: 2, P1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        const testAppId = "test-pipe-nonexistent";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const timeSeries = await reader.getTimeSeries(999, "pipe", "flow");
        expect(timeSeries).toBeNull();
      });

      it("reads all pipe property types", async () => {
        const IDS = { R1: 1, J1: 2, P1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        const testAppId = "test-pipe-all-properties";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const properties = ["flow", "velocity", "headloss", "status"] as const;
        for (const property of properties) {
          const timeSeries = await reader.getTimeSeries(
            IDS.P1,
            "pipe",
            property,
          );
          expect(timeSeries).not.toBeNull();
          expect(timeSeries!.values).toBeInstanceOf(Float32Array);
        }
      });
    });

    describe("tank", () => {
      it("reads tank volume time series across multiple timesteps", async () => {
        const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 120 })
          .aTank(IDS.T1, {
            elevation: 100,
            initialLevel: 15,
            minLevel: 5,
            maxLevel: 25,
            diameter: 120,
          })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.T1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .aPipe(IDS.P2, {
            startNodeId: IDS.T1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-tank-volume-series";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const timeSeries = await reader.getTimeSeries(IDS.T1, "tank", "volume");

        expect(timeSeries).not.toBeNull();
        expect(timeSeries!.intervalsCount).toBe(3);
        expect(timeSeries!.values).toBeInstanceOf(Float32Array);
        expect(timeSeries!.values.length).toBe(3);
        expect(timeSeries!.intervalSeconds).toBe(3600);
      });

      it("returns volume values matching getResultsForTimestep", async () => {
        const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 120 })
          .aTank(IDS.T1, {
            elevation: 100,
            initialLevel: 15,
            minLevel: 5,
            maxLevel: 25,
            diameter: 120,
          })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.T1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .aPipe(IDS.P2, {
            startNodeId: IDS.T1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-tank-volume-values";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const volumeSeries = await reader.getTimeSeries(
          IDS.T1,
          "tank",
          "volume",
        );

        for (let t = 0; t < reader.timestepCount; t++) {
          const resultsReader = await reader.getResultsForTimestep(t);
          const tank = resultsReader.getTank(IDS.T1);

          expect(volumeSeries!.values[t]).toBeCloseTo(tank!.volume);
        }
      });

      it("reads tank level (maps to pressure internally)", async () => {
        const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 120 })
          .aTank(IDS.T1, {
            elevation: 100,
            initialLevel: 15,
            minLevel: 5,
            maxLevel: 25,
            diameter: 120,
          })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.T1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .aPipe(IDS.P2, {
            startNodeId: IDS.T1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-tank-level-series";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const levelSeries = await reader.getTimeSeries(IDS.T1, "tank", "level");

        expect(levelSeries).not.toBeNull();
        expect(levelSeries!.values).toBeInstanceOf(Float32Array);

        // Level should match the tank's level from getResultsForTimestep
        for (let t = 0; t < reader.timestepCount; t++) {
          const resultsReader = await reader.getResultsForTimestep(t);
          const tank = resultsReader.getTank(IDS.T1);
          expect(levelSeries!.values[t]).toBeCloseTo(tank!.level);
        }
      });

      it("returns null for non-existent tank", async () => {
        const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 120 })
          .aTank(IDS.T1, {
            elevation: 100,
            initialLevel: 15,
            minLevel: 5,
            maxLevel: 25,
            diameter: 120,
          })
          .aJunction(IDS.J1, { elevation: 0 })
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.T1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .aPipe(IDS.P2, {
            startNodeId: IDS.T1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        const testAppId = "test-tank-nonexistent";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const timeSeries = await reader.getTimeSeries(999, "tank", "volume");
        expect(timeSeries).toBeNull();
      });

      it("returns null for junction when requesting tank volume", async () => {
        const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 120 })
          .aTank(IDS.T1, {
            elevation: 100,
            initialLevel: 15,
            minLevel: 5,
            maxLevel: 25,
            diameter: 120,
          })
          .aJunction(IDS.J1, { elevation: 0 })
          .aPipe(IDS.P1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.T1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .aPipe(IDS.P2, {
            startNodeId: IDS.T1,
            endNodeId: IDS.J1,
            length: 1000,
            diameter: 300,
            roughness: 130,
          })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings: defaultSimulationSettings,
        });

        const testAppId = "test-tank-junction-volume";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const timeSeries = await reader.getTimeSeries(IDS.J1, "tank", "volume");
        expect(timeSeries).toBeNull();
      });
    });

    describe("pump", () => {
      it("reads pump flow time series", async () => {
        const IDS = { R1: 1, J1: 2, PUMP1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 50 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPump(IDS.PUMP1, { startNodeId: IDS.R1, endNodeId: IDS.J1 })
          .aPumpCurve({ id: IDS.PUMP1, points: [{ x: 20, y: 40 }] })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-pump-flow-series";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const flowSeries = await reader.getTimeSeries(
          IDS.PUMP1,
          "pump",
          "flow",
        );

        expect(flowSeries).not.toBeNull();
        expect(flowSeries!.values).toBeInstanceOf(Float32Array);
        expect(flowSeries!.intervalsCount).toBe(3);
      });

      it("reads pump status time series from separate file", async () => {
        const IDS = { R1: 1, J1: 2, PUMP1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 50 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
          .aPump(IDS.PUMP1, { startNodeId: IDS.R1, endNodeId: IDS.J1 })
          .aPumpCurve({ id: IDS.PUMP1, points: [{ x: 20, y: 40 }] })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-pump-status-series";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const statusSeries = await reader.getTimeSeries(
          IDS.PUMP1,
          "pump",
          "status",
        );

        expect(statusSeries).not.toBeNull();
        expect(statusSeries!.values).toBeInstanceOf(Float32Array);
        expect(statusSeries!.intervalsCount).toBe(3);
      });
    });

    describe("with intermediate hydraulic steps", () => {
      const buildPumpFilledTank = () => {
        const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, PU1: 5 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aTank(IDS.T1, {
            elevation: 100,
            initialLevel: 3,
            minLevel: 0.5,
            maxLevel: 6,
            diameter: 40,
          })
          .aJunction(IDS.J1, { elevation: 50 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 20 }])
          .aPipe(IDS.P1, {
            startNodeId: IDS.T1,
            endNodeId: IDS.J1,
            length: 500,
            diameter: 200,
            roughness: 130,
          })
          .aPump(IDS.PU1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.T1,
            curve: [{ x: 30, y: 30 }],
          })
          .aSimpleControl({
            template: "LINK {{0}} CLOSED AT TIME 2:30",
            assetReferences: [{ assetId: IDS.PU1, isActionTarget: true }],
          })
          .aSimpleControl({
            template: "LINK {{0}} OPEN AT TIME 3:30",
            assetReferences: [{ assetId: IDS.PU1, isActionTarget: true }],
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 6 * 3600, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });
        return { IDS, inp };
      };

      it("aligns pump status with reporting steps", async () => {
        const { IDS, inp } = buildPumpFilledTank();

        const testAppId = "test-report-step-pump-status";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const atThreeHours = await reader.getResultsForTimestep(3);
        const atFourHours = await reader.getResultsForTimestep(4);
        expect(atThreeHours.getPump(IDS.PU1)?.status).toEqual("off");
        expect(atFourHours.getPump(IDS.PU1)?.status).toEqual("on");
        expect(atFourHours.getPump(IDS.PU1)?.flow).toBeGreaterThan(0);
      });

      it("aligns tank volume with reporting steps", async () => {
        const { IDS, inp } = buildPumpFilledTank();

        const testAppId = "test-report-step-tank-volume";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const volumeSeries = await reader.getTimeSeries(
          IDS.T1,
          "tank",
          "volume",
        );

        expect(volumeSeries!.intervalsCount).toBe(7);
        const volumes = Array.from(volumeSeries!.values);
        for (let i = 1; i < volumes.length; i++) {
          expect(volumes[i]).toBeGreaterThan(volumes[i - 1]);
        }
      });
    });

    describe("valve", () => {
      it("reads valve flow time series", async () => {
        const IDS = { R1: 1, J1: 2, V1: 3 } as const;
        const hydraulicModel = HydraulicModelBuilder.with()
          .aReservoir(IDS.R1, { head: 100 })
          .aJunction(IDS.J1, { elevation: 0 })
          .aJunctionDemand(IDS.J1, [{ baseDemand: 1 }])
          .aValve(IDS.V1, {
            startNodeId: IDS.R1,
            endNodeId: IDS.J1,
            diameter: 300,
            setting: 0,
          })
          .build();
        const simulationSettings = SimulationSettingsBuilder.with()
          .timing({ duration: 7200, hydraulicTimestep: 3600 })
          .build();
        const inp = buildInp(hydraulicModel, {
          units: presets.LPS.units,
          simulationSettings,
        });

        const testAppId = "test-valve-flow-series";
        await runSimulation(inp, testAppId);

        const storage = new InMemoryStorage(testAppId);
        const reader = new EPSResultsReader(storage);
        await reader.initialize();

        const flowSeries = await reader.getTimeSeries(IDS.V1, "valve", "flow");

        expect(flowSeries).not.toBeNull();
        expect(flowSeries!.values).toBeInstanceOf(Float32Array);
        expect(flowSeries!.intervalsCount).toBe(3);
      });
    });

    it("throws error when not initialized", async () => {
      const storage = new InMemoryStorage("test-timeseries-uninitialized");
      const reader = new EPSResultsReader(storage);

      await expect(
        reader.getTimeSeries(1, "junction", "pressure"),
      ).rejects.toThrow(/not initialized/i);
    });

    it("returns null for time series when simulation fails with 0 timesteps", async () => {
      const IDS = { R1: 1, J1: 2, J2: 3, P1: 4 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 1 }])
        .aJunction(IDS.J2, { elevation: 0 }) // Disconnected junction causes failure
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-empty-series";
      const { status } = await runSimulation(inp, testAppId);
      expect(status).toEqual("failure");

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      expect(reader.timestepCount).toBe(0);

      // When simulation fails, no IDs are available so lookups return null
      const nodeSeries = await reader.getTimeSeries(
        IDS.J1,
        "junction",
        "pressure",
      );
      expect(nodeSeries).toBeNull();

      const linkSeries = await reader.getTimeSeries(IDS.P1, "pipe", "flow");
      expect(linkSeries).toBeNull();
    });

    it("reportingTimeStep accessor returns correct value", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({
          duration: 7200,
          hydraulicTimestep: 1800,
          reportTimestep: 900,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-reporting-timestep";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      expect(reader.reportingTimeStep).toBe(900);
    });

    it("reportingTimeStep throws when not initialized", () => {
      const storage = new InMemoryStorage("test-timestep-uninitialized");
      const reader = new EPSResultsReader(storage);

      expect(() => reader.reportingTimeStep).toThrow(/not initialized/i);
    });

    it("qualityType returns 'age' when quality analysis is enabled", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .qualitySimulationType("age")
        .timing({ duration: 7200, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
        includeQuality: true,
      });

      const testAppId = "test-quality-type-age";
      await runSimulation(inp, testAppId, undefined, { runQuality: true });

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      expect(reader.qualityType).toBe("age");
    });

    it("qualityType returns 'trace' when trace analysis is enabled", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .qualitySimulationType("trace")
        .qualityTraceNodeId(IDS.R1)
        .timing({ duration: 7200, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-quality-type-trace";
      await runSimulation(inp, testAppId, undefined, { runQuality: true });

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      expect(reader.qualityType).toBe("trace");

      const results = await reader.getResultsForTimestep(0);
      const junction = results.getJunction(IDS.J1);
      expect(junction?.waterTrace).not.toBeNull();
      expect(junction?.waterAge).toBeNull();
    });

    it("qualityType returns 'none' when quality analysis is not run", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 10 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-quality-type-none";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      expect(reader.qualityType).toBe("none");
    });

    it("qualityType throws when not initialized", () => {
      const storage = new InMemoryStorage("test-quality-type-uninitialized");
      const reader = new EPSResultsReader(storage);

      expect(() => reader.qualityType).toThrow(/not initialized/i);
    });
  });

  describe("getHeadRangesForNodes", () => {
    it("returns per-node min/max head matching the head time series", async () => {
      const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 120 })
        .aTank(IDS.T1, {
          elevation: 100,
          initialLevel: 15,
          minLevel: 5,
          maxLevel: 25,
          diameter: 120,
        })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.T1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .aPipe(IDS.P2, {
          startNodeId: IDS.T1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 7200, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-head-ranges-bulk";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const cases = [
        { nodeId: IDS.R1, type: "reservoir" as const },
        { nodeId: IDS.T1, type: "tank" as const },
        { nodeId: IDS.J1, type: "junction" as const },
      ];
      const bulk = reader.getHeadRangesForNodes(cases.map((c) => c.nodeId));

      expect(bulk.length).toBe(cases.length);
      for (let i = 0; i < cases.length; i++) {
        const { nodeId, type } = cases[i];
        const series =
          type === "reservoir"
            ? await reader.getTimeSeries(nodeId, "reservoir", "head")
            : type === "tank"
              ? await reader.getTimeSeries(nodeId, "tank", "head")
              : await reader.getTimeSeries(nodeId, "junction", "head");

        expect(series).not.toBeNull();
        const expectedMin = Math.min(...series!.values);
        const expectedMax = Math.max(...series!.values);

        const [min, max] = bulk[i];
        expect(min).toBeCloseTo(expectedMin, 3);
        expect(max).toBeCloseTo(expectedMax, 3);
      }
    });

    it("returns equal min and max for a steady-state (single-timestep) run", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-head-ranges-steady";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const bulk = reader.getHeadRangesForNodes([IDS.J1]);
      const [min, max] = bulk[0];
      expect(min).toBeCloseTo(max, 6);
    });

    it("returns [Infinity, -Infinity] for unknown node ids while preserving order", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-head-ranges-bulk-mixed";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const bulk = reader.getHeadRangesForNodes([IDS.J1, 999]);
      expect(bulk.length).toBe(2);
      expect(bulk[0][0]).toBeLessThanOrEqual(bulk[0][1]);
      expect(bulk[1]).toEqual([Infinity, -Infinity]);
    });

    it("returns an empty array for an empty input", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-head-ranges-bulk-empty";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const bulk = reader.getHeadRangesForNodes([]);
      expect(bulk.length).toBe(0);
    });

    it("returns [Infinity, -Infinity] entries when reader is not initialized", () => {
      const storage = new InMemoryStorage(
        "test-head-ranges-bulk-uninitialized",
      );
      const reader = new EPSResultsReader(storage);

      const bulk = reader.getHeadRangesForNodes([1, 2]);
      expect(bulk).toEqual([
        [Infinity, -Infinity],
        [Infinity, -Infinity],
      ]);
    });

    it("reads node_stats.bin during initialize() and makes no storage calls in getHeadRangesForNodes", async () => {
      const IDS = { R1: 1, T1: 2, J1: 3, P1: 4, P2: 5 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 120 })
        .aTank(IDS.T1, {
          elevation: 100,
          initialLevel: 15,
          minLevel: 5,
          maxLevel: 25,
          diameter: 120,
        })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.T1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .aPipe(IDS.P2, {
          startNodeId: IDS.T1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 7200, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-head-ranges-bulk-readcount";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const getFileSpy = vi.spyOn(storage, "getFile");
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      // node_stats.bin is loaded once during initialize()
      const nodeStatsOpens = getFileSpy.mock.calls.filter(
        ([key]) => key === "node_stats.bin",
      );
      expect(nodeStatsOpens.length).toBe(1);

      // getHeadRangesForNodes reads from in-memory data — no further storage calls
      getFileSpy.mockClear();
      reader.getHeadRangesForNodes([IDS.R1, IDS.T1, IDS.J1]);
      expect(getFileSpy).not.toHaveBeenCalled();
    });
  });

  describe("getNodeExtremes", () => {
    const IDS = { R1: 1, J1: 2, P1: 3, PATTERN: 4 } as const;

    const readerWithPeaksBetweenReportSteps = async (appId: string) => {
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100.1 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aDemandPattern(IDS.PATTERN, "peaks", [2, 3, 2, 1, 2])
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10, patternId: IDS.PATTERN }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({
            duration: 7200,
            hydraulicTimestep: 3600,
            reportTimestep: 3600,
            patternTimestep: 1800,
          })
          .build(),
      });
      await runSimulation(inp, appId);

      const reader = new EPSResultsReader(new InMemoryStorage(appId));
      await reader.initialize();
      return reader;
    };

    it("keeps the time of extremes between report steps", async () => {
      const reader = await readerWithPeaksBetweenReportSteps(
        "test-extremes-between",
      );

      const { pressure, head } = reader.getNodeExtremes(IDS.J1)!;

      expect(pressure.min.time).toEqual(1800);
      expect(pressure.max.time).toEqual(5400);
      expect(head.min.time).toEqual(1800);
      expect(head.max.time).toEqual(5400);

      const series = await reader.getTimeSeries(IDS.J1, "junction", "pressure");
      expect(pressure.min.value).toBeLessThan(Math.min(...series!.values));
      expect(pressure.max.value).toBeGreaterThan(Math.max(...series!.values));
      expect(head.min.value).toBeCloseTo(pressure.min.value + 10, 3);
      expect(head.max.value).toBeCloseTo(pressure.max.value + 10, 3);
    });

    it("keeps the first time when the value never changes", async () => {
      const reader = await readerWithPeaksBetweenReportSteps(
        "test-extremes-constant",
      );

      const { head } = reader.getNodeExtremes(IDS.R1)!;

      expect(head.min.value).toEqual(head.max.value);
      expect(head.min.time).toEqual(0);
      expect(head.max.time).toEqual(0);
    });

    it("returns null for a node missing from the results", async () => {
      const reader = await readerWithPeaksBetweenReportSteps(
        "test-extremes-missing",
      );

      expect(reader.getNodeExtremes(999)).toBeNull();
    });
  });

  describe("getTankLevelExtremes", () => {
    it("matches the level series when pressure is in psi", async () => {
      const IDS = { T1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, {
          elevation: 100,
          initialLevel: 20,
          minLevel: 0,
          maxLevel: 30,
          diameter: 50,
        })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 100 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.T1,
          endNodeId: IDS.J1,
          length: 100,
          diameter: 12,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.GPM.units,
        simulationSettings: SimulationSettingsBuilder.with()
          .timing({
            duration: 7200,
            hydraulicTimestep: 3600,
            reportTimestep: 3600,
          })
          .build(),
      });
      const appId = "test-tank-level-extremes";
      await runSimulation(inp, appId);
      const reader = new EPSResultsReader(new InMemoryStorage(appId));
      await reader.initialize();

      const { min, max } = reader.getTankLevelExtremes(IDS.T1)!;

      const { values } = (await reader.getTimeSeries(IDS.T1, "tank", "level"))!;
      expect(max.time).toEqual(0);
      expect(max.value).toBeCloseTo(values[0], 3);
      expect(min.time).toEqual(7200);
      expect(min.value).toBeCloseTo(values[2], 3);
    });
  });

  describe("iterateTimeSeries", () => {
    it("does not call onResult when not initialized", async () => {
      const storage = new InMemoryStorage("test-its-uninitialized");
      const reader = new EPSResultsReader(storage);
      const onResult = vi.fn();

      await reader.iterateTimeSeries(new Map(), ["pressure"], onResult);

      expect(onResult).not.toHaveBeenCalled();
    });

    it("calls onResult once per property per asset", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-its-call-count";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const calls: Array<{ metric: string; assetId: number }> = [];
      await reader.iterateTimeSeries(
        hydraulicModel.assets,
        ["pressure", "flow"],
        async (metric, asset) => {
          calls.push({ metric, assetId: asset.id });
          return Promise.resolve();
        },
      );

      // 3 assets × 2 properties = 6 calls
      expect(calls).toHaveLength(6);
      expect(calls.filter((c) => c.metric === "pressure")).toHaveLength(3);
      expect(calls.filter((c) => c.metric === "flow")).toHaveLength(3);
    });

    it("node property values match getResultsForTimestep", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 7200, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-its-node-values";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const seriesMap = new Map<string, TimeSeries | null>();
      await reader.iterateTimeSeries(
        hydraulicModel.assets,
        ["pressure", "head", "demand"],
        async (metric, asset, ts) => {
          if (asset.id === IDS.J1) seriesMap.set(metric, ts);
          return Promise.resolve();
        },
      );

      for (let t = 0; t < reader.timestepCount; t++) {
        const resultsReader = await reader.getResultsForTimestep(t);
        const junction = resultsReader.getJunction(IDS.J1)!;

        expect(seriesMap.get("pressure")!.values[t]).toBeCloseTo(
          junction.pressure,
          5,
        );
        expect(seriesMap.get("head")!.values[t]).toBeCloseTo(junction.head, 5);
        expect(seriesMap.get("demand")!.values[t]).toBeCloseTo(
          junction.demand,
          5,
        );
      }
    });

    it("link property values match getResultsForTimestep", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 7200, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-its-link-values";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const seriesMap = new Map<string, TimeSeries | null>();
      await reader.iterateTimeSeries(
        hydraulicModel.assets,
        ["flow", "velocity"],
        async (metric, asset, ts) => {
          if (asset.id === IDS.P1) seriesMap.set(metric, ts);
          return Promise.resolve();
        },
      );

      for (let t = 0; t < reader.timestepCount; t++) {
        const resultsReader = await reader.getResultsForTimestep(t);
        const pipe = resultsReader.getPipe(IDS.P1)!;

        expect(seriesMap.get("flow")!.values[t]).toBeCloseTo(pipe.flow, 5);
        expect(seriesMap.get("velocity")!.values[t]).toBeCloseTo(
          pipe.velocity,
          5,
        );
      }
    });

    it("pump status values match getResultsForTimestep", async () => {
      const IDS = { R1: 1, J1: 2, PUMP1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 50 })
        .aJunction(IDS.J1, { elevation: 0 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPump(IDS.PUMP1, { startNodeId: IDS.R1, endNodeId: IDS.J1 })
        .aPumpCurve({ id: IDS.PUMP1, points: [{ x: 20, y: 40 }] })
        .build();
      const simulationSettings = SimulationSettingsBuilder.with()
        .timing({ duration: 7200, hydraulicTimestep: 3600 })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });

      const testAppId = "test-its-pump-status";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      let pumpStatusTs: TimeSeries | null = null;
      await reader.iterateTimeSeries(
        hydraulicModel.assets,
        ["status"],
        async (metric, asset, ts) => {
          if (asset.id === IDS.PUMP1) pumpStatusTs = ts;
          return Promise.resolve();
        },
      );

      expect(pumpStatusTs).not.toBeNull();
      expect(pumpStatusTs!.values).toBeInstanceOf(Float32Array);
      expect(pumpStatusTs!.intervalsCount).toBe(reader.timestepCount);

      for (let t = 0; t < reader.timestepCount; t++) {
        const resultsReader = await reader.getResultsForTimestep(t);
        const pump = resultsReader.getPump(IDS.PUMP1)!;
        expect(pumpStatusTs!.values[t] >= 3).toBe(pump.status === "on");
      }
    });

    it("yields null for a node asset when property has no node mapping", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-its-node-null-property";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      let junctionFlowTs: TimeSeries | null | undefined = undefined;
      await reader.iterateTimeSeries(
        hydraulicModel.assets,
        ["flow"], // "flow" is not in NODE_RESULTS_PROPERTY_INDEX
        async (metric, asset, ts) => {
          if (asset.id === IDS.J1) junctionFlowTs = ts;
          return Promise.resolve();
        },
      );

      expect(junctionFlowTs).toBeNull();
    });

    it("yields null for a link asset when property has no link mapping", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-its-link-null-property";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      let pipePressureTs: TimeSeries | null | undefined = undefined;
      await reader.iterateTimeSeries(
        hydraulicModel.assets,
        ["pressure"], // "pressure" is not in LINK_RESULTS_PROPERTY_INDEX
        async (metric, asset, ts) => {
          if (asset.id === IDS.P1) pipePressureTs = ts;
          return Promise.resolve();
        },
      );

      expect(pipePressureTs).toBeNull();
    });

    it("throws when signal is aborted", async () => {
      const IDS = { R1: 1, J1: 2, P1: 3 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, { head: 100 })
        .aJunction(IDS.J1, { elevation: 10 })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 10 }])
        .aPipe(IDS.P1, {
          startNodeId: IDS.R1,
          endNodeId: IDS.J1,
          length: 1000,
          diameter: 300,
          roughness: 130,
        })
        .build();
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings: defaultSimulationSettings,
      });

      const testAppId = "test-its-abort";
      await runSimulation(inp, testAppId);

      const storage = new InMemoryStorage(testAppId);
      const reader = new EPSResultsReader(storage);
      await reader.initialize();

      const controller = new AbortController();
      controller.abort();

      await expect(
        reader.iterateTimeSeries(
          hydraulicModel.assets,
          ["pressure"],
          vi.fn(),
          controller.signal,
        ),
      ).rejects.toThrow();
    });
  });
});
