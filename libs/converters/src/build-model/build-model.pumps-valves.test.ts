import type { NetworkData, ValveData } from "../network-data";
import { Junction, Pipe, Pump, Valve } from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";
import {
  aCatalogue,
  aPipe,
  aPump,
  aValve,
  aJunction,
  aNetwork,
  getByLabel,
} from "./__helpers__/network-data";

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

  it("builds the schedule of a remote prv as a timed-setting control without an issue", () => {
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
    expect(hydraulicModel.rawControls.simple).toEqual([]);
    expect(hydraulicModel.controls).toEqual([
      expect.objectContaining({
        type: "valve-timed-setting",
        linkId: valve.id,
        steps: [{ time: 43200, setting: 25 }],
      }),
    ]);
    expect(issues).toEqual([]);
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
