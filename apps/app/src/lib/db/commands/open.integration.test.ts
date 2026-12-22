import { describe, expect, it } from "vitest";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import {
  defaultSimulationSettings,
  type SimulationSettings,
} from "src/simulation/simulation-settings";
import type { ProjectSettings } from "@epanet-js/project-settings";
import {
  type Junction,
  type Reservoir,
  type Pipe,
  type ZoneDefinition,
} from "@epanet-js/hydraulic-model";
import { ensureUniqueId } from "./ensure-unique-id";
import { exportDb } from "./export-db";
import { fetchProject } from "./fetch-project";
import { importProject } from "./import-project";
import { openProject } from "./open-project";
import { useInProcessDb } from "../__test-helpers__/in-process-db";
import { withTransaction } from "@epanet-js/ejsdb/worker-api";
import { USelection } from "src/selection";

describe("open integration", () => {
  useInProcessDb();

  it("round-trips a project through importProject -> exportDb -> openProject -> fetchProject", async () => {
    const projectSettings: ProjectSettings = {
      ...defaultProjectSettings,
      name: "open round-trip",
    };
    const simulationSettings: SimulationSettings = {
      ...defaultSimulationSettings,
      minimumPressure: 1.5,
    };

    const pipeLibrary = [
      {
        label: "PVC",
        entries: [
          { age: 0, roughness: 150 },
          { age: 20, roughness: 130 },
        ],
      },
    ];

    const hydraulicModel = HydraulicModelBuilder.with()
      .aPipeMaterial(pipeLibrary[0])
      .aJunction(1, { label: "J1", elevation: 10 })
      .aJunction(2, { label: "J2", elevation: 20 })
      .aReservoir(3, { label: "R1", elevation: 100 })
      .aPipe(4, {
        label: "P1",
        startNodeId: 1,
        endNodeId: 2,
        diameter: 150,
        length: 200,
      })
      .aPipe(5, {
        label: "P2",
        startNodeId: 3,
        endNodeId: 1,
        diameter: 200,
        length: 50,
      })
      .aDemandPattern(6, "daily", [1, 0.8, 1.2, 0.9])
      .aPumpCurve({
        id: 7,
        points: [
          { x: 0, y: 50 },
          { x: 10, y: 30 },
        ],
      })
      .aCustomerPoint(8, {
        coordinates: [0.5, 0.5],
        label: "CP1",
        connection: { pipeId: 4, junctionId: 2 },
      })
      .aCustomerPointDemand(8, [{ baseDemand: 5, patternId: 6 }])
      .aJunctionDemand(1, [{ baseDemand: 2.5, patternId: 6 }])
      .build();

    await importProject({
      newDb: true,
      hydraulicModel,
      projectSettings,
      simulationSettings,
    });

    const blob = await exportDb();
    const file = new File([blob], "round-trip.epnt", {
      type: "application/octet-stream",
    });

    const openResult = await openProject(file);
    expect(openResult.status).toBe("ok");

    const project = await fetchProject();

    expect(project.projectSettings.name).toBe("open round-trip");
    expect(project.simulationSettings.minimumPressure).toBe(1.5);

    expect(project.hydraulicModel.assets.size).toBe(5);
    const j1 = project.hydraulicModel.assets.get(1) as Junction;
    expect(j1.type).toBe("junction");
    expect(j1.label).toBe("J1");
    expect(j1.elevation).toBe(10);

    const reservoir = project.hydraulicModel.assets.get(3) as Reservoir;
    expect(reservoir.type).toBe("reservoir");
    expect(reservoir.elevation).toBe(100);

    const pipe = project.hydraulicModel.assets.get(4) as Pipe;
    expect(pipe.type).toBe("pipe");
    expect(pipe.diameter).toBe(150);
    expect(pipe.length).toBe(200);
    expect(pipe.connections).toEqual([1, 2]);

    expect(project.hydraulicModel.patterns.size).toBe(1);
    const pattern = project.hydraulicModel.patterns.get(6);
    expect(pattern?.label).toBe("daily");
    expect(pattern?.multipliers).toEqual([1, 0.8, 1.2, 0.9]);

    expect(project.hydraulicModel.curves.size).toBe(1);
    const curve = project.hydraulicModel.curves.get(7);
    expect(curve?.type).toBe("pump");
    expect(curve?.points).toEqual([
      { x: 0, y: 50 },
      { x: 10, y: 30 },
    ]);

    expect(project.hydraulicModel.customerPoints.size).toBe(1);
    const cp = project.hydraulicModel.customerPoints.get(8);
    expect(cp?.label).toBe("CP1");
    expect(cp?.coordinates).toEqual([0.5, 0.5]);
    expect(cp?.connection?.pipeId).toBe(4);
    expect(cp?.connection?.junctionId).toBe(2);

    expect(project.hydraulicModel.demands.customerPoints.get(8)).toEqual([
      { baseDemand: 5, patternId: 6 },
    ]);
    expect(project.hydraulicModel.demands.junctions.get(1)).toEqual([
      { baseDemand: 2.5, patternId: 6 },
    ]);

    expect(project.hydraulicModel.pipeMaterials).toEqual(pipeLibrary);
  });

  it("opens a project without a uniqueId as undefined (optional field)", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const blob = await exportDb();
    const file = new File([blob], "no-id.ejsdb", {
      type: "application/octet-stream",
    });

    const openResult = await openProject(file);
    expect(openResult.status).toBe("ok");
    expect((await fetchProject()).projectSettings.uniqueId).toBeUndefined();
  });

  it("preserves the uniqueId across a newDb=false rebuild that leaves settings untouched", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    const id = await ensureUniqueId();

    await importProject({
      newDb: false,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(2).build(),
      simulationSettings: defaultSimulationSettings,
    });

    expect((await fetchProject()).projectSettings.uniqueId).toBe(id);
  });

  it("carries the uniqueId when a newDb=false rebuild rewrites settings that include it", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    const id = await ensureUniqueId();
    const settingsWithId = (await fetchProject()).projectSettings;

    await importProject({
      newDb: false,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(2).build(),
      projectSettings: { ...settingsWithId, name: "renamed" },
      simulationSettings: defaultSimulationSettings,
    });

    const project = await fetchProject();
    expect(project.projectSettings.name).toBe("renamed");
    expect(project.projectSettings.uniqueId).toBe(id);
  });

  it("starts a fresh newDb=true project with no uniqueId", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await ensureUniqueId();

    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(2).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    expect((await fetchProject()).projectSettings.uniqueId).toBeUndefined();
  });

  it("migrates a file saved before the scenarios table existed", async () => {
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(1, { label: "J1" })
      .build();
    await importProject({
      newDb: true,
      hydraulicModel,
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("downgrade", (db) => {
      db.exec("DROP TABLE map_themes");
      db.exec("ALTER TABLE project DROP COLUMN active_map_theme_id");
      db.exec("DROP TABLE scenarios");
      db.exec("DROP TABLE scripts");
      db.exec("ALTER TABLE zones DROP COLUMN custom_attributes");
      db.exec("ALTER TABLE selection_sets DROP COLUMN zones");
      db.exec("DROP TABLE selection_set_groups");
      db.exec("ALTER TABLE selection_sets DROP COLUMN group_id");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_area");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_expansion");
      db.exec("DROP TABLE demand_adjustments");
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 21");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 21 });
    const rows = await withTransaction("count", (db) =>
      db.exec("SELECT COUNT(*) FROM scenarios", {
        returnValue: "resultRows",
      }),
    );
    expect(rows).toEqual([[0]]);
    const project = await fetchProject();
    expect(project.hydraulicModel.assets.size).toBe(1);
  });

  it("migrates a file saved before scripts were stored, opening with none", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("downgrade", (db) => {
      db.exec("DROP TABLE map_themes");
      db.exec("ALTER TABLE project DROP COLUMN active_map_theme_id");
      db.exec("DROP TABLE scripts");
      db.exec("ALTER TABLE zones DROP COLUMN custom_attributes");
      db.exec("ALTER TABLE selection_sets DROP COLUMN zones");
      db.exec("DROP TABLE selection_set_groups");
      db.exec("ALTER TABLE selection_sets DROP COLUMN group_id");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_area");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_expansion");
      db.exec("DROP TABLE demand_adjustments");
      db.exec("ALTER TABLE scenarios DROP COLUMN demand_adjustments");
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE scenarios DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 24");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 24 });
    const project = await fetchProject();
    expect(project.scripts).toEqual([]);
    expect(project.hydraulicModel.assets.size).toBe(1);
  });

  it("migrates a file saved before zones stored custom attributes, keeping its zones", async () => {
    const hydraulicModel = HydraulicModelBuilder.with()
      .aZone({
        id: 1,
        label: "NORTH",
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ],
            ],
          ],
        },
        bbox: [0, 0, 1, 1],
      })
      .build();
    await importProject({
      newDb: true,
      hydraulicModel,
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("downgrade", (db) => {
      db.exec("DROP TABLE map_themes");
      db.exec("ALTER TABLE project DROP COLUMN active_map_theme_id");
      db.exec("ALTER TABLE zones DROP COLUMN custom_attributes");
      db.exec("ALTER TABLE selection_sets DROP COLUMN zones");
      db.exec("DROP TABLE selection_set_groups");
      db.exec("ALTER TABLE selection_sets DROP COLUMN group_id");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_area");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_expansion");
      db.exec("DROP TABLE demand_adjustments");
      db.exec("ALTER TABLE scenarios DROP COLUMN demand_adjustments");
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE scenarios DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 25");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 25 });
    const project = await fetchProject();
    expect(project.hydraulicModel.zones.get(1)?.label).toBe("NORTH");
  });

  it("migrates a file saved before selection sets stored zones, keeping its sets", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
      selectionSets: [
        {
          id: "set-1",
          label: "Loop",
          selection: USelection.fromIds([1], []),
          groupId: null,
        },
      ],
    });
    await withTransaction("downgrade", (db) => {
      db.exec("DROP TABLE map_themes");
      db.exec("ALTER TABLE project DROP COLUMN active_map_theme_id");
      db.exec("ALTER TABLE selection_sets DROP COLUMN zones");
      db.exec("DROP TABLE selection_set_groups");
      db.exec("ALTER TABLE selection_sets DROP COLUMN group_id");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_area");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_expansion");
      db.exec("DROP TABLE demand_adjustments");
      db.exec("ALTER TABLE scenarios DROP COLUMN demand_adjustments");
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE scenarios DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 26");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 26 });
    const project = await fetchProject();
    expect(project.selectionSets).toHaveLength(1);
    expect(project.selectionSets[0].label).toBe("Loop");
    expect(USelection.getAssetIds(project.selectionSets[0].selection)).toEqual([
      1,
    ]);
  });

  it("migrates a file saved before map themes were stored, opening with none", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("downgrade", (db) => {
      db.exec("DROP TABLE map_themes");
      db.exec("ALTER TABLE project DROP COLUMN active_map_theme_id");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_area");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_expansion");
      db.exec("DROP TABLE demand_adjustments");
      db.exec("ALTER TABLE scenarios DROP COLUMN demand_adjustments");
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE scenarios DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 29");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 29 });
    const rows = await withTransaction("read", (db) =>
      db.exec(
        "SELECT (SELECT COUNT(*) FROM map_themes), active_map_theme_id FROM project",
        { returnValue: "resultRows" },
      ),
    );
    expect(rows).toEqual([[0, null]]);
    const project = await fetchProject();
    expect(project.hydraulicModel.assets.size).toBe(1);
  });

  it("migrates a file saved before pipes stored leakage, keeping its pipes", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .aJunction(2, { label: "J2" })
        .aPipe(3, { label: "P1", startNodeId: 1, endNodeId: 2 })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("downgrade", (db) => {
      db.exec("ALTER TABLE pipes DROP COLUMN leak_area");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_expansion");
      db.exec("DROP TABLE demand_adjustments");
      db.exec("ALTER TABLE scenarios DROP COLUMN demand_adjustments");
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE scenarios DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 30");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 30 });
    const project = await fetchProject();
    const pipe = project.hydraulicModel.assets.get(3) as Pipe;
    expect(pipe.label).toEqual("P1");
    expect(pipe.leakArea).toBeUndefined();
    expect(pipe.leakExpansion).toBeUndefined();
  });

  it("migrates a file saved before demand adjustments were stored, keeping its scenarios", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("downgrade", (db) => {
      db.exec("DROP TABLE demand_adjustments");
      db.exec("ALTER TABLE scenarios DROP COLUMN demand_adjustments");
      db.exec(
        "INSERT INTO scenarios (scenario_id, name, number, delta, simulation_settings) VALUES ('scenario-1', 'Scenario #1', 1, X'', '{}')",
      );
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE scenarios DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 31");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 31 });
    const rows = await withTransaction("read", (db) =>
      db.exec(
        "SELECT (SELECT COUNT(*) FROM demand_adjustments), scenario_id, simulation_settings, demand_adjustments FROM scenarios",
        { returnValue: "resultRows" },
      ),
    );
    expect(rows).toEqual([[0, "scenario-1", "{}", null]]);
    const project = await fetchProject();
    expect(project.hydraulicModel.assets.size).toBe(1);
  });

  it("migrates a file saved before the active demand adjustment had its own column", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("downgrade", (db) => {
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE scenarios DROP COLUMN active_demand_adjustment_id");
      db.exec(
        "INSERT INTO scenarios (scenario_id, name, number, delta) VALUES ('scenario-1', 'Scenario #1', 1, X'')",
      );
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 32");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 32 });
    const rows = await withTransaction("read", (db) =>
      db.exec(
        "SELECT (SELECT active_demand_adjustment_id FROM project), scenario_id, active_demand_adjustment_id FROM scenarios",
        { returnValue: "resultRows" },
      ),
    );
    expect(rows).toEqual([[null, "scenario-1", null]]);
    const project = await fetchProject();
    expect(project.hydraulicModel.assets.size).toBe(1);
  });

  it("round-trips pipe leakage through the saved file", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .aJunction(2, { label: "J2" })
        .aPipe(3, {
          label: "P1",
          startNodeId: 1,
          endNodeId: 2,
          leakArea: 1.5,
          leakExpansion: 0.01,
        })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    const blob = await exportDb();

    await openProject(new File([blob], "leakage.epnt"));

    const project = await fetchProject();
    const pipe = project.hydraulicModel.assets.get(3) as Pipe;
    expect(pipe.leakArea).toEqual(1.5);
    expect(pipe.leakExpansion).toEqual(0.01);
  });

  it("migrates a file whose selection set labels hold slashes, moving the sets into groups", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
      selectionSetGroups: [{ id: "group-1", label: "NORTH", parentId: null }],
      selectionSets: [
        {
          id: "set-1",
          label: "NORTH/Mains/Loop",
          selection: USelection.fromIds([1], []),
          groupId: null,
        },
        {
          id: "set-2",
          label: "Plain",
          selection: USelection.fromIds([1], []),
          groupId: null,
        },
      ],
    });
    await withTransaction("downgrade", (db) => {
      db.exec("DROP TABLE map_themes");
      db.exec("ALTER TABLE project DROP COLUMN active_map_theme_id");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_area");
      db.exec("ALTER TABLE pipes DROP COLUMN leak_expansion");
      db.exec("DROP TABLE demand_adjustments");
      db.exec("ALTER TABLE scenarios DROP COLUMN demand_adjustments");
      db.exec("ALTER TABLE project DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE scenarios DROP COLUMN active_demand_adjustment_id");
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 28");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 28 });
    const project = await fetchProject();
    expect(
      project.selectionSetGroups.map(({ label, parentId }) => ({
        label,
        parentId,
      })),
    ).toEqual([
      { label: "NORTH", parentId: null },
      { label: "Mains", parentId: "group-1" },
    ]);
    const mains = project.selectionSetGroups[1];
    expect(
      project.selectionSets.map(({ id, label, groupId }) => ({
        id,
        label,
        groupId,
      })),
    ).toEqual([
      { id: "set-1", label: "Loop", groupId: mains.id },
      { id: "set-2", label: "Plain", groupId: null },
    ]);
    expect(USelection.getAssetIds(project.selectionSets[0].selection)).toEqual([
      1,
    ]);
  });
  it("migrates a file saved before zones stored a definition, keeping its zones", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aZone({
          id: 1,
          label: "NORTH",
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [
                [
                  [0, 0],
                  [1, 0],
                  [1, 1],
                  [0, 0],
                ],
              ],
            ],
          },
          bbox: [0, 0, 1, 1],
        })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });
    await withTransaction("downgrade", (db) => {
      db.exec("ALTER TABLE zones DROP COLUMN definition");
      db.exec("PRAGMA user_version = 34");
    });
    const blob = await exportDb();

    const result = await openProject(new File([blob], "before.epnt"));

    expect(result).toMatchObject({ status: "migrated", fileVersion: 34 });
    const project = await fetchProject();
    expect(project.hydraulicModel.zones.get(1)?.label).toBe("NORTH");
    const rows = await withTransaction("read", (db) =>
      db.exec("SELECT label, definition FROM zones", {
        returnValue: "resultRows",
      }),
    );
    expect(rows).toEqual([["NORTH", null]]);
  });

  describe("zone definitions", () => {
    const square = {
      type: "MultiPolygon" as const,
      coordinates: [
        [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      ],
    };

    it("keeps a zone's definition through export and open", async () => {
      const definition: ZoneDefinition = {
        kind: "trace",
        seeds: [1],
        stopRules: [
          { assetTypes: ["tank", "reservoir"], conditions: [] },
          {
            assetTypes: ["pipe"],
            conditions: [
              { field: "diameter", op: "between", min: 300, max: null },
            ],
          },
        ],
      };
      await importProject({
        newDb: true,
        hydraulicModel: HydraulicModelBuilder.with()
          .aJunction(1)
          .aZone({
            id: 1,
            label: "NORTH",
            geometry: square,
            bbox: [0, 0, 1, 1],
            definition,
          })
          .aZone({
            id: 2,
            label: "SOUTH",
            geometry: square,
            bbox: [0, 0, 1, 1],
          })
          .build(),
        projectSettings: defaultProjectSettings,
        simulationSettings: defaultSimulationSettings,
      });
      const blob = await exportDb();

      await openProject(new File([blob], "zones.epnt"));

      const project = await fetchProject();
      expect(project.hydraulicModel.zones.get(1)?.definition).toEqual(
        definition,
      );
      expect(project.hydraulicModel.zones.get(2)?.definition).toBeNull();
    });
  });
});
