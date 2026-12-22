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
} from "@epanet-js/hydraulic-model";
import { fetchProject } from "./fetch-project";
import { importProject } from "./import-project";
import { saveCustomAttributes } from "./save-custom-attributes";
import {
  emptyCustomAttributesDefinition,
  getAttributes,
  setAttributes,
} from "@epanet-js/hydraulic-model";
import { useInProcessDb } from "../__test-helpers__/in-process-db";
import { USelection } from "src/selection";
import { api } from "@epanet-js/ejsdb/worker-api";
import type { MultiPolygon } from "geojson";
import type { BBox } from "@turf/helpers";
import { defaultMapThemeSymbology } from "src/state/map-themes";
import { toMapThemeSpec } from "../mappers/map-themes/to-rows";

describe("fetch-project integration", () => {
  useInProcessDb();

  it("round-trips a project through importProject -> fetchProject", async () => {
    const projectSettings: ProjectSettings = {
      ...defaultProjectSettings,
      name: "round-trip test",
    };
    const simulationSettings: SimulationSettings = {
      ...defaultSimulationSettings,
      minimumPressure: 1.25,
    };

    const hydraulicModel = HydraulicModelBuilder.with()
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

    const project = await fetchProject();

    expect(project.projectSettings.name).toBe("round-trip test");
    expect(project.simulationSettings.minimumPressure).toBe(1.25);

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
  });

  it("isolates state between tests (no leftover data from previous test)", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const project = await fetchProject();
    expect(project.hydraulicModel.assets.size).toBe(1);
  });

  it("round-trips pipe library data", async () => {
    const pipeLibrary = [
      {
        label: "Cast Iron",
        entries: [
          { age: 0, roughness: 130 },
          { age: 10, roughness: 100 },
        ],
      },
    ];

    const builder = HydraulicModelBuilder.with().aJunction(1);
    pipeLibrary.forEach((material) => builder.aPipeMaterial(material));

    await importProject({
      newDb: true,
      hydraulicModel: builder.build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const project = await fetchProject();
    expect(project.hydraulicModel.pipeMaterials).toEqual(pipeLibrary);
  });

  it("returns empty array when no pipe library was saved", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const project = await fetchProject();
    expect(project.hydraulicModel.pipeMaterials).toEqual([]);
  });

  it("round-trips the custom attributes definition", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const definition = setAttributes(
      emptyCustomAttributesDefinition(),
      "pipe",
      [{ id: "custom-1", label: "Material", type: "text" }],
    );
    await saveCustomAttributes(definition);

    const project = await fetchProject();
    expect(getAttributes(project.customAttributes, "pipe")).toEqual([
      { id: "custom-1", label: "Material", type: "text" },
    ]);
  });

  it("returns an empty definition when none was saved (migrated default)", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const project = await fetchProject();
    expect(project.customAttributes.size).toBe(0);
  });

  describe("when the roughness column is null", () => {
    const importPipeWithNullRoughness = () =>
      importProject({
        newDb: true,
        hydraulicModel: HydraulicModelBuilder.with()
          .aJunction(1)
          .aJunction(2)
          .aPipe(3, { startNodeId: 1, endNodeId: 2, roughness: null })
          .build(),
        projectSettings: defaultProjectSettings,
        simulationSettings: defaultSimulationSettings,
      });

    it("keeps it empty with fetchProject", async () => {
      await importPipeWithNullRoughness();

      const project = await fetchProject();

      expect(
        (project.hydraulicModel.assets.get(3) as Pipe).roughness,
      ).toBeNull();
    });
  });
});

describe("fetch-project id pools", () => {
  useInProcessDb();

  const IDS = {
    J1: 1,
    J2: 2,
    VALVE1: 20,
    PAT1: 40,
    PAT2: 41,
    CUR1: 60,
    CUR2: 61,
    ZONE1: 80,
    ZONE2: 81,
    CP1: 90,
    CP2: 91,
  } as const;

  const aSquare = (x: number): MultiPolygon => ({
    type: "MultiPolygon",
    coordinates: [
      [
        [
          [x, 0],
          [x + 1, 0],
          [x + 1, 1],
          [x, 1],
          [x, 0],
        ],
      ],
    ],
  });

  const seed = () =>
    importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aDemandPattern(IDS.PAT1, "PAT1", [1])
        .aDemandPattern(IDS.PAT2, "PAT2", [1])
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

  it("continues the pattern pool from the patterns table, not the asset maximum", async () => {
    await seed();

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("pattern")).toBe(IDS.PAT2 + 1);
    expect(factories.idPools.newId("asset")).toBe(IDS.J1 + 1);
  });

  it("does not reuse the id of a deleted pattern that a demand adjustment rule still names", async () => {
    const DELETED_PATTERN = IDS.PAT1 + 5;
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aDemandPattern(IDS.PAT1, "PAT1", [1])
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
      demandAdjustments: {
        adjustments: [
          {
            id: "max-day",
            version: "v1",
            label: "Max day",
            byPattern: { [DELETED_PATTERN]: { factor: 5 } },
          },
        ],
        activeId: "max-day",
      },
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("pattern")).toBe(DELETED_PATTERN + 1);
  });

  it("does not reuse the ids a selection set still names", async () => {
    const DELETED = { ASSET: IDS.J1 + 10, CUSTOMER_POINT: 5, ZONE: 7 };
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(IDS.J1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
      selectionSets: [
        {
          id: "set-1",
          label: "NORTH",
          selection: USelection.fromIds(
            [DELETED.ASSET],
            [DELETED.CUSTOMER_POINT],
            [DELETED.ZONE],
          ),
          groupId: null,
        },
      ],
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("asset")).toBe(DELETED.ASSET + 1);
    expect(factories.idPools.newId("customerPoint")).toBe(
      DELETED.CUSTOMER_POINT + 1,
    );
    expect(factories.idPools.newId("zone")).toBe(DELETED.ZONE + 1);
  });

  it("does not reuse the ids a zone definition still names", async () => {
    const DELETED = { SEED: IDS.J1 + 10, BOUNDARY: IDS.J1 + 20 };
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aZone({
          id: IDS.ZONE1,
          label: "ZA",
          geometry: aSquare(0),
          bbox: [0, 0, 1, 1] as BBox,
          definition: {
            kind: "trace",
            seeds: [IDS.J1, DELETED.SEED],
            stopRules: [
              {
                assetTypes: null,
                conditions: [
                  { field: "asset", op: "is", assetIds: [DELETED.BOUNDARY] },
                ],
              },
            ],
          },
        })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("asset")).toBe(DELETED.BOUNDARY + 1);
  });

  it("does not reuse the id of a deleted global energy price pattern", async () => {
    const DELETED_PATTERN = IDS.PAT1 + 5;
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aDemandPattern(IDS.PAT1, "PAT1", [1])
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: {
        ...defaultSimulationSettings,
        energyGlobalPatternId: DELETED_PATTERN,
      },
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("pattern")).toBe(DELETED_PATTERN + 1);
  });

  it("does not reuse the id of a deleted water quality trace node", async () => {
    const DELETED_NODE = IDS.J1 + 10;
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(IDS.J1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: {
        ...defaultSimulationSettings,
        qualityTraceNodeId: DELETED_NODE,
      },
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("asset")).toBe(DELETED_NODE + 1);
  });

  it("continues the curve pool from the curves table, not the asset maximum", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aCurve({
          id: IDS.CUR1,
          label: "CUR1",
          points: [{ x: 0, y: 1 }],
          type: "volume",
        })
        .aCurve({
          id: IDS.CUR2,
          label: "CUR2",
          points: [{ x: 0, y: 1 }],
          type: "volume",
        })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("curve")).toBe(IDS.CUR2 + 1);
    expect(factories.idPools.newId("asset")).toBe(IDS.J1 + 1);
  });

  it("continues the customer point pool from its own table, not the asset maximum", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aCustomerPoint(IDS.CP1)
        .aCustomerPoint(IDS.CP2)
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("customerPoint")).toBe(IDS.CP2 + 1);
  });

  const aJunctionWithACustomerPointAbove = () =>
    importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aCustomerPoint(IDS.CP2)
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

  it("continues the asset pool from the asset tables, not customer point ids", async () => {
    await aJunctionWithACustomerPointAbove();

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("asset")).toBe(IDS.J1 + 1);
  });

  it("continues the asset pool from the highest asset of any kind", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aJunction(IDS.J2)
        .aValve(IDS.VALVE1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("asset")).toBe(IDS.VALVE1 + 1);
  });

  it("continues the zone pool from the zones table, not the asset maximum", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aZone({
          id: IDS.ZONE1,
          label: "ZA",
          geometry: aSquare(0),
          bbox: [0, 0, 1, 1] as BBox,
        })
        .aZone({
          id: IDS.ZONE2,
          label: "ZB",
          geometry: aSquare(2),
          bbox: [2, 0, 3, 1] as BBox,
        })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const { factories } = await fetchProject();

    expect(factories.idPools.newId("zone")).toBe(IDS.ZONE2 + 1);
    expect(factories.idPools.newId("asset")).toBe(IDS.J1 + 1);
  });

  it("registers the zone labels in the label manager", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aZone({
          id: IDS.ZONE1,
          label: "ZA",
          geometry: aSquare(0),
          bbox: [0, 0, 1, 1] as BBox,
        })
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const { factories } = await fetchProject();

    expect(factories.labelManager.isLabelAvailable("ZA", "zone")).toBe(false);
    expect(
      factories.labelManager.isLabelAvailable("ZA", "zone", IDS.ZONE1),
    ).toBe(true);
  });
});

describe("fetch-project collections", () => {
  useInProcessDb();

  const importWithCollections = async () =>
    importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1)
        .aJunction(2)
        .build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
      selectionSets: [
        {
          id: "set-1",
          label: "Downtown loop",
          selection: USelection.fromIds([1, 2], []),
          groupId: null,
        },
        {
          id: "set-2",
          label: "Alpha zone",
          selection: USelection.fromIds([2], []),
          groupId: null,
        },
      ],
      bookmarks: [
        { id: "bookmark-1", label: "North reservoir", bbox: [-1, -2, 3, 4] },
        { id: "bookmark-2", label: "Pump station", bbox: [10, 20, 11, 21] },
      ],
    });

  it("returns a project with no collections when none were stored", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
    });

    const project = await fetchProject();

    expect(project.selectionSets).toEqual([]);
    expect(project.selectionSetGroups).toEqual([]);
    expect(project.bookmarks).toEqual([]);
  });

  it("round-trips selection set groups in the order they were created", async () => {
    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
      selectionSetGroups: [
        { id: "group-1", label: "DMAS", parentId: null },
        { id: "group-2", label: "PIPES", parentId: null },
      ],
    });

    const project = await fetchProject();

    expect(project.selectionSetGroups).toEqual([
      { id: "group-1", label: "DMAS", parentId: null },
      { id: "group-2", label: "PIPES", parentId: null },
    ]);
  });

  it("round-trips selection sets in the order they were created", async () => {
    await importWithCollections();

    const project = await fetchProject();

    expect(project.selectionSets).toEqual([
      {
        id: "set-1",
        label: "Downtown loop",
        selection: USelection.fromIds([1, 2], []),
        groupId: null,
      },
      {
        id: "set-2",
        label: "Alpha zone",
        selection: USelection.fromIds([2], []),
        groupId: null,
      },
    ]);
  });

  it("round-trips bookmarks in the order they were created", async () => {
    await importWithCollections();

    const project = await fetchProject();

    expect(project.bookmarks).toEqual([
      { id: "bookmark-1", label: "North reservoir", bbox: [-1, -2, 3, 4] },
      { id: "bookmark-2", label: "Pump station", bbox: [10, 20, 11, 21] },
    ]);
  });

  it("refuses to load a project holding a selection set it cannot read", async () => {
    await importWithCollections();
    await api.insertSelectionSet({
      id: "set-3",
      label: "Damaged",
      assets: new Uint8Array(6),
      customer_points: null,
      zones: null,
      group_id: null,
    });

    await expect(fetchProject()).rejects.toThrow(
      /Selection set: row data does not match schema/,
    );
  });

  describe("map themes", () => {
    const aTheme = (id: string, name: string) => ({
      id,
      name,
      spec: toMapThemeSpec(defaultMapThemeSymbology),
    });

    const importWithThemes = () =>
      importProject({
        newDb: true,
        hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
        projectSettings: defaultProjectSettings,
        simulationSettings: defaultSimulationSettings,
        mapThemes: [aTheme("theme-1", "Pressure"), aTheme("theme-2", "Zones")],
        activeMapThemeId: "theme-2",
      });

    it("returns no themes and none active when none were stored", async () => {
      await importProject({
        newDb: true,
        hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
        projectSettings: defaultProjectSettings,
        simulationSettings: defaultSimulationSettings,
      });

      const project = await fetchProject();

      expect(project.mapThemes).toEqual([]);
      expect(project.activeMapThemeId).toBeNull();
    });

    it("round-trips themes in the order they were created, with the active one", async () => {
      await importWithThemes();

      const project = await fetchProject();

      expect(project.mapThemes).toEqual([
        aTheme("theme-1", "Pressure"),
        aTheme("theme-2", "Zones"),
      ]);
      expect(project.activeMapThemeId).toEqual("theme-2");
    });

    it("keeps a theme in its place when it is saved again", async () => {
      await importWithThemes();
      await api.saveMapTheme({
        id: "theme-1",
        name: "Renamed",
        spec: JSON.stringify(toMapThemeSpec(defaultMapThemeSymbology)),
      });

      const project = await fetchProject();

      expect(project.mapThemes.map((theme) => theme.name)).toEqual([
        "Renamed",
        "Zones",
      ]);
    });

    it("refuses to load a project holding a theme it cannot read", async () => {
      await importWithThemes();
      await api.saveMapTheme({ id: "theme-3", name: "Damaged", spec: "{}" });

      await expect(fetchProject()).rejects.toThrow(
        /Map theme: spec does not match schema/,
      );
    });
  });
});
