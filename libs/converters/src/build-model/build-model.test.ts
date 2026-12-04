import type {
  CustomAttributeData,
  CustomerPointData,
  FlowModulatedSetpointControlData,
  TankLevelControlData,
  ZoneData,
  JunctionData,
  NetworkData,
  PipeData,
  RuleData,
  PumpData,
  ReservoirData,
  TankData,
  ValveData,
  VariableSpeedPumpControlData,
} from "../network-data";
import {
  WGS84,
  createProjectionMapper,
  type Proj4Projection,
} from "@epanet-js/projections";
import type {
  FlowModulatingValveControl,
  LevelSettingControl,
  VariableSpeedPumpControl,
} from "@epanet-js/hydraulic-model";
import {
  Asset,
  AssetsMap,
  Junction,
  Pipe,
  Pump,
  Reservoir,
  Tank,
  Valve,
  Zone,
  getAttributes,
} from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";

const webMercator: Proj4Projection = {
  type: "proj4",
  id: "EPSG:3857",
  name: "WGS 84 / Pseudo-Mercator",
  code: "EPSG:3857",
};

const aCatalogue = () => new Map([[webMercator.id, webMercator]]);

describe("build model from network data", () => {
  it("adds each pipe material once, ignoring letter case and invalid names", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        pipeMaterials: [
          {
            label: "CI",
            entries: [
              { age: 0, roughness: 0.03 },
              { age: 20, roughness: 0.88 },
            ],
          },
          { label: "ci", entries: [{ age: 0, roughness: 9 }] },
          { label: " PE", entries: [{ age: 0, roughness: 0.01 }] },
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.pipeMaterials).toEqual([
      {
        label: "CI",
        entries: [
          { age: 0, roughness: 0.03 },
          { age: 20, roughness: 0.88 },
        ],
      },
    ]);
  });

  it("builds a junction with its label, coordinates and elevation", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [aJunction({ ref: "1", label: "J1", elevation: 63 })],
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.coordinates).toEqual([10, 20]);
    expect(junction.elevation).toEqual(63);
  });

  it("leaves the elevation null when the source did not state one", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "1", label: "J1" })] }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.elevation).toBeNull();
  });

  it("generates a label when the source gave none, never using the ref", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "7" })] }),
      { projections: aCatalogue() },
    );

    const labels = [...hydraulicModel.assets.values()].map((a) => a.label);
    expect(labels).toEqual(["J1"]);
  });

  it("generates a label when the source gave an empty one", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "7", label: "  " })] }),
      { projections: aCatalogue() },
    );

    const labels = [...hydraulicModel.assets.values()].map((a) => a.label);
    expect(labels).toEqual(["J1"]);
  });

  it("keeps labels unique when the source repeats one", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "DUPLICATE" }),
          aJunction({ ref: "2", label: "DUPLICATE" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const labels = [...hydraulicModel.assets.values()].map((a) => a.label);
    expect(labels).toEqual(["DUPLICATE", "DUPLICATE_1"]);
  });

  it("de-duplicates a numbered label without renumbering it", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "NORTH_0000043" }),
          aJunction({ ref: "2", label: "NORTH_0000043" }),
          aJunction({ ref: "3", label: "NORTH_43" }),
          aJunction({ ref: "4", label: "NORTH_43" }),
          aJunction({ ref: "5", label: "NORTH_44" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const labels = [...hydraulicModel.assets.values()].map((a) => a.label);
    expect(labels).toEqual([
      "NORTH_0000043",
      "NORTH_0000043_1",
      "NORTH_43",
      "NORTH_43_1",
      "NORTH_44",
    ]);
  });

  it("reprojects coordinates with the projection the source coordinate system names", () => {
    const { hydraulicModel, projectSettings } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "J1", coordinates: [1113194.9, 0] }),
        ],
        crs: { type: "epsg", code: 3857 },
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.coordinates[0]).toBeCloseTo(10, 5);
    expect(junction.coordinates[1]).toBeCloseTo(0, 5);
    expect(projectSettings.projection).toEqual(webMercator);
  });

  it("keeps coordinates as they are when the source named no coordinate system", () => {
    const { projectSettings } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "1", label: "J1" })] }),
      { projections: aCatalogue() },
    );

    expect(projectSettings.projection).toEqual(WGS84);
  });

  it("places coordinates on a grid round their centre when the source is xy-grid", () => {
    const { hydraulicModel, projectSettings } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "J1", coordinates: [300000, 700000] }),
          aJunction({ ref: "2", label: "J2", coordinates: [300200, 700100] }),
        ],
        crs: { type: "xy-grid" },
      }),
      { projections: aCatalogue() },
    );

    expect(projectSettings.projection).toEqual({
      type: "xy-grid",
      id: "xy-grid",
      name: "XY Grid",
      centroid: [300100, 700050],
    });
    const { toSource } = createProjectionMapper(projectSettings.projection);
    const first = getByLabel(hydraulicModel.assets, "J1") as Junction;
    const second = getByLabel(hydraulicModel.assets, "J2") as Junction;
    expect(first.coordinates[0]).toBeCloseTo(-second.coordinates[0], 10);
    expect(Math.abs(first.coordinates[0])).toBeLessThan(0.01);
    expect(toSource(first.coordinates)[0]).toBeCloseTo(300000, 6);
    expect(toSource(first.coordinates)[1]).toBeCloseTo(700000, 6);
  });

  it("saves the original projection without reprojecting coordinates by it", () => {
    const { hydraulicModel, projectSettings } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "J1", coordinates: [10, 20] }),
        ],
        crs: { type: "epsg", code: 4326 },
      }),
      { projections: aCatalogue(), originalProjection: webMercator },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.coordinates).toEqual([10, 20]);
    expect(projectSettings.projection).toEqual(webMercator);
  });

  it("keeps coordinates as they are when the code is not in the catalogue", () => {
    const { projectSettings } = buildModel(
      aNetwork({ crs: { type: "epsg", code: 32129 } }),
      { projections: aCatalogue() },
    );

    expect(projectSettings.projection).toEqual(WGS84);
  });

  it("reports the bounds of what it built, in wgs84", () => {
    const { bounds } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", coordinates: [10, 20] }),
          aJunction({ ref: "2", coordinates: [12, 24] }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(bounds.extract()).toEqual([10, 20, 12, 24]);
  });

  it("reports no bounds when the source had nothing to build", () => {
    const { bounds } = buildModel(aNetwork(), {
      projections: aCatalogue(),
    });

    expect(bounds.isNothing()).toBe(true);
  });

  it("indexes every junction it builds", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "1", label: "J1" })] }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(hydraulicModel.assetIndex.hasNode(junction.id)).toBe(true);
  });
});

describe("build model unit system", () => {
  it("takes the unit system from the flow unit the source declared", () => {
    const { projectSettings } = buildModel(
      aNetwork({ units: { flow: "gal/min" } }),
      { projections: aCatalogue() },
    );

    expect(projectSettings.units.flow).toEqual("gal/min");
    expect(projectSettings.units.elevation).toEqual("ft");
  });

  it("falls back to litres per second when the source declared no flow unit", () => {
    const { projectSettings } = buildModel(aNetwork({ units: {} }), {
      projections: aCatalogue(),
    });

    expect(projectSettings.units.flow).toEqual("l/s");
    expect(projectSettings.units.elevation).toEqual("m");
  });

  it("falls back to litres per second for a flow unit epanet cannot express", () => {
    const { projectSettings } = buildModel(
      aNetwork({ units: { flow: "l/d" } }),
      { projections: aCatalogue() },
    );

    expect(projectSettings.units.flow).toEqual("l/s");
  });

  it("keeps the pressure unit the source declared", () => {
    const { projectSettings } = buildModel(
      aNetwork({ units: { flow: "l/s", pressure: "bar" } }),
      { projections: aCatalogue() },
    );

    expect(projectSettings.units.pressure).toEqual("bar");
  });

  it("converts elevations when the source states a different unit", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [aJunction({ ref: "1", label: "J1", elevation: 10 })],
        units: { flow: "l/s", elevation: "ft" },
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.elevation).toBeCloseTo(3.048, 3);
  });

  it("leaves elevations alone when the source unit already matches", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [aJunction({ ref: "1", label: "J1", elevation: 10 })],
        units: { flow: "l/s", elevation: "m" },
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.elevation).toEqual(10);
  });
});

describe("build pipes from network data", () => {
  const twoJunctions = [
    aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
    aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
  ];

  it("connects a pipe to the nodes its refs name", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1" })],
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    const start = getByLabel(hydraulicModel.assets, "J1") as Junction;
    const end = getByLabel(hydraulicModel.assets, "J2") as Junction;

    expect(pipe.connections).toEqual([start.id, end.id]);
    expect(hydraulicModel.topology.getNodes(pipe.id)).toEqual([
      start.id,
      end.id,
    ]);
    expect(hydraulicModel.assetIndex.hasLink(pipe.id)).toEqual(true);
  });

  it("runs the polyline through the vertices", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [
          aPipe({
            ref: "10",
            label: "P1",
            vertices: [
              [0.4, 0.1],
              [0.6, 0.1],
            ],
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.coordinates).toEqual([
      [0, 0],
      [0.4, 0.1],
      [0.6, 0.1],
      [1, 0],
    ]);
  });

  it("keeps the declared length", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", length: 12.5 })],
        units: { flow: "l/s", length: "m" },
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.length).toEqual(12.5);
  });

  it("measures the geometry when the source declared no length", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1" })],
        units: { flow: "l/s", length: "m" },
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.length).toBeCloseTo(111195, 0);
  });

  it("converts the diameter into the project unit", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", diameter: 300 })],
        units: { flow: "gal/min", diameter: "mm" },
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.diameter).toBeCloseTo(11.811, 3);
  });

  it("keeps a stated zero diameter rather than inventing one", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", diameter: 0 })],
        units: { flow: "l/s", diameter: "mm" },
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.diameter).toEqual(0);
  });

  it("leaves the diameter blank when the source stated none", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1" })],
        units: { flow: "l/s", diameter: "mm" },
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.diameter).toBeNull();
  });

  it("drops a pipe whose endpoint is not in the model", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", endNodeRef: "404" })],
      }),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.assets.size).toEqual(2);
  });

  it("carries the inactive flag through", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", isActive: false })],
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.isActive).toEqual(false);
  });

  it("lets a pipe and a node share a label", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "J1" })],
      }),
      { projections: aCatalogue() },
    );

    const labels = [...hydraulicModel.assets.values()].map((a) => a.label);
    expect(labels).toEqual(["J1", "J2", "J1"]);
  });
});

describe("headloss formula", () => {
  const twoJunctions = [
    aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
    aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
  ];

  it("adopts the formula the network states", () => {
    const { projectSettings } = buildModel(
      aNetwork({ headlossFormula: "D-W" }),
      { projections: aCatalogue() },
    );

    expect(projectSettings.headlossFormula).toEqual("D-W");
    expect(projectSettings.defaults.pipe.roughness).toEqual(0.1);
  });

  it("falls back to hazen williams when the network states none", () => {
    const { projectSettings } = buildModel(aNetwork(), {
      projections: aCatalogue(),
    });

    expect(projectSettings.headlossFormula).toEqual("H-W");
    expect(projectSettings.defaults.pipe.roughness).toEqual(130);
  });

  it("leaves the roughness blank when the source stated none", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", length: 120 })],
        headlossFormula: "D-W",
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.roughness).toBeNull();
  });

  it("gives the formula default to a link the source described no pipe for", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", initialStatus: "cv" })],
        headlossFormula: "D-W",
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.roughness).toEqual(0.1);
    expect(pipe.length).toBeGreaterThan(0);
  });

  it("takes the Hazen-Williams default when that is the formula", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", initialStatus: "cv" })],
        headlossFormula: "H-W",
      }),
      { projections: aCatalogue() },
    );

    expect((getByLabel(hydraulicModel.assets, "P1") as Pipe).roughness).toEqual(
      130,
    );
  });

  it("carries the minor loss the source stated", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [
          aPipe({ ref: "10", label: "P1", initialStatus: "cv", minorLoss: 5 }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect((getByLabel(hydraulicModel.assets, "P1") as Pipe).minorLoss).toEqual(
      5,
    );
  });

  it("keeps a stated roughness", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pipes: [aPipe({ ref: "10", label: "P1", roughness: 0.7 })],
        headlossFormula: "D-W",
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.roughness).toEqual(0.7);
  });
});

const aPipe = (data: Partial<PipeData> & { ref: string }): PipeData => ({
  startNodeRef: "1",
  endNodeRef: "2",
  ...data,
});

describe("build demands from network data", () => {
  it("assigns a junction its demands, with the pattern each names", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [
          aJunction({
            ref: "1",
            label: "J1",
            demands: [
              { baseDemand: 24, patternRef: "7" },
              { baseDemand: 0.07 },
            ],
          }),
        ],
        patterns: [{ ref: "7", label: "DOM1", multipliers: [1, 0.5] }],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    const demands = hydraulicModel.demands.junctions.get(junction.id);
    const [pattern] = [...hydraulicModel.patterns.values()];

    expect(pattern).toEqual({
      id: pattern.id,
      label: "DOM1",
      type: "demand",
      multipliers: [1, 0.5],
    });
    expect(demands).toEqual([
      { baseDemand: 24, patternId: pattern.id },
      { baseDemand: 0.07 },
    ]);
  });

  it("converts a base demand into the project's flow unit", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "J1", demands: [{ baseDemand: 3600 }] }),
        ],
        units: { flow: "l/h" },
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(
      hydraulicModel.demands.junctions.get(junction.id)?.[0].baseDemand,
    ).toBeCloseTo(1, 9);
  });

  it("leaves a junction with no demands when the source stated none", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "1", label: "J1" })] }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(hydraulicModel.demands.junctions.get(junction.id)).toEqual([]);
    expect(hydraulicModel.patterns.size).toEqual(0);
  });
});

describe("build pumps and valves from network data", () => {
  const twoJunctions = [
    aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
    aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
  ];

  it("gives a pipe the material the source stated", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
          aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
        ],
        pipes: [aPipe({ ref: "10", label: "P1", material: "HPPE / PE100" })],
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.material).toEqual("HPPE / PE100");
  });

  it("connects a pump into the network", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pumps: [aPump({ ref: "10", label: "PU1", speed: 0.5 })],
      }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const start = getByLabel(hydraulicModel.assets, "J1") as Junction;
    const end = getByLabel(hydraulicModel.assets, "J2") as Junction;

    expect(pump.type).toEqual("pump");
    expect(pump.speed).toEqual(0.5);
    expect(hydraulicModel.topology.getNodes(pump.id)).toEqual([
      start.id,
      end.id,
    ]);
    expect(hydraulicModel.assetIndex.hasLink(pump.id)).toEqual(true);
  });

  it("connects a valve into the network", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        valves: [aValve({ ref: "10", label: "V1", kind: "tcv" })],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(valve.type).toEqual("valve");
    expect(valve.kind).toEqual("tcv");
    expect(hydraulicModel.assetIndex.hasLink(valve.id)).toEqual(true);
  });

  it("falls back to a throttle valve when the source kind is unknown", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        valves: [aValve({ ref: "10", label: "V1", kind: "unknown" })],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(valve.kind).toEqual("tcv");
  });

  it("gives a pump the curve it names, converted into the project's units", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pumps: [aPump({ ref: "10", label: "PU1", curveRef: "13" })],
        curves: [
          {
            ref: "13",
            label: "PUMP_CURVE",
            points: [
              { x: 10, y: 128 },
              { x: 40, y: 126 },
            ],
          },
        ],
        units: { flow: "l/s", elevation: "m" },
      }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const curve = hydraulicModel.curves.get(pump.curveId as number);

    expect(pump.definitionType).toEqual("curveId");
    expect(curve).toEqual({
      id: pump.curveId,
      label: "PUMP_CURVE",
      type: "pump",
      points: [
        { x: 10, y: 128 },
        { x: 40, y: 126 },
      ],
    });
  });

  it("gives a pump the efficiency curve it names, as flow against a percentage", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pumps: [
          aPump({
            ref: "10",
            label: "PU1",
            curveRef: "13",
            efficiencyCurveRef: "14",
          }),
        ],
        curves: [
          { ref: "13", label: "PUMP_CURVE", points: [{ x: 10, y: 128 }] },
          {
            ref: "14",
            label: "PUMP_EFFICIENCY",
            points: [
              { x: 10, y: 60 },
              { x: 40, y: 80 },
            ],
          },
        ],
        units: { flow: "l/s", elevation: "ft" },
      }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const curve = hydraulicModel.curves.get(pump.efficiencyCurveId as number);

    expect(curve).toEqual({
      id: pump.efficiencyCurveId,
      label: "PUMP_EFFICIENCY",
      type: "efficiency",
      points: [
        { x: 10, y: 60 },
        { x: 40, y: 80 },
      ],
    });
  });

  it("generates a curve label when the source states none", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pumps: [aPump({ ref: "10", label: "PU1", curveRef: "13" })],
        curves: [{ ref: "13", points: [{ x: 10, y: 128 }] }],
      }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const curve = hydraulicModel.curves.get(pump.curveId as number);

    expect(curve?.label).toEqual("C1");
  });

  it("gives a pump the speed pattern it names", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pumps: [
          aPump({
            ref: "10",
            label: "PU1",
            speed: 1,
            speedPatternRef: "speed:10",
          }),
        ],
        patterns: [
          {
            ref: "speed:10",
            label: "PUMP_SCHEDULE",
            multipliers: [0.73, 0.67],
          },
        ],
      }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const pattern = hydraulicModel.patterns.get(pump.speedPatternId as number);

    expect(pump.speed).toEqual(1);
    expect(pattern).toEqual({
      id: pump.speedPatternId,
      label: "PUMP_SCHEDULE",
      type: "pumpSpeed",
      multipliers: [0.73, 0.67],
    });
  });

  it("shares one curve between the pumps that name it", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pumps: [
          aPump({ ref: "10", label: "PU1", curveRef: "13" }),
          aPump({ ref: "11", label: "PU2", curveRef: "13" }),
        ],
        curves: [{ ref: "13", points: [{ x: 10, y: 128 }] }],
      }),
      { projections: aCatalogue() },
    );

    const first = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const second = getByLabel(hydraulicModel.assets, "PU2") as Pump;

    expect(first.curveId).toEqual(second.curveId);
    expect(hydraulicModel.curves.size).toEqual(1);
  });

  it("leaves a pump on its default definition when it names no curve", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pumps: [aPump({ ref: "10", label: "PU1" })],
      }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    expect(pump.curveId).toBeNull();
    expect(hydraulicModel.curves.size).toEqual(0);
  });

  it("leaves a pump and a valve blank where the source said nothing", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        pumps: [aPump({ ref: "10", label: "PU1" })],
        valves: [aValve({ ref: "11", label: "V1", kind: "tcv" })],
      }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(pump.power).toBeNull();
    expect(valve.setting).toBeNull();
    expect(valve.diameter).toBeNull();
  });

  it("runs a valve polyline through its vertices", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        valves: [
          aValve({
            ref: "10",
            label: "V1",
            kind: "tcv",
            vertices: [[0.5, 0.2]],
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(valve.coordinates).toEqual([
      [0, 0],
      [0.5, 0.2],
      [1, 0],
    ]);
  });

  it("drops a valve whose endpoint is not in the model", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        valves: [
          aValve({ ref: "10", label: "V1", kind: "tcv", endNodeRef: "404" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.assets.size).toEqual(2);
  });
});

describe("valve remote target", () => {
  const threeJunctions = [
    aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
    aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
    aJunction({ ref: "3", label: "J3", coordinates: [2, 0] }),
  ];

  it("holds a prv's pressure at the node the source names", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetwork({
        junctions: threeJunctions,
        valves: [
          aValve({ ref: "10", label: "V1", kind: "prv", targetNodeRef: "3" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    const target = getByLabel(hydraulicModel.assets, "J3") as Junction;
    expect(valve.targetNodeId).toEqual(target.id);
    expect(issues).toEqual([]);
  });

  it("builds a PSV with a remote setpoint sustaining at its own inlet and raises an issue for it", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetwork({
        junctions: threeJunctions,
        valves: [
          aValve({ ref: "10", label: "V1", kind: "psv", targetNodeRef: "3" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(valve.targetNodeId).toBeUndefined();
    expect(issues).toEqual([
      {
        code: "remoteSetpointPsvUnsupported",
        severity: "warning",
        ref: "10",
        label: "V1",
      },
    ]);
  });

  it("ignores a remote setpoint on a valve that is neither a PRV nor a PSV, without raising an issue", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetwork({
        junctions: threeJunctions,
        valves: [
          aValve({ ref: "10", label: "V1", kind: "fcv", targetNodeRef: "3" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(valve.targetNodeId).toBeUndefined();
    expect(issues).toEqual([]);
  });

  it("raises issue for a PRV whose remote setpoint node is not defined in the network", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetwork({
        junctions: threeJunctions,
        valves: [
          aValve({ ref: "10", label: "V1", kind: "prv", targetNodeRef: "9" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(valve.targetNodeId).toBeUndefined();
    expect(issues).toContainEqual({
      code: "remoteSetpointNodeMissing",
      severity: "warning",
      ref: "10",
      label: "V1",
    });
  });

  it("keeps the schedule of a remote prv and raises an issue for it", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetwork({
        junctions: threeJunctions,
        valves: [
          aValve({
            ref: "10",
            label: "V1",
            kind: "prv",
            setting: 30,
            targetNodeRef: "3",
          }),
        ],
        controls: [
          {
            type: "timedSetting",
            link: { kind: "valve", ref: "10" },
            steps: [
              { time: 0, setting: 30 },
              { time: 43200, setting: 25 },
            ],
          },
        ],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(valve.targetNodeId).toBeDefined();
    expect(hydraulicModel.rawControls.simple).toHaveLength(2);
    expect(issues).toContainEqual({
      code: "remoteSetpointScheduleUnsupported",
      severity: "warning",
      ref: "10",
      label: "V1",
    });
  });
});

describe("valve setting units", () => {
  const twoJunctions = [
    aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
    aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
  ];

  const settingOf = (
    kind: ValveData["kind"],
    setting: number,
    units: NetworkData["units"],
  ) => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        valves: [aValve({ ref: "10", label: "V1", kind, setting })],
        units,
      }),
      { projections: aCatalogue() },
    );

    return (getByLabel(hydraulicModel.assets, "V1") as Valve).setting;
  };

  it("keeps a pressure regulator setting in the source pressure unit", () => {
    expect(settingOf("prv", 10, { flow: "gal/min", pressure: "mwc" })).toEqual(
      10,
    );
  });

  it("keeps a flow regulator setting in the source flow unit", () => {
    expect(settingOf("fcv", 100, { flow: "gal/min" })).toEqual(100);
  });

  it("converts a flow regulator setting when the project cannot adopt the source flow unit", () => {
    expect(settingOf("fcv", 100, { flow: "l/h" })).toBeCloseTo(0.0278, 4);
  });

  it("leaves a throttle valve setting unconverted", () => {
    expect(
      settingOf("tcv", 3600, { flow: "gal/min", pressure: "mwc" }),
    ).toEqual(3600);
  });

  it("leaves a positional valve setting unconverted", () => {
    expect(settingOf("pcv", 5.5, { flow: "gal/min", pressure: "mwc" })).toEqual(
      5.5,
    );
  });

  it("carries the valve minor loss", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: twoJunctions,
        valves: [
          aValve({
            ref: "10",
            label: "V1",
            kind: "pcv",
            setting: 5.5,
            minorLoss: 1,
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
    expect(valve.minorLoss).toEqual(1);
  });
});

const aPump = (data: Partial<PumpData> & { ref: string }): PumpData => ({
  startNodeRef: "1",
  endNodeRef: "2",
  ...data,
});

const aValve = (
  data: Partial<ValveData> & { ref: string; kind: ValveData["kind"] },
): ValveData => ({
  startNodeRef: "1",
  endNodeRef: "2",
  ...data,
});

const aReservoir = (
  data: Partial<ReservoirData> & { ref: string },
): ReservoirData => ({
  coordinates: [10, 20],
  ...data,
});

const aTank = (data: Partial<TankData> & { ref: string }): TankData => ({
  coordinates: [10, 20],
  ...data,
});

describe("build reservoirs from network data", () => {
  it("builds a reservoir with its head and elevation", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        reservoirs: [
          aReservoir({ ref: "1", label: "R1", elevation: 50, head: 100 }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const reservoir = getByLabel(hydraulicModel.assets, "R1") as Reservoir;
    expect(reservoir.type).toEqual("reservoir");
    expect(reservoir.elevation).toEqual(50);
    expect(reservoir.head).toEqual(100);
  });

  it("leaves the head blank when the source did not state one", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        reservoirs: [aReservoir({ ref: "1", label: "R1", elevation: 50 })],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const reservoir = getByLabel(hydraulicModel.assets, "R1") as Reservoir;
    expect(reservoir.head).toBeNull();
  });

  it("converts the head into the project unit", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        reservoirs: [aReservoir({ ref: "1", label: "R1", head: 10 })],
        units: { flow: "l/s", elevation: "ft" },
      }),
      { projections: aCatalogue() },
    );

    const reservoir = getByLabel(hydraulicModel.assets, "R1") as Reservoir;
    expect(reservoir.head).toBeCloseTo(3.048, 3);
  });

  it("gives a reservoir the head pattern it names", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        reservoirs: [
          aReservoir({
            ref: "1",
            label: "R1",
            head: 1,
            headPatternRef: "head:1",
          }),
        ],
        patterns: [
          { ref: "head:1", label: "HEAD_PROFILE", multipliers: [70, 71, 72] },
        ],
      }),
      { projections: aCatalogue() },
    );

    const reservoir = getByLabel(hydraulicModel.assets, "R1") as Reservoir;
    const pattern = hydraulicModel.patterns.get(
      reservoir.headPatternId as number,
    );

    expect(reservoir.head).toEqual(1);
    expect(pattern).toEqual({
      id: reservoir.headPatternId,
      label: "HEAD_PROFILE",
      type: "reservoirHead",
      multipliers: [70, 71, 72],
    });
  });

  it("indexes the reservoir as a node", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ reservoirs: [aReservoir({ ref: "1", label: "R1" })] }),
      { projections: aCatalogue() },
    );

    const reservoir = getByLabel(hydraulicModel.assets, "R1") as Reservoir;
    expect(hydraulicModel.assetIndex.hasNode(reservoir.id)).toEqual(true);
  });
});

describe("build tanks from network data", () => {
  it("builds a tank with its levels and diameter", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [
          aTank({
            ref: "1",
            label: "T1",
            elevation: 77,
            minLevel: 2,
            initialLevel: 12,
            maxLevel: 20,
            diameter: 10,
          }),
        ],
        units: {
          flow: "l/s",
          elevation: "m",
          level: "m",
          diameter: "mm",
          tankDiameter: "m",
        },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    expect(tank.type).toEqual("tank");
    expect(tank.elevation).toEqual(77);
    expect(tank.minLevel).toEqual(2);
    expect(tank.initialLevel).toEqual(12);
    expect(tank.maxLevel).toEqual(20);
    expect(tank.diameter).toEqual(10);
  });

  it("gives a tank the volume curve it names, in the project's units", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [aTank({ ref: "1", label: "T1", volumeCurveRef: "51" })],
        curves: [
          {
            ref: "51",
            label: "TK_VOL",
            points: [
              { x: 0, y: 0 },
              { x: 3, y: 1140 },
            ],
          },
        ],
        units: { volume: "m^3", level: "m" },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    const curve = hydraulicModel.curves.get(tank.volumeCurveId as number);

    expect(curve).toEqual({
      id: tank.volumeCurveId,
      label: "TK_VOL",
      type: "volume",
      points: [
        { x: 0, y: 0 },
        { x: 3, y: 1140 },
      ],
    });
  });

  it("converts a volume curve through the volume and level units", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [aTank({ ref: "1", label: "T1", volumeCurveRef: "51" })],
        curves: [{ ref: "51", points: [{ x: 1, y: 1 }] }],
        units: { volume: "ft^3", level: "ft" },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    const curve = hydraulicModel.curves.get(tank.volumeCurveId as number);

    expect(curve?.points[0].x).toBeCloseTo(0.3048, 6);
    expect(curve?.points[0].y).toBeCloseTo(0.0283168, 6);
  });

  it("reads a tank diameter in its own unit, not the one pipes are in", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [aTank({ ref: "1", label: "T1", diameter: 100 })],
        units: { diameter: "mm", tankDiameter: "ft" },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    expect(tank.diameter).toBeCloseTo(30.48, 6);
  });

  it("leaves the levels blank when the source stated none", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [aTank({ ref: "1", label: "T1" })],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    expect(tank.minLevel).toBeNull();
    expect(tank.initialLevel).toBeNull();
    expect(tank.maxLevel).toBeNull();
    expect(tank.diameter).toBeNull();
  });

  it("carries the overflow the source stated", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [aTank({ ref: "1", label: "T1", overflow: true })],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    expect(tank.overflow).toEqual(true);
  });

  it("leaves overflow on the default a drawn tank gets when the source stated none", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [aTank({ ref: "1", label: "T1" })],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    expect(tank.overflow).toEqual(false);
  });

  it("keeps a stated zero diameter rather than inventing one", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [aTank({ ref: "1", label: "T1", diameter: 0 })],
        units: { flow: "l/s", diameter: "mm" },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    expect(tank.diameter).toEqual(0);
  });

  it("keeps a stated initial level with no max level to hold it", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        tanks: [aTank({ ref: "1", label: "T1", initialLevel: 60 })],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    expect(tank.initialLevel).toEqual(60);
    expect(tank.maxLevel).toBeNull();
  });

  it("indexes the tank as a node", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ tanks: [aTank({ ref: "1", label: "T1" })] }),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    expect(hydraulicModel.assetIndex.hasNode(tank.id)).toEqual(true);
  });
});

describe("node active topology from network data", () => {
  const isActiveOf = (assets: AssetsMap, label: string) =>
    (getByLabel(assets, label) as Asset).isActive;

  const threeJunctions = [
    aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
    aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
    aJunction({ ref: "3", label: "J3", coordinates: [2, 0] }),
  ];

  it("deactivates both ends of a link the source put out of service", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: threeJunctions.slice(0, 2),
        pipes: [aPipe({ ref: "10", label: "P1", isActive: false })],
      }),
      { projections: aCatalogue() },
    );

    expect(isActiveOf(hydraulicModel.assets, "J1")).toEqual(false);
    expect(isActiveOf(hydraulicModel.assets, "J2")).toEqual(false);
  });

  it("keeps a node any active link still reaches", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: threeJunctions,
        pipes: [
          aPipe({ ref: "10", label: "P1", isActive: false }),
          aPipe({
            ref: "11",
            label: "P2",
            startNodeRef: "2",
            endNodeRef: "3",
            isActive: true,
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(isActiveOf(hydraulicModel.assets, "J1")).toEqual(false);
    expect(isActiveOf(hydraulicModel.assets, "J2")).toEqual(true);
    expect(isActiveOf(hydraulicModel.assets, "J3")).toEqual(true);
  });

  it("keeps a node no link reaches at all", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "1", label: "J1" })] }),
      { projections: aCatalogue() },
    );

    expect(isActiveOf(hydraulicModel.assets, "J1")).toEqual(true);
  });

  it("deactivates a tank whose only connector is out of service", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [aJunction({ ref: "1", label: "J1", coordinates: [0, 0] })],
        tanks: [aTank({ ref: "2", label: "T1", coordinates: [1, 0] })],
        pipes: [aPipe({ ref: "10", label: "P1", isActive: false })],
      }),
      { projections: aCatalogue() },
    );

    expect(isActiveOf(hydraulicModel.assets, "T1")).toEqual(false);
  });

  it("deactivates the ends of an inactive pump the same way", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: threeJunctions.slice(0, 2),
        pumps: [aPump({ ref: "10", label: "PU1", isActive: false })],
      }),
      { projections: aCatalogue() },
    );

    expect(isActiveOf(hydraulicModel.assets, "J1")).toEqual(false);
    expect(isActiveOf(hydraulicModel.assets, "PU1")).toEqual(false);
  });

  it("never leaves an active link reaching an inactive node", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: threeJunctions,
        pipes: [
          aPipe({ ref: "10", label: "P1", isActive: false }),
          aPipe({
            ref: "11",
            label: "P2",
            startNodeRef: "2",
            endNodeRef: "3",
            isActive: true,
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    for (const asset of hydraulicModel.assets.values()) {
      if (!asset.isLink || !asset.isActive) continue;

      for (const nodeId of hydraulicModel.topology.getNodes(asset.id)) {
        expect(hydraulicModel.assets.get(nodeId)!.isActive).toEqual(true);
      }
    }
  });
});

describe("build controls from network data", () => {
  const aPumpedTank = {
    junctions: [aJunction({ ref: "1", label: "J1", coordinates: [0, 0] })],
    tanks: [aTank({ ref: "2", label: "T1", coordinates: [1, 0] })],
    pumps: [
      aPump({ ref: "10", label: "PU1", startNodeRef: "1", endNodeRef: "2" }),
    ],
  };

  it("gives the pump the tank level control the source stated", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ ...aPumpedTank, controls: [aTankLevelControl()] }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
    const [control] = hydraulicModel.controls as LevelSettingControl[];

    expect(control.type).toEqual("level-setting");
    expect(control.linkId).toEqual(pump.id);
    expect(control.tankId).toEqual(tank.id);
    expect(control.on).toEqual({ level: 7.12, setting: 0.8113 });
    expect(control.off).toEqual({ level: 7.92 });
  });

  it("finds the control from both the pump and the tank", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ ...aPumpedTank, controls: [aTankLevelControl()] }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;

    expect([...hydraulicModel.controlsLookup.getControls(pump.id)]).toEqual(
      hydraulicModel.controls,
    );
    expect([...hydraulicModel.controlsLookup.getControls(tank.id)]).toEqual(
      hydraulicModel.controls,
    );
  });

  it("converts the levels into the project's units", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        ...aPumpedTank,
        controls: [aTankLevelControl()],
        units: { flow: "gal/min", level: "m" },
      }),
      { projections: aCatalogue() },
    );

    const [control] = hydraulicModel.controls as LevelSettingControl[];
    expect(control.on.level).toBeCloseTo(23.3596, 3);
    expect(control.off.level).toBeCloseTo(25.9843, 3);
    expect(control.on.setting).toEqual(0.8113);
  });

  it("drops a control naming an asset that never arrived", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        ...aPumpedTank,
        controls: [
          aTankLevelControl({ link: { kind: "pump", ref: "404" } }),
          aTankLevelControl({ tankRef: "404" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
    const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;

    expect(hydraulicModel.controls).toEqual([]);
    expect(hydraulicModel.controlsLookup.hasControls(pump.id)).toEqual(false);
    expect(hydraulicModel.controlsLookup.hasControls(tank.id)).toEqual(false);
  });

  it("leaves the controls empty when the source states none", () => {
    const { hydraulicModel } = buildModel(aNetwork(aPumpedTank), {
      projections: aCatalogue(),
    });

    expect(hydraulicModel.controls).toEqual([]);
  });

  describe("variable speed pumps", () => {
    it("builds the pump's control", () => {
      const { hydraulicModel, issues } = buildModel(
        aNetwork({
          junctions: [
            aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
            aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
            aJunction({ ref: "3", label: "J3", coordinates: [2, 0] }),
          ],
          tanks: [aTank({ ref: "4", label: "T1", coordinates: [3, 0] })],
          pumps: [
            aPump({
              ref: "10",
              label: "PU1",
              startNodeRef: "1",
              endNodeRef: "2",
            }),
            aPump({
              ref: "11",
              label: "PU2",
              startNodeRef: "1",
              endNodeRef: "2",
            }),
          ],
          controls: [
            aVariableSpeedPumpControl({
              link: { kind: "pump", ref: "10" },
              quantity: "pressure",
              target: { kind: "junction", ref: "3" },
              value: 35,
              minSpeed: 0.2,
              maxSpeed: 1.5,
              laggedPumpRefs: ["11"],
              schedule: [
                { time: 0, target: 35 },
                { time: 21600, target: 40 },
              ],
              tankLevels: { tankRef: "4", onLevel: 2, offLevel: 6 },
            }),
          ],
        }),
        { projections: aCatalogue() },
      );

      const pump = getByLabel(hydraulicModel.assets, "PU1") as Pump;
      const lag = getByLabel(hydraulicModel.assets, "PU2") as Pump;
      const node = getByLabel(hydraulicModel.assets, "J3") as Junction;
      const tank = getByLabel(hydraulicModel.assets, "T1") as Tank;
      const [control] = hydraulicModel.controls as VariableSpeedPumpControl[];

      const { id, ...rest } = control;
      expect(typeof id).toEqual("string");
      expect(rest).toEqual({
        type: "variable-speed-pump",
        linkId: pump.id,
        quantity: "pressure",
        targetId: node.id,
        target: 35,
        minSpeed: 0.2,
        maxSpeed: 1.5,
        laggedPumpIds: [lag.id],
        schedule: [
          { time: 0, target: 35 },
          { time: 21600, target: 40 },
        ],
        tankLevels: { tankId: tank.id, onLevel: 2, offLevel: 6 },
      });
      expect(issues).toEqual([]);
      expect([...hydraulicModel.controlsLookup.getControls(pump.id)]).toEqual(
        hydraulicModel.controls,
      );
    });
  });

  describe("flow modulating valves", () => {
    const aModulatedPrv = (
      valve: Partial<ValveData> = {},
      control: Partial<FlowModulatedSetpointControlData> = {},
    ): Partial<NetworkData> => ({
      junctions: [
        aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
        aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
        aJunction({ ref: "3", label: "J3", coordinates: [2, 0] }),
      ],
      pipes: [
        aPipe({ ref: "11", label: "P1", startNodeRef: "2", endNodeRef: "3" }),
      ],
      valves: [
        aValve({
          ref: "10",
          label: "V1",
          kind: "prv",
          startNodeRef: "1",
          endNodeRef: "2",
          minorLoss: 3,
          ...valve,
        }),
      ],
      controls: [aFlowModulatedSetpointControl(control)],
    });

    const builtControl = (hydraulicModel: {
      controls: unknown[];
    }): FlowModulatingValveControl => {
      const [control] = hydraulicModel.controls as FlowModulatingValveControl[];
      return control;
    };

    it("builds the valve's control at its outlet", () => {
      const { hydraulicModel, issues } = buildModel(aNetwork(aModulatedPrv()), {
        projections: aCatalogue(),
      });

      const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
      const outlet = getByLabel(hydraulicModel.assets, "J2") as Junction;
      const { id, ...rest } = builtControl(hydraulicModel);

      expect(typeof id).toEqual("string");
      expect(rest).toEqual({
        type: "flow-modulating-valve",
        linkId: valve.id,
        points: [
          { flow: 0, pressure: 48.6 },
          { flow: 0.78, pressure: 31.6 },
        ],
        interpolate: true,
        sensorLinkId: valve.id,
        controlNodeId: outlet.id,
      });
      expect(issues).toEqual([]);
      expect([...hydraulicModel.controlsLookup.getControls(valve.id)]).toEqual(
        hydraulicModel.controls,
      );
    });

    it("sets the valve to the pressure the curve starts at", () => {
      const { hydraulicModel } = buildModel(aNetwork(aModulatedPrv()), {
        projections: aCatalogue(),
      });

      const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
      expect(valve.setting).toEqual(48.6);
      expect(valve.minorLoss).toEqual(3);
    });

    it("senses the flow of the link the source names", () => {
      const { hydraulicModel } = buildModel(
        aNetwork(aModulatedPrv({}, { source: { kind: "pipe", ref: "11" } })),
        { projections: aCatalogue() },
      );

      const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
      expect(builtControl(hydraulicModel).sensorLinkId).toEqual(pipe.id);
    });

    it("holds the pressure at the remote node the valve targets", () => {
      const { hydraulicModel } = buildModel(
        aNetwork(aModulatedPrv({ targetNodeRef: "3" })),
        { projections: aCatalogue() },
      );

      const remote = getByLabel(hydraulicModel.assets, "J3") as Junction;
      expect(builtControl(hydraulicModel).controlNodeId).toEqual(remote.id);
    });

    it("holds each pressure to the next flow when the source says so", () => {
      const { hydraulicModel } = buildModel(
        aNetwork(aModulatedPrv({}, { interpolation: "step" })),
        { projections: aCatalogue() },
      );

      expect(builtControl(hydraulicModel).interpolate).toEqual(false);
    });

    it("converts the curve when the project cannot adopt the source flow unit", () => {
      const { hydraulicModel } = buildModel(
        aNetwork({ ...aModulatedPrv(), units: { flow: "l/h" } }),
        { projections: aCatalogue() },
      );

      const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
      const { points } = builtControl(hydraulicModel);
      expect(points[0]).toEqual({ flow: 0, pressure: 48.6 });
      expect(points[1].flow).toBeCloseTo(0.78 / 3600, 6);
      expect(points[1].pressure).toEqual(31.6);
      expect(valve.setting).toEqual(48.6);
    });

    it("reports a control on a valve that is not a PRV", () => {
      const { hydraulicModel, issues } = buildModel(
        aNetwork(aModulatedPrv({ kind: "psv" })),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.controls).toEqual([]);
      expect(issues).toEqual([
        {
          code: "flowModulatedSetpointUnsupported",
          severity: "warning",
          ref: "10",
          label: "V1",
        },
      ]);
    });

    it("reports a control sensing a link that never arrived", () => {
      const { hydraulicModel, issues } = buildModel(
        aNetwork(aModulatedPrv({}, { source: { kind: "pipe", ref: "404" } })),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.controls).toEqual([]);
      expect(issues).toContainEqual(
        expect.objectContaining({ code: "flowModulatedSetpointUnsupported" }),
      );
    });

    it("reports a control with no points", () => {
      const { hydraulicModel, issues } = buildModel(
        aNetwork(aModulatedPrv({}, { points: [] })),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.controls).toEqual([]);
      expect(issues).toContainEqual(
        expect.objectContaining({ code: "flowModulatedSetpointUnsupported" }),
      );
    });
  });
});

describe("build custom attributes from network data", () => {
  it("defines an attribute on the kind that carries it", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "MATERIAL" })],
        junctions: [aJunction({ ref: "1" }), aJunction({ ref: "2" })],
        pipes: [
          aPipe({
            ref: "10",
            label: "PIPE",
            customAttributes: { "7": "HPPE/PE100" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(getAttributes(hydraulicModel.customAttributes, "pipe")).toEqual([
      { id: "custom-1", label: "MATERIAL", type: "text" },
    ]);
    expect(getAttributes(hydraulicModel.customAttributes, "junction")).toEqual(
      [],
    );

    const pipe = getByLabel(hydraulicModel.assets, "PIPE") as Pipe;
    expect(pipe.getProperty("custom-1")).toEqual("HPPE/PE100");
  });

  it("keeps a number attribute a number", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [
          anAttribute({ ref: "7", name: "DIAMETER", type: "number" }),
        ],
        junctions: [
          aJunction({ ref: "1", label: "J1", customAttributes: { "7": 125 } }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.getProperty("custom-1")).toEqual(125);
  });

  it("converts each value to the type of its attribute", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [
          anAttribute({ ref: "7", name: "DIAMETER", type: "number" }),
          anAttribute({ ref: "8", name: "CODE", type: "text" }),
        ],
        junctions: [
          aJunction({
            ref: "1",
            label: "J1",
            customAttributes: { "7": "125", "8": 40 },
          }),
          aJunction({
            ref: "2",
            label: "J2",
            customAttributes: { "7": "INS" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const first = getByLabel(hydraulicModel.assets, "J1") as Junction;
    const second = getByLabel(hydraulicModel.assets, "J2") as Junction;
    expect(first.getProperty("custom-1")).toEqual(125);
    expect(first.getProperty("custom-2")).toEqual("40");
    expect(second.hasProperty("custom-1")).toEqual(false);
  });

  it("gives each kind its own attribute even when the name repeats", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [
          anAttribute({ ref: "11", name: "DIAMETER", type: "number" }),
          anAttribute({ ref: "13", name: "DIAMETER" }),
        ],
        junctions: [
          aJunction({ ref: "1", label: "J1", customAttributes: { "11": 90 } }),
          aJunction({ ref: "2", label: "J2" }),
        ],
        pipes: [
          aPipe({
            ref: "10",
            label: "PIPE",
            startNodeRef: "1",
            endNodeRef: "2",
            customAttributes: { "13": "INS" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(getAttributes(hydraulicModel.customAttributes, "junction")).toEqual([
      { id: "custom-1", label: "DIAMETER", type: "number" },
    ]);
    expect(getAttributes(hydraulicModel.customAttributes, "pipe")).toEqual([
      { id: "custom-2", label: "DIAMETER", type: "text" },
    ]);

    const junction = getByLabel(hydraulicModel.assets, "J1") as Junction;
    expect(junction.getProperty("custom-1")).toEqual(90);
    const pipe = getByLabel(hydraulicModel.assets, "PIPE") as Pipe;
    expect(pipe.getProperty("custom-2")).toEqual("INS");
  });

  it("shares one attribute across the assets of a kind", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "OWNERSHIP" })],
        junctions: [
          aJunction({
            ref: "1",
            label: "J1",
            customAttributes: { "7": "OWNER_A" },
          }),
          aJunction({
            ref: "2",
            label: "J2",
            customAttributes: { "7": "PRV" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(getAttributes(hydraulicModel.customAttributes, "junction")).toEqual([
      { id: "custom-1", label: "OWNERSHIP", type: "text" },
    ]);
    expect(
      (getByLabel(hydraulicModel.assets, "J2") as Junction).getProperty(
        "custom-1",
      ),
    ).toEqual("PRV");
  });

  it("leaves an asset without the attribute untouched", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "OWNERSHIP" })],
        junctions: [
          aJunction({
            ref: "1",
            label: "J1",
            customAttributes: { "7": "OWNER_A" },
          }),
          aJunction({ ref: "2", label: "J2" }),
        ],
      }),
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J2") as Junction;
    expect(junction.getProperty("custom-1")).toBeUndefined();
  });

  it("defines a zone attribute and sets its value on the zone", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "AREA" })],
        zones: [
          aZone({ ref: "3", label: "NORTH", customAttributes: { "7": "LOW" } }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(getAttributes(hydraulicModel.customAttributes, "zone")).toEqual([
      { id: "custom-1", label: "AREA", type: "text" },
    ]);
    const [zone] = [...hydraulicModel.zones.values()];
    expect(zone.getProperty("custom-1")).toEqual("LOW");
  });

  it("keeps zones sharing a label apart when their attributes conflict", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "AREA" })],
        zones: [
          aZone({ ref: "3", label: "NORTH", customAttributes: { "7": "LOW" } }),
          aZone({
            ref: "4",
            label: "NORTH",
            customAttributes: { "7": "HIGH" },
          }),
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(
      [...hydraulicModel.zones.values()].map((zone) => zone.label),
    ).toEqual(["NORTH", "NORTH_1"]);
  });

  it("defines nothing when the source states no attributes", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({ junctions: [aJunction({ ref: "1", label: "J1" })] }),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.customAttributes.size).toEqual(0);
  });
});

describe("build zones from network data", () => {
  it("builds a zone with its label and closed geometry", () => {
    const { zones } = buildModel(
      aNetwork({ zones: [aZone({ ref: "3", label: "NORTH" })] }),
      { projections: aCatalogue() },
    ).hydraulicModel;

    expect([...zones.values()]).toEqual([
      new Zone(
        1,
        {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [0, 0],
                [10, 0],
                [10, 10],
                [0, 0],
              ],
            ],
          ],
        },
        [0, 0, 10, 10],
        { label: "NORTH" },
      ),
    ]);
  });

  it("registers the zone labels in the label manager", () => {
    const { factories } = buildModel(
      aNetwork({ zones: [aZone({ ref: "3", label: "NORTH" })] }),
      { projections: aCatalogue() },
    );

    expect(factories.labelManager.isLabelAvailable("NORTH", "zone")).toBe(
      false,
    );
  });

  it("generates a label when the source named no zone", () => {
    const { zones } = buildModel(aNetwork({ zones: [aZone({ ref: "3" })] }), {
      projections: aCatalogue(),
    }).hydraulicModel;

    expect([...zones.values()].map((zone) => zone.label)).toEqual(["Z1"]);
  });

  it("reprojects zone boundaries out of the source coordinate system", () => {
    const { zones } = buildModel(
      aNetwork({
        zones: [
          aZone({
            polygons: [
              [
                [
                  [1113194.9, 0],
                  [2226389.8, 0],
                  [1113194.9, 1118889.9],
                  [1113194.9, 0],
                ],
              ],
            ],
          }),
        ],
        crs: { type: "epsg", code: 3857 },
      }),
      { projections: aCatalogue() },
    ).hydraulicModel;

    const [zone] = [...zones.values()];
    const ring = zone.geometry.coordinates[0][0];
    expect(ring[0][0]).toBeCloseTo(10, 5);
    expect(ring[1][0]).toBeCloseTo(20, 5);
    expect(ring[2][1]).toBeCloseTo(10, 5);
  });

  it("merges boundaries the source gave the same name into one zone", () => {
    const { zones } = buildModel(
      aNetwork({
        zones: [
          aZone({ ref: "3", label: "SHARED" }),
          aZone({ ref: "4", label: "SHARED" }),
        ],
      }),
      { projections: aCatalogue() },
    ).hydraulicModel;

    expect(zones.size).toBe(1);
    const [zone] = [...zones.values()];
    expect(zone.label).toBe("SHARED");
    expect(zone.geometry.coordinates).toHaveLength(2);
  });

  it("builds no zones when the source states none", () => {
    const { zones } = buildModel(aNetwork(), {
      projections: aCatalogue(),
    }).hydraulicModel;

    expect(zones.size).toBe(0);
  });
});

describe("build customer points from network data", () => {
  it("builds an unallocated customer point with its label, location and demand", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customerPoints: [
          {
            ref: "0",
            label: "CUSTOMER",
            coordinates: [10, 20],
            demands: [{ baseDemand: 86400 }],
          },
        ],
        units: { flow: "l/s", customerDemand: "l/d" },
      }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.label).toEqual("CUSTOMER");
    expect(customerPoint.coordinates).toEqual([10, 20]);
    expect(customerPoint.connection).toBeNull();
    expect(hydraulicModel.demands.customerPoints.get(customerPoint.id)).toEqual(
      [{ baseDemand: 1 }],
    );
  });

  it("reads a customer's demand in the flow unit when the source states no unit of its own", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customerPoints: [
          {
            ref: "0",
            label: "CUSTOMER",
            coordinates: [0, 0],
            demands: [{ baseDemand: 2 }],
          },
        ],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(hydraulicModel.demands.customerPoints.get(customerPoint.id)).toEqual(
      [{ baseDemand: 2 }],
    );
  });

  it("generates a label and states no demand when the source gave neither", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customerPoints: [{ ref: "0", coordinates: [0, 0] }],
      }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.label).toEqual("CP1");
    expect(hydraulicModel.demands.customerPoints.get(customerPoint.id)).toEqual(
      [],
    );
  });

  it("connects a customer point to the pipe, the junction and the point on the pipe the source states", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetworkWithCustomerPoint({
        pipeRef: "10",
        nodeRef: "2",
        snapPoint: [0.5, 0],
      }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    const pipe = getByLabel(hydraulicModel.assets, "P1");
    const junction = getByLabel(hydraulicModel.assets, "J2");
    expect(customerPoint.connection).toEqual({
      pipeId: pipe?.id,
      junctionId: junction?.id,
      snapPoint: [0.5, 0],
    });
    expect(
      hydraulicModel.customerPointsLookup.getCustomerPoints(junction!.id),
    ).toContain(customerPoint);
    expect(issues).toEqual([]);
  });

  it("connects a customer point at the junction when the source states no point on the pipe", () => {
    const { hydraulicModel } = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "10", nodeRef: "1" }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.connection?.snapPoint).toEqual([0, 0]);
  });

  it("leaves a customer point unconnected and reports it when its node is not a junction", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "11", nodeRef: "3" }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.connection).toBeNull();
    expect(issues).toEqual([
      {
        code: "customerPointConnectionUnresolved",
        severity: "warning",
        ref: "0",
        label: "CUSTOMER",
      },
    ]);
  });

  it("leaves a customer point unconnected and reports it when its link is not a pipe", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "12", nodeRef: "1" }),
      { projections: aCatalogue() },
    );

    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.connection).toBeNull();
    expect(issues.map(({ code }) => code)).toEqual([
      "customerPointConnectionUnresolved",
    ]);
  });

  it("leaves a customer point unconnected and reports it when its pipe or its node is not in the network", () => {
    const missingPipe = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "99", nodeRef: "1" }),
      { projections: aCatalogue() },
    );
    const missingNode = buildModel(
      aNetworkWithCustomerPoint({ pipeRef: "10", nodeRef: "99" }),
      { projections: aCatalogue() },
    );

    for (const { hydraulicModel, issues } of [missingPipe, missingNode]) {
      const [customerPoint] = [...hydraulicModel.customerPoints.values()];
      expect(customerPoint.connection).toBeNull();
      expect(issues.map(({ code }) => code)).toEqual([
        "customerPointConnectionUnresolved",
      ]);
    }
  });

  it("defines a customer point's custom attributes on the customer point kind", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        customAttributes: [anAttribute({ ref: "7", name: "METER" })],
        customerPoints: [
          {
            ref: "0",
            label: "CUSTOMER",
            coordinates: [0, 0],
            customAttributes: { "7": "M-001" },
          },
        ],
      }),
      { projections: aCatalogue() },
    );

    expect(
      getAttributes(hydraulicModel.customAttributes, "customerPoint"),
    ).toEqual([{ id: "custom-1", label: "METER", type: "text" }]);
    const [customerPoint] = [...hydraulicModel.customerPoints.values()];
    expect(customerPoint.getProperty("custom-1")).toEqual("M-001");
  });
});

describe("labels across node kinds", () => {
  it("keeps labels unique when kinds collide", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [aJunction({ ref: "1", label: "SHARED" })],
        reservoirs: [aReservoir({ ref: "2", label: "SHARED" })],
        tanks: [aTank({ ref: "3", label: "SHARED" })],
      }),
      { projections: aCatalogue() },
    );

    const labels = [...hydraulicModel.assets.values()].map((a) => a.label);
    expect(labels).toEqual(["SHARED", "SHARED_1", "SHARED_2"]);
  });

  it("writes a valve's scheduled setting as epanet controls", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
          aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
        ],
        valves: [aValve({ ref: "10", label: "V1", kind: "fcv", setting: 70 })],
        controls: [
          {
            type: "timedSetting",
            link: { kind: "valve", ref: "10" },
            steps: [
              { time: 0, setting: 70 },
              { time: 43200, setting: 55 },
            ],
          },
        ],
        units: { flow: "l/s" },
      }),
      { projections: aCatalogue() },
    );

    const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;

    expect(hydraulicModel.rawControls.simple).toEqual([
      {
        template: "LINK {{0}} 70 AT TIME 0:00",
        assetReferences: [{ assetId: valve.id, isActionTarget: true }],
      },
      {
        template: "LINK {{0}} 55 AT TIME 12:00",
        assetReferences: [{ assetId: valve.id, isActionTarget: true }],
      },
    ]);
    expect(hydraulicModel.controls).toEqual([]);
  });

  it("converts a scheduled setting through the valve's own quantity", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [
          aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
          aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
        ],
        valves: [
          aValve({ ref: "10", label: "V1", kind: "fcv", setting: 3600 }),
        ],
        controls: [
          {
            type: "timedSetting",
            link: { kind: "valve", ref: "10" },
            steps: [{ time: 3600, setting: 3600 }],
          },
        ],
        units: { flow: "l/h" },
      }),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.rawControls.simple[0].template).toEqual(
      "LINK {{0}} 1 AT TIME 1:00",
    );
  });

  describe("rules", () => {
    it("builds a rule as an EPANET rule that refers to its assets", () => {
      const { hydraulicModel, issues } = buildModel(
        aRuleNetwork([
          {
            name: "FILL",
            priority: 2,
            premises: [
              {
                subject: "node",
                node: { kind: "tank", ref: "2" },
                quantity: "level",
                operator: "<=",
                value: 7.95,
              },
              { subject: "clockTime", operator: ">", value: 27000 },
              {
                subject: "linkStatus",
                link: { kind: "pump", ref: "10" },
                status: "closed",
              },
            ],
            actions: [{ link: { kind: "pump", ref: "10" }, status: "open" }],
          },
        ]),
        { projections: aCatalogue() },
      );

      const tank = getByLabel(hydraulicModel.assets, "T1")!;
      const pump = getByLabel(hydraulicModel.assets, "P1")!;
      expect(issues).toEqual([]);
      expect(hydraulicModel.rawControls.rules).toEqual([
        {
          ruleId: "FILL",
          template: [
            "RULE {{id}}",
            "IF NODE {{0}} LEVEL <= 7.95",
            "AND SYSTEM CLOCKTIME > 7:30",
            "AND LINK {{1}} STATUS IS CLOSED",
            "THEN LINK {{2}} STATUS IS OPEN",
            "PRIORITY 2",
          ].join("\n"),
          assetReferences: [
            { assetId: tank.id, isActionTarget: false },
            { assetId: pump.id, isActionTarget: false },
            { assetId: pump.id, isActionTarget: true },
          ],
        },
      ]);
    });

    it("builds a rule on link flow and on time since the start of the run", () => {
      const { hydraulicModel } = buildModel(
        aRuleNetwork([
          {
            name: "STOP",
            premises: [
              {
                subject: "linkFlow",
                link: { kind: "pump", ref: "10" },
                operator: "!=",
                value: 5,
              },
              { subject: "elapsedTime", operator: ">=", value: 3600 },
            ],
            actions: [{ link: { kind: "pump", ref: "10" }, status: "closed" }],
          },
        ]),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.rawControls.rules[0].template).toEqual(
        [
          "RULE {{id}}",
          "IF LINK {{0}} FLOW <> 5",
          "AND SYSTEM TIME >= 1:00",
          "THEN LINK {{1}} STATUS IS CLOSED",
        ].join("\n"),
      );
    });

    it("builds a rule with no premises as a rule that always applies", () => {
      const { hydraulicModel } = buildModel(
        aRuleNetwork([aRuleSettingThePump("ALWAYS")]),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.rawControls.rules[0].template).toEqual(
        "RULE {{id}}\nIF SYSTEM TIME >= 0\nTHEN LINK {{0}} SETTING IS 0.8",
      );
    });

    it("gives two rules with the same name different ids", () => {
      const rule = aRuleSettingThePump("ALWAYS ON");

      const { hydraulicModel } = buildModel(aRuleNetwork([rule, rule]), {
        projections: aCatalogue(),
      });

      expect(
        hydraulicModel.rawControls.rules.map(({ ruleId }) => ruleId),
      ).toEqual(["ALWAYS_ON", "ALWAYS_ON_2"]);
    });

    it("shortens a rule name longer than 31 characters", () => {
      const { hydraulicModel } = buildModel(
        aRuleNetwork([aRuleSettingThePump("R".repeat(40))]),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.rawControls.rules[0].ruleId).toEqual(
        "R".repeat(31),
      );
    });

    it("skips a rule and reports it when one of its assets is not in the model", () => {
      const { hydraulicModel, issues } = buildModel(
        aRuleNetwork([
          {
            name: "LOST",
            premises: [
              {
                subject: "node",
                node: { kind: "tank", ref: "missing" },
                quantity: "level",
                operator: "<",
                value: 1,
              },
            ],
            actions: [{ link: { kind: "pump", ref: "10" }, status: "closed" }],
          },
        ]),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.rawControls.rules).toEqual([]);
      expect(issues).toEqual([
        expect.objectContaining({
          code: "controlScriptUnsupported",
          ref: "10",
          label: "P1",
        }),
      ]);
    });

    const aRuleNetwork = (rules: RuleData[]) =>
      aNetwork({
        junctions: [aJunction({ ref: "1", label: "J1", coordinates: [0, 0] })],
        tanks: [aTank({ ref: "2", label: "T1", coordinates: [1, 0] })],
        pumps: [
          aPump({ ref: "10", label: "P1", startNodeRef: "1", endNodeRef: "2" }),
        ],
        rules,
        units: { level: "m" },
      });

    const aRuleSettingThePump = (name: string): RuleData => ({
      name,
      premises: [],
      actions: [{ link: { kind: "pump", ref: "10" }, setting: 0.8 }],
    });
  });

  describe("tank float", () => {
    const aFloatNetwork = (
      float: { continuousRegulation?: boolean; closeLevel?: number } = {},
      valve: Partial<ValveData> = {},
    ) =>
      aNetwork({
        junctions: [aJunction({ ref: "1", label: "J1", coordinates: [0, 0] })],
        tanks: [
          aTank({
            ref: "2",
            label: "T1",
            coordinates: [1, 0],
            minLevel: 0,
            maxLevel: 3,
          }),
        ],
        valves: [
          aValve({
            ref: "10",
            label: "V1",
            kind: "pcv",
            setting: 100,
            curveRef: "position",
            ...valve,
          }),
        ],
        curves: [
          {
            ref: "position",
            points: [
              { x: 0, y: 0 },
              { x: 50, y: 20 },
              { x: 100, y: 100 },
            ],
          },
        ],
        controls: [
          {
            type: "tankFloat",
            link: { kind: "valve", ref: "10" },
            tankRef: "2",
            minLevel: 0.5,
            ...float,
          },
        ],
      });

    it("opens the valve across the drop below the tank's top when the float modulates", () => {
      const { hydraulicModel, issues } = buildModel(
        aFloatNetwork({ continuousRegulation: true }),
        { projections: aCatalogue() },
      );

      const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;
      const tank = getByLabel(hydraulicModel.assets, "T1");
      expect(hydraulicModel.controls).toEqual([
        expect.objectContaining({
          type: "level-opening",
          linkId: valve.id,
          tankId: tank?.id,
          level: { open: 2.5, close: 3 },
          continuous: true,
        }),
      ]);
      expect(issues).toEqual([]);
    });

    it("closes the valve at the level the source states, when it states one", () => {
      const { hydraulicModel, issues } = buildModel(
        aFloatNetwork({ continuousRegulation: true, closeLevel: 2 }),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.controls).toEqual([
        expect.objectContaining({
          type: "level-opening",
          level: { open: 1.5, close: 2 },
        }),
      ]);
      expect(issues).toEqual([]);
    });

    it("reports a float on a valve the source left shut, which the control would reopen", () => {
      const { hydraulicModel, issues } = buildModel(
        aFloatNetwork({}, { initialStatus: "closed" }),
        { projections: aCatalogue() },
      );

      expect(hydraulicModel.controls).toEqual([]);
      expect(issues).toContainEqual({
        code: "tankFloatControlUnsupported",
        severity: "warning",
        ref: "10",
        label: "V1",
      });
    });
  });
});

const aJunction = (
  data: Partial<JunctionData> & { ref: string },
): JunctionData => ({
  coordinates: [10, 20],
  ...data,
});

const aTankLevelControl = (
  data: Partial<TankLevelControlData> = {},
): TankLevelControlData => ({
  type: "tankLevel",
  link: { kind: "pump", ref: "10" },
  tankRef: "2",
  on: { level: 7.12, setting: 0.8113 },
  off: { level: 7.92 },
  ...data,
});

const aVariableSpeedPumpControl = (
  data: Partial<VariableSpeedPumpControlData> = {},
): VariableSpeedPumpControlData => ({
  type: "variableSpeedPump",
  link: { kind: "pump", ref: "10" },
  quantity: "pressure",
  target: { kind: "junction", ref: "3" },
  value: 30,
  minSpeed: 0,
  maxSpeed: 2,
  laggedPumpRefs: [],
  schedule: [],
  ...data,
});

const aFlowModulatedSetpointControl = (
  data: Partial<FlowModulatedSetpointControlData> = {},
): FlowModulatedSetpointControlData => ({
  type: "flowModulatedSetpoint",
  link: { kind: "valve", ref: "10" },
  source: { kind: "valve", ref: "10" },
  points: [
    { flow: 0, pressure: 48.6 },
    { flow: 0.78, pressure: 31.6 },
  ],
  interpolation: "linear",
  ...data,
});

const anAttribute = (
  data: Partial<CustomAttributeData> = {},
): CustomAttributeData => ({
  ref: "7",
  name: "MATERIAL",
  type: "text",
  ...data,
});

const aZone = (data: Partial<ZoneData> = {}): ZoneData => ({
  ref: "3",
  polygons: [
    [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 0],
      ],
    ],
  ],
  ...data,
});

describe("build selection sets from network data", () => {
  const twoJunctionsAndAPipe = () =>
    aNetwork({
      junctions: [
        aJunction({ ref: "1", label: "J1" }),
        aJunction({ ref: "2", label: "J2" }),
      ],
      pipes: [aPipe({ ref: "10", label: "P1" })],
    });

  it("resolves node and link refs to the assets built from them", () => {
    const { hydraulicModel, selectionSets, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSets: [
          { ref: "5", label: "NORTH", nodeRefs: ["1"], linkRefs: ["10"] },
        ],
      },
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1")!;
    const pipe = getByLabel(hydraulicModel.assets, "P1")!;
    expect(selectionSets).toEqual([
      { label: "NORTH", assetIds: [junction.id, pipe.id] },
    ]);
    expect(issues).toEqual([]);
  });

  it("skips a ref that names nothing and keeps the rest", () => {
    const { hydraulicModel, selectionSets, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSets: [
          { ref: "5", label: "NORTH", nodeRefs: ["1", "99"], linkRefs: ["98"] },
        ],
      },
      { projections: aCatalogue() },
    );

    const junction = getByLabel(hydraulicModel.assets, "J1")!;
    expect(selectionSets).toEqual([
      { label: "NORTH", assetIds: [junction.id] },
    ]);
    expect(issues).toEqual([]);
  });

  it("drops a set with no resolvable member, and reports issue", () => {
    const { selectionSets, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSets: [
          { ref: "5", label: "NORTH", nodeRefs: ["99"], linkRefs: [] },
        ],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSets).toEqual([]);
    expect(issues).toEqual([
      {
        code: "selectionSetMembersUnreadable",
        severity: "warning",
        ref: "5",
        label: "NORTH",
      },
    ]);
  });

  it("names an unlabelled set after its ref", () => {
    const { selectionSets } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSets: [{ ref: "5", nodeRefs: ["1"], linkRefs: [] }],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSets.map((set) => set.label)).toEqual(["Selection set 5"]);
  });

  const groupIssues = (issues: { code: string }[]) =>
    issues.filter((issue) => issue.code === "selectionSetGroupUnreadable");

  it("keeps the group each set names", () => {
    const { selectionSetGroups, selectionSets, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSetGroups: [{ ref: "g", label: "AREAS" }],
        selectionSets: [
          {
            ref: "5",
            label: "NORTH",
            groupRef: "g",
            nodeRefs: ["1"],
            linkRefs: [],
          },
          { ref: "6", label: "SOUTH", nodeRefs: ["2"], linkRefs: [] },
        ],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSetGroups).toEqual([{ ref: "g", label: "AREAS" }]);
    expect(
      selectionSets.map(({ label, groupRef }) => ({ label, groupRef })),
    ).toEqual([
      { label: "NORTH", groupRef: "g" },
      { label: "SOUTH", groupRef: undefined },
    ]);
    expect(issues).toEqual([]);
  });

  it("keeps a group with no sets", () => {
    const { selectionSetGroups } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSetGroups: [{ ref: "g", label: "EMPTY" }],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSetGroups).toEqual([{ ref: "g", label: "EMPTY" }]);
  });

  it("orders nested groups so that every parent comes before its children", () => {
    const { selectionSetGroups, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSetGroups: [
          { ref: "leaf", label: "LEAF", parentRef: "mid" },
          { ref: "mid", label: "MID", parentRef: "top" },
          { ref: "top", label: "TOP" },
          { ref: "other", label: "OTHER" },
        ],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSetGroups).toEqual([
      { ref: "top", label: "TOP" },
      { ref: "mid", label: "MID", parentRef: "top" },
      { ref: "leaf", label: "LEAF", parentRef: "mid" },
      { ref: "other", label: "OTHER" },
    ]);
    expect(issues).toEqual([]);
  });

  it("puts a set naming an unknown group at the top level, and reports issue", () => {
    const { selectionSets, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSets: [
          {
            ref: "5",
            label: "NORTH",
            groupRef: "ghost",
            nodeRefs: ["1"],
            linkRefs: [],
          },
        ],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSets[0].groupRef).toBeUndefined();
    expect(groupIssues(issues)).toEqual([
      {
        code: "selectionSetGroupUnreadable",
        severity: "warning",
        ref: "ghost",
      },
    ]);
  });

  it("puts a group naming an unknown parent at the top level, and reports issue", () => {
    const { selectionSetGroups, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSetGroups: [{ ref: "g", label: "AREAS", parentRef: "ghost" }],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSetGroups).toEqual([{ ref: "g", label: "AREAS" }]);
    expect(groupIssues(issues)).toEqual([
      { code: "selectionSetGroupUnreadable", severity: "warning", ref: "g" },
    ]);
  });

  it("breaks a loop of parents at the first group in it, and reports issue", () => {
    const { selectionSetGroups, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSetGroups: [
          { ref: "a", label: "A", parentRef: "b" },
          { ref: "b", label: "B", parentRef: "a" },
          { ref: "self", label: "SELF", parentRef: "self" },
        ],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSetGroups).toEqual([
      { ref: "a", label: "A" },
      { ref: "b", label: "B", parentRef: "a" },
      { ref: "self", label: "SELF" },
    ]);
    expect(groupIssues(issues)).toEqual([
      { code: "selectionSetGroupUnreadable", severity: "warning", ref: "a" },
      { code: "selectionSetGroupUnreadable", severity: "warning", ref: "self" },
    ]);
  });

  it("keeps the first of two groups sharing a ref, and reports issue", () => {
    const { selectionSetGroups, issues } = buildModel(
      {
        ...twoJunctionsAndAPipe(),
        selectionSetGroups: [
          { ref: "g", label: "FIRST" },
          { ref: "g", label: "SECOND" },
        ],
      },
      { projections: aCatalogue() },
    );

    expect(selectionSetGroups).toEqual([{ ref: "g", label: "FIRST" }]);
    expect(groupIssues(issues)).toEqual([
      { code: "selectionSetGroupUnreadable", severity: "warning", ref: "g" },
    ]);
  });
});

const aNetwork = (data: Partial<NetworkData> = {}): NetworkData => ({
  junctions: [],
  reservoirs: [],
  tanks: [],
  pipes: [],
  pumps: [],
  valves: [],
  curves: [],
  patterns: [],
  controls: [],
  rules: [],
  customAttributes: [],
  zones: [],
  selectionSetGroups: [],
  selectionSets: [],
  customerPoints: [],
  units: {},
  crs: { type: "unknown" },
  ...data,
});

const getByLabel = (assets: AssetsMap, label: string): Asset | undefined =>
  [...assets.values()].find((asset) => asset.label === label);

const aNetworkWithCustomerPoint = (
  connection: CustomerPointData["connection"],
): NetworkData =>
  aNetwork({
    junctions: [
      aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
      aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
    ],
    tanks: [aTank({ ref: "3", label: "T1", coordinates: [2, 0] })],
    pipes: [
      aPipe({ ref: "10", label: "P1", startNodeRef: "1", endNodeRef: "2" }),
      aPipe({ ref: "11", label: "P2", startNodeRef: "2", endNodeRef: "3" }),
    ],
    valves: [aValve({ ref: "12", label: "V1", kind: "tcv" })],
    customerPoints: [
      { ref: "0", label: "CUSTOMER", coordinates: [0.5, 1], connection },
    ],
  });
