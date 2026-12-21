import type {
  FlowModulatedSetpointControlData,
  TankLevelControlData,
  TimedSettingStepData,
  NetworkData,
  ValveData,
  VariableSpeedPumpControlData,
} from "../network-data";
import type {
  FlowModulatingValveControl,
  LevelSettingControl,
  VariableSpeedPumpControl,
} from "@epanet-js/hydraulic-model";
import {
  type HydraulicModel,
  Junction,
  Pipe,
  Pump,
  Tank,
  Valve,
  getLinkValveTimedSetting,
} from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";
import {
  aCatalogue,
  aPipe,
  aPump,
  aValve,
  aTank,
  aJunction,
  aNetwork,
  getByLabel,
} from "./__helpers__/network-data";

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

  describe("valve schedule", () => {
    const twoJunctions = [
      aJunction({ ref: "1", label: "J1", coordinates: [0, 0] }),
      aJunction({ ref: "2", label: "J2", coordinates: [1, 0] }),
    ];

    const aScheduledValve = (
      valve: Partial<ValveData> & Pick<ValveData, "kind">,
      steps: TimedSettingStepData[],
      network: Partial<NetworkData> = {},
    ) =>
      buildModel(
        aNetwork({
          junctions: twoJunctions,
          valves: [aValve({ ref: "10", label: "V1", ...valve })],
          controls: [
            { type: "timedSetting", link: { kind: "valve", ref: "10" }, steps },
          ],
          ...network,
        }),
        { projections: aCatalogue() },
      );

    it("builds a timed-setting control and leaves out the step that restates the valve's own setting", () => {
      const { hydraulicModel } = aScheduledValve(
        { kind: "fcv", setting: 70 },
        [
          { time: 0, setting: 70 },
          { time: 43200, setting: 55 },
        ],
        { units: { flow: "l/s" } },
      );

      const valve = getByLabel(hydraulicModel.assets, "V1") as Valve;

      expect(hydraulicModel.controls).toEqual([
        {
          id: expect.any(String) as string,
          type: "valve-timed-setting",
          linkId: valve.id,
          steps: [{ time: 43200, setting: 55 }],
        },
      ]);
      expect(hydraulicModel.rawControls.simple).toEqual([]);
    });

    it("converts a scheduled setting through the valve's own quantity", () => {
      const { hydraulicModel } = aScheduledValve(
        { kind: "fcv", setting: 3600 },
        [{ time: 3600, setting: 3600 }],
        { units: { flow: "l/h" } },
      );

      expect(stepsOf(hydraulicModel)).toEqual([{ time: 3600, setting: 1 }]);
    });

    it("gives a status step the setting in force before it", () => {
      const { hydraulicModel } = aScheduledValve({ kind: "tcv", setting: 5 }, [
        { time: 3600, status: "closed" },
        { time: 7200, setting: 8 },
        { time: 10800, status: "open" },
      ]);

      expect(stepsOf(hydraulicModel)).toEqual([
        { time: 3600, status: "closed", setting: 5 },
        { time: 7200, setting: 8 },
        { time: 10800, status: "open", setting: 8 },
      ]);
    });

    it("builds no control when the schedule only restates the valve's own setting", () => {
      const { hydraulicModel } = aScheduledValve({ kind: "tcv", setting: 5 }, [
        { time: 0, setting: 5 },
      ]);

      expect(hydraulicModel.controls).toEqual([]);
      expect(hydraulicModel.rawControls.simple).toEqual([]);
    });

    it("writes the schedule as epanet controls when the valve also has a flow modulated setpoint", () => {
      const { hydraulicModel } = aScheduledValve(
        { kind: "prv", setting: 30 },
        [{ time: 3600, setting: 25 }],
        {
          controls: [
            {
              type: "timedSetting",
              link: { kind: "valve", ref: "10" },
              steps: [{ time: 3600, setting: 25 }],
            },
            {
              type: "flowModulatedSetpoint",
              link: { kind: "valve", ref: "10" },
              source: { kind: "valve", ref: "10" },
              points: [
                { flow: 0, pressure: 30 },
                { flow: 10, pressure: 40 },
              ],
              interpolation: "linear",
            },
          ],
        },
      );

      expect(hydraulicModel.controls.map(({ type }) => type)).toEqual([
        "flow-modulating-valve",
      ]);
      expect(
        hydraulicModel.rawControls.simple.map(({ template }) => template),
      ).toEqual(["LINK {{0}} 25 AT TIME 1:00"]);
    });

    const stepsOf = (hydraulicModel: HydraulicModel) =>
      getLinkValveTimedSetting(
        hydraulicModel.controls,
        (getByLabel(hydraulicModel.assets, "V1") as Valve).id,
      )?.steps;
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
