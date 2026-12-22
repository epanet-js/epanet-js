import { describe, expect, it } from "vitest";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustments,
} from "@epanet-js/hydraulic-model";
import { withTransaction } from "@epanet-js/ejsdb/worker-api";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { serializeDemandAdjustments, serializeSimulationSettings } from "..";
import { exportDb } from "./export-db";
import { fetchProject } from "./fetch-project";
import { importProject } from "./import-project";
import { openProject } from "./open-project";
import { useInProcessDb } from "../__test-helpers__/in-process-db";

const VERSION_BEFORE = 33;

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "v1",
  label: "Max day",
  defaultFactor: 1.2,
};

type StoredScenario = {
  multiplier?: number;
  rawSettings?: string;
  adjustments?: DemandAdjustment[];
  activeId?: string;
};

type ScenarioRow = {
  simulation_settings: string | null;
  demand_adjustments: string | null;
  active_demand_adjustment_id: string | null;
};

const settingsWith = (multiplier: number) =>
  JSON.stringify({
    ...(JSON.parse(
      serializeSimulationSettings(defaultSimulationSettings),
    ) as object),
    globalDemandMultiplier: multiplier,
  });

const openFileSavedBefore = async ({
  multiplier,
  demandAdjustments,
  scenario,
}: {
  multiplier: number;
  demandAdjustments?: DemandAdjustments;
  scenario?: StoredScenario;
}) => {
  await importProject({
    newDb: true,
    hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
    projectSettings: defaultProjectSettings,
    simulationSettings: defaultSimulationSettings,
    demandAdjustments,
  });
  await withTransaction("downgrade", (db) => {
    db.exec(
      "UPDATE simulation_settings SET data = json_set(data, '$.globalDemandMultiplier', ?) WHERE id = 1",
      { bind: [multiplier] },
    );
    if (scenario) {
      db.exec(
        "INSERT INTO scenarios (scenario_id, name, number, delta, simulation_settings, demand_adjustments, active_demand_adjustment_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        {
          bind: [
            "scenario-1",
            "Scenario 1",
            1,
            new Uint8Array(),
            scenario.rawSettings ??
              (scenario.multiplier === undefined
                ? null
                : settingsWith(scenario.multiplier)),
            scenario.adjustments === undefined
              ? null
              : serializeDemandAdjustments(scenario.adjustments),
            scenario.activeId ?? null,
          ],
        },
      );
    }
    db.exec("ALTER TABLE zones DROP COLUMN definition");
    db.exec(`PRAGMA user_version = ${VERSION_BEFORE}`);
  });
  const blob = await exportDb();
  return openProject(new File([blob], "before.epnt"));
};

const storedRawSettings = () =>
  withTransaction("read-raw-settings", (db) => {
    const [row] = db.exec(
      "SELECT simulation_settings FROM scenarios WHERE scenario_id = 'scenario-1'",
      { returnValue: "resultRows", rowMode: "object" },
    ) as Pick<ScenarioRow, "simulation_settings">[];
    return row.simulation_settings;
  });

const storedMainMultiplier = () =>
  withTransaction("read-main-settings", (db) => {
    const [row] = db.exec("SELECT data FROM simulation_settings WHERE id = 1", {
      returnValue: "resultRows",
      rowMode: "object",
    }) as { data: string }[];
    return (JSON.parse(row.data) as { globalDemandMultiplier?: number })
      .globalDemandMultiplier;
  });

const storedScenario = () =>
  withTransaction("read-scenario", (db) => {
    const [row] = db.exec(
      "SELECT simulation_settings, demand_adjustments, active_demand_adjustment_id FROM scenarios WHERE scenario_id = 'scenario-1'",
      { returnValue: "resultRows", rowMode: "object" },
    ) as ScenarioRow[];
    return {
      multiplier:
        row.simulation_settings === null
          ? null
          : (
              JSON.parse(row.simulation_settings) as {
                globalDemandMultiplier?: number;
              }
            ).globalDemandMultiplier,
      adjustments:
        row.demand_adjustments === null
          ? null
          : (JSON.parse(row.demand_adjustments) as DemandAdjustment[]),
      activeId: row.active_demand_adjustment_id,
    };
  });

const labelsOf = (adjustments: DemandAdjustment[] | null | undefined) =>
  adjustments?.map(({ label }) => label);

describe("migration 0034: converting the global demand multiplier", () => {
  useInProcessDb();

  it("turns main's multiplier into an active demand adjustment and resets it", async () => {
    const result = await openFileSavedBefore({ multiplier: 1.5 });

    expect(result).toMatchObject({
      status: "migrated",
      fileVersion: VERSION_BEFORE,
    });
    const { demandAdjustments } = await fetchProject();
    expect(demandAdjustments!.adjustments).toEqual([
      expect.objectContaining({ label: "×1.5", defaultFactor: 1.5 }),
    ]);
    expect(demandAdjustments!.activeId).toEqual(
      demandAdjustments!.adjustments[0].id,
    );
  });

  it("adds the multiplier after the demand adjustments main already has", async () => {
    await openFileSavedBefore({
      multiplier: 1.5,
      demandAdjustments: { adjustments: [MAX_DAY], activeId: MAX_DAY.id },
    });

    const { demandAdjustments } = await fetchProject();
    expect(labelsOf(demandAdjustments!.adjustments)).toEqual([
      "Max day",
      "×1.5",
    ]);
    expect(demandAdjustments!.activeId).toEqual(
      demandAdjustments!.adjustments[1].id,
    );
  });

  it("leaves the adjustments of a project without a multiplier as they were", async () => {
    await openFileSavedBefore({
      multiplier: 1,
      demandAdjustments: { adjustments: [MAX_DAY], activeId: MAX_DAY.id },
      scenario: { multiplier: 1, activeId: MAX_DAY.id },
    });

    const { demandAdjustments } = await fetchProject();
    expect(demandAdjustments).toEqual({
      adjustments: [MAX_DAY],
      activeId: MAX_DAY.id,
    });
    expect(await storedScenario()).toEqual({
      multiplier: undefined,
      adjustments: null,
      activeId: MAX_DAY.id,
    });
  });

  it("pins a scenario that follows main's settings to main's new adjustment", async () => {
    await openFileSavedBefore({ multiplier: 1.5, scenario: {} });

    const { demandAdjustments } = await fetchProject();
    expect(await storedScenario()).toEqual({
      multiplier: null,
      adjustments: null,
      activeId: demandAdjustments!.activeId,
    });
  });

  it("pins a scenario with main's multiplier to main's new adjustment", async () => {
    await openFileSavedBefore({
      multiplier: 1.5,
      scenario: { multiplier: 1.5 },
    });

    const { demandAdjustments } = await fetchProject();
    expect(await storedScenario()).toEqual({
      multiplier: undefined,
      adjustments: null,
      activeId: demandAdjustments!.activeId,
    });
  });

  it("gives a scenario with a different multiplier only its own adjustment", async () => {
    await openFileSavedBefore({
      multiplier: 1.5,
      scenario: { multiplier: 0.8 },
    });

    const scenario = await storedScenario();
    expect(scenario.multiplier).toBeUndefined();
    expect(scenario.adjustments).toEqual([
      expect.objectContaining({ label: "×0.8", defaultFactor: 0.8 }),
    ]);
    expect(scenario.activeId).toEqual(scenario.adjustments![0].id);
  });

  it("pins a scenario without a multiplier to Base, keeping main's adjustments", async () => {
    await openFileSavedBefore({ multiplier: 1.5, scenario: { multiplier: 1 } });

    expect(await storedScenario()).toEqual({
      multiplier: undefined,
      adjustments: null,
      activeId: BASE_DEMAND_ADJUSTMENT_ID,
    });
  });

  it("keeps the active adjustment a scenario without a multiplier already chose", async () => {
    await openFileSavedBefore({
      multiplier: 1.5,
      demandAdjustments: { adjustments: [MAX_DAY], activeId: MAX_DAY.id },
      scenario: { multiplier: 1, activeId: MAX_DAY.id },
    });

    expect(await storedScenario()).toEqual({
      multiplier: undefined,
      adjustments: null,
      activeId: MAX_DAY.id,
    });
  });

  it("opens the project and leaves a scenario it cannot read as it was", async () => {
    const result = await openFileSavedBefore({
      multiplier: 1.5,
      scenario: { rawSettings: "{not json" },
    });

    expect(result.status).toEqual("migrated");
    const { demandAdjustments } = await fetchProject();
    expect(labelsOf(demandAdjustments!.adjustments)).toEqual(["×1.5"]);
    expect(await storedRawSettings()).toEqual("{not json");
  });

  it("leaves the scenarios as they were when it cannot convert main", async () => {
    await openFileSavedBefore({
      multiplier: 1.5,
      scenario: { multiplier: 1.5 },
    });
    await withTransaction("corrupt", (db) => {
      db.exec("UPDATE demand_adjustments SET data = '{not json' WHERE id = 1");
      db.exec("UPDATE scenarios SET active_demand_adjustment_id = NULL");
      db.exec(
        "UPDATE simulation_settings SET data = json_set(data, '$.globalDemandMultiplier', 1.5) WHERE id = 1",
      );
      db.exec(
        "UPDATE scenarios SET simulation_settings = json_set(simulation_settings, '$.globalDemandMultiplier', 1.5)",
      );
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec(`PRAGMA user_version = ${VERSION_BEFORE}`);
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result.status).toEqual("migrated");
    expect(await storedMainMultiplier()).toEqual(1.5);
    expect(await storedScenario()).toEqual({
      multiplier: 1.5,
      adjustments: null,
      activeId: null,
    });
  });

  it("adds the multiplier to a scenario's own adjustments", async () => {
    await openFileSavedBefore({
      multiplier: 1,
      scenario: {
        multiplier: 0.8,
        adjustments: [MAX_DAY],
        activeId: MAX_DAY.id,
      },
    });

    const scenario = await storedScenario();
    expect(scenario.multiplier).toBeUndefined();
    expect(labelsOf(scenario.adjustments)).toEqual(["Max day", "×0.8"]);
    expect(scenario.activeId).toEqual(scenario.adjustments![1].id);
  });

  it("leaves a file the open-time conversion already converted as it was", async () => {
    const converted: DemandAdjustment = {
      id: "converted",
      version: "v1",
      label: "×1.5",
      defaultFactor: 1.5,
    };
    await openFileSavedBefore({
      multiplier: 1,
      demandAdjustments: { adjustments: [converted], activeId: converted.id },
      scenario: { multiplier: 1, activeId: converted.id },
    });

    const { demandAdjustments } = await fetchProject();
    expect(demandAdjustments).toEqual({
      adjustments: [converted],
      activeId: converted.id,
    });
    expect(await storedScenario()).toEqual({
      multiplier: undefined,
      adjustments: null,
      activeId: converted.id,
    });
  });

  it("adds main's multiplier to the own adjustments of a scenario that follows main's settings", async () => {
    await openFileSavedBefore({
      multiplier: 1.5,
      scenario: { adjustments: [MAX_DAY] },
    });

    const scenario = await storedScenario();
    expect(labelsOf(scenario.adjustments)).toEqual(["Max day", "×1.5"]);
    expect(scenario.activeId).toEqual(scenario.adjustments![1].id);
  });

  it("removes the multiplier from main's and the scenarios' settings", async () => {
    await openFileSavedBefore({
      multiplier: 1.5,
      scenario: { multiplier: 0.8 },
    });

    expect(await storedMainMultiplier()).toBeUndefined();
    expect((await storedScenario()).multiplier).toBeUndefined();
  });

  it("removes a multiplier of 1 from the settings", async () => {
    await openFileSavedBefore({
      multiplier: 1,
      scenario: { multiplier: 1 },
    });

    expect(await storedMainMultiplier()).toBeUndefined();
    expect((await storedScenario()).multiplier).toBeUndefined();
  });
});
