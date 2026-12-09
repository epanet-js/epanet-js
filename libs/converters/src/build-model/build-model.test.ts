import { WGS84, createProjectionMapper } from "@epanet-js/projections";
import { Junction, Pipe } from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";
import {
  aCatalogue,
  aPipe,
  aReservoir,
  aTank,
  aJunction,
  aNetwork,
  getByLabel,
  webMercator,
} from "./__helpers__/network-data";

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
});
