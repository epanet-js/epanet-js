import { nanoid } from "nanoid";

import { AssetId, NodeAsset } from "../asset-types";
import { PumpStatus } from "../asset-types/pump";
import { ValveStatus } from "../asset-types/valve";

export type ControlId = string;

export const createControlId = (): ControlId => nanoid();

export type PumpTimedSettingStep = {
  time: number;
  status: PumpStatus;
  setting: number;
};

export type PumpTimedSettingControl = {
  id: ControlId;
  type: "timed-setting";
  linkId: AssetId;
  steps: PumpTimedSettingStep[];
};

export type ValveTimedSettingStep = {
  time: number;
  status?: ValveStatus;
  setting: number;
};

export type ValveTimedSettingControl = {
  id: ControlId;
  type: "valve-timed-setting";
  linkId: AssetId;
  steps: ValveTimedSettingStep[];
};

export type LevelSettingControl = {
  id: ControlId;
  type: "level-setting";
  linkId: AssetId;
  tankId: AssetId;
  on: { level: number; setting: number };
  off: { level: number };
};

export type VariableSpeedPumpSchedulePoint = {
  time: number;
  target: number;
};

export type VariableSpeedPumpTankLevels = {
  tankId: AssetId;
  offLevel: number;
  onLevel: number;
};

export type VariableSpeedPumpControl = {
  id: ControlId;
  type: "variable-speed-pump";
  linkId: AssetId;
  quantity: "pressure" | "level" | "flow";
  targetId: AssetId;
  target: number;
  minSpeed: number;
  maxSpeed: number;
  laggedPumpIds: AssetId[];
  schedule: VariableSpeedPumpSchedulePoint[];
  tankLevels?: VariableSpeedPumpTankLevels;
};

export type FlowModulatingValvePoint = {
  flow: number;
  pressure: number;
};

export type FlowModulatingValveControl = {
  id: ControlId;
  type: "flow-modulating-valve";
  linkId: AssetId;
  points: FlowModulatingValvePoint[];
  interpolate: boolean;
  sensorLinkId: AssetId;
  controlNodeId: AssetId;
};

export type LevelOpeningControl = {
  id: ControlId;
  type: "level-opening";
  linkId: AssetId;
  tankId: AssetId;
  level: { open: number; close: number };
  continuous: boolean;
};

export type PumpControl =
  | PumpTimedSettingControl
  | LevelSettingControl
  | VariableSpeedPumpControl;

export type ValveControl =
  | ValveTimedSettingControl
  | FlowModulatingValveControl
  | LevelOpeningControl;

export type Control = PumpControl | ValveControl;

export const isPumpControl = (control: Control): control is PumpControl => {
  switch (control.type) {
    case "timed-setting":
    case "level-setting":
    case "variable-speed-pump":
      return true;
    case "valve-timed-setting":
    case "flow-modulating-valve":
    case "level-opening":
      return false;
  }
};

export const isValveControl = (control: Control): control is ValveControl =>
  !isPumpControl(control);

export type Controls = Control[];

export const createEmptyControls = (): Controls => [];

export const getLinkPumpTimedSetting = (
  controls: Controls,
  linkId: AssetId,
): PumpTimedSettingControl | null =>
  controls.find(
    (control): control is PumpTimedSettingControl =>
      control.type === "timed-setting" && control.linkId === linkId,
  ) ?? null;

export const getLinkValveTimedSetting = (
  controls: Controls,
  linkId: AssetId,
): ValveTimedSettingControl | null =>
  controls.find(
    (control): control is ValveTimedSettingControl =>
      control.type === "valve-timed-setting" && control.linkId === linkId,
  ) ?? null;

export const getLinkLevelSetting = (
  controls: Controls,
  linkId: AssetId,
): LevelSettingControl | null =>
  controls.find(
    (control): control is LevelSettingControl =>
      control.type === "level-setting" && control.linkId === linkId,
  ) ?? null;

export const getLinkVariableSpeedPump = (
  controls: Controls,
  linkId: AssetId,
): VariableSpeedPumpControl | null =>
  controls.find(
    (control): control is VariableSpeedPumpControl =>
      control.type === "variable-speed-pump" && control.linkId === linkId,
  ) ?? null;

export const getLinkFlowModulatingValve = (
  controls: Controls,
  linkId: AssetId,
): FlowModulatingValveControl | null =>
  controls.find(
    (control): control is FlowModulatingValveControl =>
      control.type === "flow-modulating-valve" && control.linkId === linkId,
  ) ?? null;

export const getLinkLevelOpening = (
  controls: Controls,
  linkId: AssetId,
): LevelOpeningControl | null =>
  controls.find(
    (control): control is LevelOpeningControl =>
      control.type === "level-opening" && control.linkId === linkId,
  ) ?? null;

export const buildPumpTimedSetting = (
  linkId: AssetId,
  steps: PumpTimedSettingStep[],
  id: ControlId = createControlId(),
): PumpTimedSettingControl => ({
  id,
  type: "timed-setting",
  linkId,
  steps,
});

export const buildValveTimedSetting = (
  linkId: AssetId,
  steps: ValveTimedSettingStep[],
  id: ControlId = createControlId(),
): ValveTimedSettingControl => ({
  id,
  type: "valve-timed-setting",
  linkId,
  steps,
});

export const buildDefaultLevelSetting = (
  linkId: AssetId,
  tankId: AssetId,
  minLevel: number,
  maxLevel: number,
  initialSpeed: number,
  id: ControlId = createControlId(),
): LevelSettingControl => ({
  id,
  type: "level-setting",
  linkId,
  tankId,
  on: { level: minLevel, setting: initialSpeed },
  off: { level: maxLevel },
});

export const buildVariableSpeedPump = (
  data: Omit<VariableSpeedPumpControl, "id" | "type">,
  id: ControlId = createControlId(),
): VariableSpeedPumpControl => ({
  id,
  type: "variable-speed-pump",
  ...data,
});

export const buildDefaultVspPressureControl = (
  linkId: AssetId,
  outletNode: NodeAsset,
  base?: VariableSpeedPumpControl,
  id: ControlId = createControlId(),
): VariableSpeedPumpControl => {
  const isTank = outletNode.type === "tank";
  const keepsTankLevels = isTank && base?.tankLevels?.tankId === outletNode.id;
  return {
    id,
    type: "variable-speed-pump",
    linkId,
    quantity: isTank ? "level" : "pressure",
    targetId: outletNode.id,
    target: 0,
    minSpeed: base?.minSpeed ?? 0,
    maxSpeed: base?.maxSpeed ?? 1,
    laggedPumpIds: base?.laggedPumpIds ?? [],
    schedule: [],
    ...(keepsTankLevels && { tankLevels: base.tankLevels }),
  };
};

export const buildDefaultVspFlowControl = (
  linkId: AssetId,
  base?: VariableSpeedPumpControl,
  id: ControlId = createControlId(),
): VariableSpeedPumpControl => ({
  id,
  type: "variable-speed-pump",
  linkId,
  quantity: "flow",
  targetId: linkId,
  target: 0,
  minSpeed: base?.minSpeed ?? 0,
  maxSpeed: base?.maxSpeed ?? 1,
  laggedPumpIds: base?.laggedPumpIds ?? [],
  schedule: [],
  ...(base?.tankLevels && { tankLevels: base.tankLevels }),
});

export const buildFlowModulatingValve = (
  data: Omit<FlowModulatingValveControl, "id" | "type">,
  id: ControlId = createControlId(),
): FlowModulatingValveControl => ({
  id,
  type: "flow-modulating-valve",
  ...data,
});

export const buildDefaultFlowModulatingValve = (
  linkId: AssetId,
  outletNodeId: AssetId,
  setting: number,
  id: ControlId = createControlId(),
): FlowModulatingValveControl => ({
  id,
  type: "flow-modulating-valve",
  linkId,
  points: [
    { flow: 0, pressure: setting },
    { flow: 1, pressure: setting + 1 },
  ],
  interpolate: true,
  sensorLinkId: linkId,
  controlNodeId: outletNodeId,
});

export const buildLevelOpening = (
  data: Omit<LevelOpeningControl, "id" | "type">,
  id: ControlId = createControlId(),
): LevelOpeningControl => ({
  id,
  type: "level-opening",
  ...data,
});

export const buildDefaultLevelOpening = (
  linkId: AssetId,
  tankId: AssetId,
  minLevel: number,
  maxLevel: number,
  id: ControlId = createControlId(),
): LevelOpeningControl => ({
  id,
  type: "level-opening",
  linkId,
  tankId,
  level: { open: minLevel, close: maxLevel },
  continuous: false,
});

export const setAssetControl = (
  controls: Controls,
  assetId: AssetId,
  control: Control | null,
): Controls => {
  const others = controls.filter((c) => c.linkId !== assetId);
  if (control === null) return others;
  return [...others, control];
};
