import { expect, describe, it } from "vitest";
import {
  ControlsLookup,
  buildControlsLookup,
  getPumpControl,
  getValveControl,
  isValveSettingSetByControl,
} from "./lookup";
import {
  LevelSettingControl,
  PumpTimedSettingControl,
  Controls,
  buildFlowModulatingValve,
  buildLevelOpening,
  buildValveTimedSetting,
  buildVariableSpeedPump,
} from "./types";

const aTimedControl = (
  id: string,
  linkId: number,
): PumpTimedSettingControl => ({
  id,
  type: "timed-setting",
  linkId,
  steps: [{ time: 3600, status: "off", setting: 1 }],
});

const aLevelControl = (
  id: string,
  linkId: number,
  tankId: number,
): LevelSettingControl => ({
  id,
  type: "level-setting",
  linkId,
  tankId,
  on: { level: 1, setting: 1 },
  off: { level: 5 },
});

const aVariableSpeedPumpControl = (
  id: string,
  references: {
    linkId: number;
    targetId: number;
    tankId?: number;
    laggedPumpIds?: number[];
  },
) =>
  buildVariableSpeedPump(
    {
      linkId: references.linkId,
      quantity: "pressure",
      targetId: references.targetId,
      target: 30,
      minSpeed: 0,
      maxSpeed: 1,
      laggedPumpIds: references.laggedPumpIds ?? [],
      schedule: [],
      ...(references.tankId !== undefined && {
        tankLevels: { tankId: references.tankId, offLevel: 5, onLevel: 1 },
      }),
    },
    id,
  );

const aValveControl = (linkId: number, sensorLinkId: number) =>
  buildFlowModulatingValve({
    linkId,
    points: [],
    interpolate: true,
    sensorLinkId,
    controlNodeId: 99,
  });

describe("ControlsLookup", () => {
  it("finds a level-setting control by both its link and its tank", () => {
    const IDS = { P1: 1, T1: 2 } as const;
    const lookup = new ControlsLookup();
    const control = aLevelControl("ctrl-1", IDS.P1, IDS.T1);

    lookup.addControl(control);

    expect(lookup.getControls(IDS.P1)).toEqual(new Set([control]));
    expect(lookup.getControls(IDS.T1)).toEqual(new Set([control]));
  });

  it("finds a timed-setting control by its link only", () => {
    const IDS = { P1: 1 } as const;
    const lookup = new ControlsLookup();
    const control = aTimedControl("ctrl-1", IDS.P1);

    lookup.addControl(control);

    expect(lookup.getControls(IDS.P1)).toEqual(new Set([control]));
  });

  it("returns every control that depends on the same tank", () => {
    const IDS = { P1: 1, P2: 2, T1: 3 } as const;
    const lookup = new ControlsLookup();
    const control1 = aLevelControl("ctrl-1", IDS.P1, IDS.T1);
    const control2 = aLevelControl("ctrl-2", IDS.P2, IDS.T1);

    lookup.addControl(control1);
    lookup.addControl(control2);

    expect(lookup.getControls(IDS.T1)).toEqual(new Set([control1, control2]));
    expect(lookup.getControls(IDS.P1)).toEqual(new Set([control1]));
    expect(lookup.getControls(IDS.P2)).toEqual(new Set([control2]));
  });

  it("removes a control from both its link and its tank index", () => {
    const IDS = { P1: 1, T1: 2 } as const;
    const lookup = new ControlsLookup();
    const control = aLevelControl("ctrl-1", IDS.P1, IDS.T1);

    lookup.addControl(control);
    lookup.removeControl(control);

    expect(lookup.hasControls(IDS.P1)).toBe(false);
    expect(lookup.hasControls(IDS.T1)).toBe(false);
    expect(lookup.getControls(IDS.P1)).toEqual(new Set());
  });

  it("keeps other controls when removing one that shares a tank", () => {
    const IDS = { P1: 1, P2: 2, T1: 3 } as const;
    const lookup = new ControlsLookup();
    const control1 = aLevelControl("ctrl-1", IDS.P1, IDS.T1);
    const control2 = aLevelControl("ctrl-2", IDS.P2, IDS.T1);

    lookup.addControl(control1);
    lookup.addControl(control2);
    lookup.removeControl(control1);

    expect(lookup.getControls(IDS.T1)).toEqual(new Set([control2]));
    expect(lookup.hasControls(IDS.P1)).toBe(false);
  });

  it("does not crash when removing a missing control", () => {
    const IDS = { P1: 1, T1: 2 } as const;
    const lookup = new ControlsLookup();

    expect(() =>
      lookup.removeControl(aLevelControl("ctrl-1", IDS.P1, IDS.T1)),
    ).not.toThrow();
  });

  it("builds a lookup from a controls array", () => {
    const IDS = { P1: 1, P2: 2, T1: 3 } as const;
    const control1 = aTimedControl("ctrl-1", IDS.P1);
    const control2 = aLevelControl("ctrl-2", IDS.P2, IDS.T1);
    const controls: Controls = [control1, control2];

    const lookup = buildControlsLookup(controls);

    expect(lookup.getControls(IDS.P1)).toEqual(new Set([control1]));
    expect(lookup.getControls(IDS.P2)).toEqual(new Set([control2]));
    expect(lookup.getControls(IDS.T1)).toEqual(new Set([control2]));
  });

  it("copies into an independent lookup", () => {
    const IDS = { P1: 1, T1: 2 } as const;
    const lookup = new ControlsLookup();
    const control = aLevelControl("ctrl-1", IDS.P1, IDS.T1);
    lookup.addControl(control);

    const copy = lookup.copy();
    lookup.removeControl(control);

    expect(copy.getControls(IDS.P1)).toEqual(new Set([control]));
    expect(copy.getControls(IDS.T1)).toEqual(new Set([control]));
    expect(lookup.hasControls(IDS.P1)).toBe(false);
  });

  it("can clear all controls", () => {
    const IDS = { P1: 1, T1: 2 } as const;
    const lookup = new ControlsLookup();
    lookup.addControl(aLevelControl("ctrl-1", IDS.P1, IDS.T1));

    lookup.clear();

    expect(lookup.hasControls(IDS.P1)).toBe(false);
    expect(lookup.hasControls(IDS.T1)).toBe(false);
  });

  it("finds a variable speed pump control by every asset it references", () => {
    const IDS = { PU1: 1, J1: 2, T1: 3, PU2: 4, PU3: 5 } as const;
    const lookup = new ControlsLookup();
    const control = aVariableSpeedPumpControl("ctrl-1", {
      linkId: IDS.PU1,
      targetId: IDS.J1,
      tankId: IDS.T1,
      laggedPumpIds: [IDS.PU2, IDS.PU3],
    });

    lookup.addControl(control);

    for (const id of Object.values(IDS)) {
      expect(lookup.getControls(id)).toEqual(new Set([control]));
    }
  });

  it("removes a variable speed pump control from every asset it references", () => {
    const IDS = { PU1: 1, J1: 2, T1: 3, PU2: 4 } as const;
    const lookup = new ControlsLookup();
    const control = aVariableSpeedPumpControl("ctrl-1", {
      linkId: IDS.PU1,
      targetId: IDS.J1,
      tankId: IDS.T1,
      laggedPumpIds: [IDS.PU2],
    });

    lookup.addControl(control);
    lookup.removeControl(control);

    for (const id of Object.values(IDS)) {
      expect(lookup.hasControls(id)).toBe(false);
    }
  });

  it("indexes a flow target on its own pump once", () => {
    const IDS = { PU1: 1 } as const;
    const lookup = new ControlsLookup();
    const control = aVariableSpeedPumpControl("ctrl-1", {
      linkId: IDS.PU1,
      targetId: IDS.PU1,
    });

    lookup.addControl(control);
    expect(lookup.getControls(IDS.PU1)).toEqual(new Set([control]));

    lookup.removeControl(control);
    expect(lookup.hasControls(IDS.PU1)).toBe(false);
  });

  it("finds a level-opening control by both its valve and its tank", () => {
    const IDS = { V1: 1, T1: 2 } as const;
    const lookup = new ControlsLookup();
    const control = buildLevelOpening({
      linkId: IDS.V1,
      tankId: IDS.T1,
      level: { open: 1, close: 4 },
      continuous: false,
    });

    lookup.addControl(control);

    expect(lookup.getControls(IDS.V1)).toEqual(new Set([control]));
    expect(lookup.getControls(IDS.T1)).toEqual(new Set([control]));
    expect(getValveControl(lookup, IDS.V1)).toBe(control);
    expect(getValveControl(lookup, IDS.T1)).toBeNull();
  });

  it("says a valve setting is set by its control unless the level control is not continuous", () => {
    const IDS = { V1: 1, V2: 2, V3: 3, T1: 4 } as const;
    const lookup = new ControlsLookup();
    const levelOpening = (linkId: number, continuous: boolean) =>
      buildLevelOpening({
        linkId,
        tankId: IDS.T1,
        level: { open: 1, close: 4 },
        continuous,
      });
    lookup.addControl(levelOpening(IDS.V1, true));
    lookup.addControl(levelOpening(IDS.V2, false));

    expect(isValveSettingSetByControl(lookup, IDS.V1)).toBe(true);
    expect(isValveSettingSetByControl(lookup, IDS.V2)).toBe(false);
    expect(isValveSettingSetByControl(lookup, IDS.V3)).toBe(false);
    expect(isValveSettingSetByControl(lookup, IDS.T1)).toBe(false);
  });

  it("says a valve setting is not set by a timed-setting control", () => {
    const IDS = { V1: 1 } as const;
    const lookup = new ControlsLookup();
    lookup.addControl(
      buildValveTimedSetting(IDS.V1, [{ time: 3600, setting: 30 }]),
    );

    expect(isValveSettingSetByControl(lookup, IDS.V1)).toBe(false);
  });

  it("finds a flow-modulating valve control by its valve, its sensor and its control node", () => {
    const IDS = { V1: 1, P2: 2, J3: 3 } as const;
    const lookup = new ControlsLookup();
    const control = buildFlowModulatingValve({
      linkId: IDS.V1,
      points: [],
      interpolate: true,
      sensorLinkId: IDS.P2,
      controlNodeId: IDS.J3,
    });

    lookup.addControl(control);
    for (const id of Object.values(IDS)) {
      expect(lookup.getControls(id)).toEqual(new Set([control]));
    }

    lookup.removeControl(control);
    for (const id of Object.values(IDS)) {
      expect(lookup.hasControls(id)).toBe(false);
    }
  });
});

describe("getPumpControl", () => {
  const IDS = { P1: 1, P2: 2, T1: 3, V1: 4 } as const;

  it("returns the control set on the pump", () => {
    const control = aLevelControl("c1", IDS.P1, IDS.T1);
    const lookup = buildControlsLookup([control]);

    expect(getPumpControl(lookup, IDS.P1)).toBe(control);
  });

  it("ignores controls that only reference the pump", () => {
    const lead = aVariableSpeedPumpControl("c1", {
      linkId: IDS.P1,
      targetId: IDS.P1,
      laggedPumpIds: [IDS.P2],
    });
    const lookup = buildControlsLookup([lead]);

    expect(getPumpControl(lookup, IDS.P2)).toBeNull();
  });
});

describe("getValveControl", () => {
  const IDS = { V1: 1, V2: 2, P1: 3 } as const;

  it("returns the control set on the valve", () => {
    const control = aValveControl(IDS.V1, IDS.V1);
    const lookup = buildControlsLookup([control]);

    expect(getValveControl(lookup, IDS.V1)).toBe(control);
  });

  it("ignores controls that only reference the valve", () => {
    const lookup = buildControlsLookup([aValveControl(IDS.V1, IDS.V2)]);

    expect(getValveControl(lookup, IDS.V2)).toBeNull();
  });
});
