import {
  Asset,
  AssetsMap,
  Junction,
  Reservoir,
  Tank,
} from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";
import {
  aCatalogue,
  aPipe,
  aPump,
  aReservoir,
  aTank,
  aJunction,
  aNetwork,
  getByLabel,
} from "./__helpers__/network-data";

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
