import { buildJunction, buildTank } from "../test-helpers";
import {
  buildDefaultVspFlowControl,
  buildDefaultLevelSetting,
  buildDefaultVspPressureControl,
  buildDefaultFlowModulatingValve,
  buildDefaultLevelOpening,
  getLinkLevelOpening,
  buildVariableSpeedPump,
  buildPumpTimedSetting,
  buildValveTimedSetting,
  createEmptyControls,
  getLinkLevelSetting,
  getLinkPumpTimedSetting,
  getLinkValveTimedSetting,
  isPumpControl,
  isValveControl,
  setAssetControl,
} from "./types";

describe("controls helpers", () => {
  const IDS = { P1: 7, P2: 8 } as const;

  describe("getLinkPumpTimedSetting", () => {
    it("returns null when no control exists for the link", () => {
      expect(getLinkPumpTimedSetting(createEmptyControls(), IDS.P1)).toBeNull();
    });

    it("returns the timed-setting control for the link", () => {
      const controls = setAssetControl(
        createEmptyControls(),
        IDS.P1,
        buildPumpTimedSetting(
          IDS.P1,
          [{ time: 3600, status: "off", setting: 1 }],
          "ctrl-1",
        ),
      );
      expect(getLinkPumpTimedSetting(controls, IDS.P1)).toEqual({
        id: "ctrl-1",
        type: "timed-setting",
        linkId: IDS.P1,
        steps: [{ time: 3600, status: "off", setting: 1 }],
      });
    });
  });

  describe("buildPumpTimedSetting", () => {
    it("builds a timed-setting control with the given id", () => {
      expect(buildPumpTimedSetting(IDS.P1, [], "ctrl-1")).toEqual({
        id: "ctrl-1",
        type: "timed-setting",
        linkId: IDS.P1,
        steps: [],
      });
    });

    it("generates an id when none is provided", () => {
      expect(typeof buildPumpTimedSetting(IDS.P1, []).id).toBe("string");
    });
  });

  describe("buildDefaultLevelSetting", () => {
    it("builds a level control from tank min/max and the initial speed", () => {
      expect(buildDefaultLevelSetting(IDS.P1, 12, 2, 9, 1.5, "ctrl-1")).toEqual(
        {
          id: "ctrl-1",
          type: "level-setting",
          linkId: IDS.P1,
          tankId: 12,
          on: { level: 2, setting: 1.5 },
          off: { level: 9 },
        },
      );
    });

    it("generates an id when none is provided", () => {
      expect(typeof buildDefaultLevelSetting(IDS.P1, 12, 2, 9, 1.5).id).toBe(
        "string",
      );
    });
  });

  describe("getLinkLevelSetting", () => {
    it("returns null when no level control exists for the link", () => {
      expect(getLinkLevelSetting(createEmptyControls(), IDS.P1)).toBeNull();
    });

    it("returns the level-setting control for the link", () => {
      const control = buildDefaultLevelSetting(IDS.P1, 12, 2, 9, 1.5);
      const controls = setAssetControl(createEmptyControls(), IDS.P1, control);
      expect(getLinkLevelSetting(controls, IDS.P1)).toEqual(control);
    });

    it("does not return a timed-setting control", () => {
      const controls = setAssetControl(
        createEmptyControls(),
        IDS.P1,
        buildPumpTimedSetting(IDS.P1, []),
      );
      expect(getLinkLevelSetting(controls, IDS.P1)).toBeNull();
    });
  });

  describe("setAssetControl", () => {
    it("replaces a timed control with a level control on the same link", () => {
      const timed = setAssetControl(
        createEmptyControls(),
        IDS.P1,
        buildPumpTimedSetting(IDS.P1, [
          { time: 3600, status: "off", setting: 1 },
        ]),
      );
      const level = buildDefaultLevelSetting(IDS.P1, 12, 2, 9, 1.5);
      const updated = setAssetControl(timed, IDS.P1, level);
      expect(updated).toHaveLength(1);
      expect(getLinkPumpTimedSetting(updated, IDS.P1)).toBeNull();
      expect(getLinkLevelSetting(updated, IDS.P1)).toEqual(level);
    });

    it("leaves controls for other links intact", () => {
      const initial = setAssetControl(
        createEmptyControls(),
        IDS.P2,
        buildPumpTimedSetting(IDS.P2, [
          { time: 3600, status: "on", setting: 1 },
        ]),
      );

      const updated = setAssetControl(
        initial,
        IDS.P1,
        buildPumpTimedSetting(IDS.P1, [
          { time: 7200, status: "on", setting: 2 },
        ]),
      );

      expect(updated).toHaveLength(2);
      expect(getLinkPumpTimedSetting(updated, IDS.P2)?.steps).toEqual([
        { time: 3600, status: "on", setting: 1 },
      ]);
    });

    it("removes the control when null is passed", () => {
      const initial = setAssetControl(
        createEmptyControls(),
        IDS.P1,
        buildPumpTimedSetting(IDS.P1, [
          { time: 3600, status: "off", setting: 1 },
        ]),
      );
      expect(setAssetControl(initial, IDS.P1, null)).toHaveLength(0);
    });

    it("does not mutate the input controls", () => {
      const initial = createEmptyControls();
      setAssetControl(initial, IDS.P1, buildPumpTimedSetting(IDS.P1, []));
      expect(initial).toHaveLength(0);
    });
  });

  describe("default variable speed pump controls", () => {
    const VSP_IDS = { PU1: 1, PU2: 2, J1: 3, T1: 4 } as const;
    const T1_LEVELS = { tankId: VSP_IDS.T1, offLevel: 5, onLevel: 1 };
    const previous = buildVariableSpeedPump({
      linkId: VSP_IDS.PU1,
      quantity: "level",
      targetId: VSP_IDS.T1,
      target: 3,
      minSpeed: 0.5,
      maxSpeed: 1.2,
      laggedPumpIds: [VSP_IDS.PU2],
      schedule: [{ time: 0, target: 3 }],
      tankLevels: T1_LEVELS,
    });

    it("targets the pressure at a junction outlet", () => {
      const outlet = buildJunction({ id: VSP_IDS.J1 });

      expect(
        buildDefaultVspPressureControl(
          VSP_IDS.PU1,
          outlet,
          undefined,
          "ctrl-1",
        ),
      ).toStrictEqual({
        id: "ctrl-1",
        type: "variable-speed-pump",
        linkId: VSP_IDS.PU1,
        quantity: "pressure",
        targetId: VSP_IDS.J1,
        target: 0,
        minSpeed: 0,
        maxSpeed: 1,
        laggedPumpIds: [],
        schedule: [],
      });
    });

    it("targets the level when the outlet is a tank", () => {
      const outlet = buildTank({ id: VSP_IDS.T1 });

      expect(buildDefaultVspPressureControl(VSP_IDS.PU1, outlet)).toMatchObject(
        {
          quantity: "level",
          targetId: VSP_IDS.T1,
        },
      );
    });

    it("keeps the tank levels only when the outlet is that tank", () => {
      const tank = buildTank({ id: VSP_IDS.T1 });
      const junction = buildJunction({ id: VSP_IDS.J1 });

      expect(
        buildDefaultVspPressureControl(VSP_IDS.PU1, tank, previous).tankLevels,
      ).toEqual(T1_LEVELS);
      expect(
        buildDefaultVspPressureControl(VSP_IDS.PU1, junction, previous),
      ).not.toHaveProperty("tankLevels");
    });

    it("keeps the speed range and lagged pumps and clears the schedule", () => {
      const outlet = buildJunction({ id: VSP_IDS.J1 });

      expect(
        buildDefaultVspPressureControl(VSP_IDS.PU1, outlet, previous),
      ).toMatchObject({
        target: 0,
        minSpeed: 0.5,
        maxSpeed: 1.2,
        laggedPumpIds: [VSP_IDS.PU2],
        schedule: [],
      });
    });

    it("targets the flow through the pump itself", () => {
      expect(
        buildDefaultVspFlowControl(VSP_IDS.PU1, undefined, "ctrl-1"),
      ).toStrictEqual({
        id: "ctrl-1",
        type: "variable-speed-pump",
        linkId: VSP_IDS.PU1,
        quantity: "flow",
        targetId: VSP_IDS.PU1,
        target: 0,
        minSpeed: 0,
        maxSpeed: 1,
        laggedPumpIds: [],
        schedule: [],
      });
    });

    it("keeps the tank levels on a flow target", () => {
      expect(buildDefaultVspFlowControl(VSP_IDS.PU1, previous)).toMatchObject({
        target: 0,
        minSpeed: 0.5,
        maxSpeed: 1.2,
        laggedPumpIds: [VSP_IDS.PU2],
        schedule: [],
        tankLevels: T1_LEVELS,
      });
    });
  });

  describe("isPumpControl and isValveControl", () => {
    const tank = buildTank({ id: 20 });
    const pumpControls = [
      buildPumpTimedSetting(IDS.P1, []),
      buildDefaultLevelSetting(IDS.P1, tank.id, 0, 5, 1),
      buildDefaultVspFlowControl(IDS.P1),
    ];
    const valveControl = buildDefaultFlowModulatingValve(IDS.P2, 30, 40);

    it.each(pumpControls)("takes $type as a pump control", (control) => {
      expect(isPumpControl(control)).toBe(true);
      expect(isValveControl(control)).toBe(false);
    });

    it("takes flow-modulating-valve as a valve control", () => {
      expect(isValveControl(valveControl)).toBe(true);
      expect(isPumpControl(valveControl)).toBe(false);
    });

    it("takes valve-timed-setting as a valve control", () => {
      const control = buildValveTimedSetting(IDS.P2, []);

      expect(isValveControl(control)).toBe(true);
      expect(isPumpControl(control)).toBe(false);
    });

    it("takes level-opening as a valve control", () => {
      const control = buildDefaultLevelOpening(IDS.P2, tank.id, 0, 5);

      expect(isValveControl(control)).toBe(true);
      expect(isPumpControl(control)).toBe(false);
    });
  });

  describe("valve timed-setting controls", () => {
    it("returns the valve timed-setting control of a link", () => {
      const control = buildValveTimedSetting(IDS.P1, [
        { time: 3600, setting: 30 },
        { time: 7200, status: "closed", setting: 30 },
      ]);
      const controls = setAssetControl(createEmptyControls(), IDS.P1, control);

      expect(getLinkValveTimedSetting(controls, IDS.P1)).toBe(control);
    });

    it("does not return a pump timed-setting control", () => {
      const controls = setAssetControl(
        createEmptyControls(),
        IDS.P1,
        buildPumpTimedSetting(IDS.P1, []),
      );

      expect(getLinkValveTimedSetting(controls, IDS.P1)).toBeNull();
    });
  });

  describe("level-opening controls", () => {
    it("builds a non-continuous control spanning the tank's levels", () => {
      expect(buildDefaultLevelOpening(IDS.P1, 12, 2, 9, "ctrl-1")).toEqual({
        id: "ctrl-1",
        type: "level-opening",
        linkId: IDS.P1,
        tankId: 12,
        level: { open: 2, close: 9 },
        continuous: false,
      });
    });

    it("returns the level-opening control of a link", () => {
      const control = buildDefaultLevelOpening(IDS.P1, 12, 2, 9);
      const controls = setAssetControl(createEmptyControls(), IDS.P1, control);

      expect(getLinkLevelOpening(controls, IDS.P1)).toBe(control);
      expect(getLinkLevelOpening(controls, IDS.P2)).toBeNull();
    });
  });
});
