import { Junction, Pipe } from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";
import {
  aCatalogue,
  aPipe,
  aJunction,
  aNetwork,
  getByLabel,
} from "./__helpers__/network-data";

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

  it("gives a pipe wider than 5000 mm the diameter of the widest pipe it connects to, and reports it", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetwork({
        junctions: [
          ...twoJunctions,
          aJunction({ ref: "3", label: "J3", coordinates: [2, 0] }),
          aJunction({ ref: "4", label: "J4", coordinates: [3, 0] }),
        ],
        pipes: [
          aPipe({ ref: "10", label: "P1", diameter: 9999 }),
          aPipe({
            ref: "11",
            startNodeRef: "2",
            endNodeRef: "3",
            diameter: 80,
          }),
          aPipe({
            ref: "12",
            startNodeRef: "1",
            endNodeRef: "4",
            diameter: 150,
          }),
        ],
        units: { flow: "l/s", diameter: "mm" },
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.diameter).toEqual(150);
    expect(issues).toEqual([
      {
        code: "pipeDiameterImplausible",
        severity: "warning",
        ref: "10",
        label: "P1",
      },
    ]);
  });

  it("gives a pipe wider than 5000 mm the diameter of the widest pipe in the network when no pipe shares its ends", () => {
    const { hydraulicModel } = buildModel(
      aNetwork({
        junctions: [
          ...twoJunctions,
          aJunction({ ref: "3", label: "J3", coordinates: [2, 0] }),
          aJunction({ ref: "4", label: "J4", coordinates: [3, 0] }),
        ],
        pipes: [
          aPipe({ ref: "10", label: "P1", diameter: 9999 }),
          aPipe({
            ref: "11",
            startNodeRef: "3",
            endNodeRef: "4",
            diameter: 300,
          }),
        ],
        units: { flow: "l/s", diameter: "mm" },
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.diameter).toEqual(300);
  });

  it("keeps a wide pipe of up to 5000 mm as stated", () => {
    const { hydraulicModel, issues } = buildModel(
      aNetwork({
        junctions: [
          ...twoJunctions,
          aJunction({ ref: "3", label: "J3", coordinates: [2, 0] }),
        ],
        pipes: [
          aPipe({ ref: "10", label: "P1", diameter: 3000 }),
          aPipe({
            ref: "11",
            startNodeRef: "2",
            endNodeRef: "3",
            diameter: 80,
          }),
        ],
        units: { flow: "l/s", diameter: "mm" },
      }),
      { projections: aCatalogue() },
    );

    const pipe = getByLabel(hydraulicModel.assets, "P1") as Pipe;
    expect(pipe.diameter).toEqual(3000);
    expect(issues).toEqual([]);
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
