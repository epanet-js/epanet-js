import type {
  ControlData,
  ControlLinkRef,
  ControlNodeRef,
  FlowModulatedSetpointControlData,
  TankFloatControlData,
  TankLevelControlData,
  TimedSettingControlData,
  VariableSpeedPumpControlData,
  NetworkData,
} from "../network-data";
import { IssueCollector } from "../issues";
import {
  HydraulicModel,
  AssetId,
  Controls,
  FlowModulatingValveControl,
  LevelOpeningControl,
  LevelSettingControl,
  Tank,
  Valve,
  buildLevelOpening,
  buildValveTimedSetting,
  ValveTimedSettingControl,
  ValveTimedSettingStep,
  VariableSpeedPumpControl,
  buildControlsLookup,
  createControlId,
} from "@epanet-js/hydraulic-model";
import { type LinkContext } from "./context";
import { settingConverterFor } from "./build-links";
import { rawControlsFor } from "./build-raw-controls";

export const addControls = (
  hydraulicModel: HydraulicModel,
  { controls }: NetworkData,
  context: LinkContext,
  issues: IssueCollector,
): void => {
  const built: Controls = [];
  const otherwiseControlledValves = valveRefsWithAnotherControl(controls);

  for (const controlData of controls) {
    const raw = isBuiltAsValveSchedule(
      controlData,
      hydraulicModel,
      context,
      otherwiseControlledValves,
    )
      ? undefined
      : rawControlsFor(controlData, hydraulicModel, context);
    if (raw !== undefined) {
      hydraulicModel.rawControls.simple.push(...raw);
      continue;
    }

    const control = controlOf(controlData, hydraulicModel, context, issues);
    if (control === undefined) continue;

    built.push(control);
  }

  hydraulicModel.controls = built;
  hydraulicModel.controlsLookup = buildControlsLookup(built);
};

const controlOf = (
  controlData: ControlData,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  issues: IssueCollector,
):
  | LevelSettingControl
  | VariableSpeedPumpControl
  | FlowModulatingValveControl
  | LevelOpeningControl
  | ValveTimedSettingControl
  | undefined => {
  switch (controlData.type) {
    case "timedSetting":
      return valveTimedSettingControlOf(controlData, hydraulicModel, context);
    case "tankLevel":
      return tankLevelControlOf(controlData, context);
    case "tankFloat":
      return tankFloatControlOf(controlData, hydraulicModel, context, issues);
    case "variableSpeedPump":
      return variableSpeedPumpControlOf(controlData, context, issues);
    case "flowModulatedSetpoint":
      return flowModulatingValveControlOf(
        controlData,
        hydraulicModel,
        context,
        issues,
      );
    default:
      return undefined;
  }
};

const valveRefsWithAnotherControl = (controls: ControlData[]): Set<string> =>
  new Set(
    controls
      .filter(
        ({ type, link }) =>
          link.kind === "valve" &&
          (type === "flowModulatedSetpoint" || type === "tankFloat"),
      )
      .map(({ link }) => link.ref),
  );

const isBuiltAsValveSchedule = (
  controlData: ControlData,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  otherwiseControlledValves: Set<string>,
): boolean => {
  if (controlData.type !== "timedSetting") return false;
  if (controlData.link.kind !== "valve") return false;
  if (otherwiseControlledValves.has(controlData.link.ref)) return false;

  const valve = scheduledValveOf(controlData, hydraulicModel, context);
  return valve !== undefined && valve.kind !== "gpv";
};

const scheduledValveOf = (
  { link }: TimedSettingControlData,
  hydraulicModel: HydraulicModel,
  { linkIdByRef }: LinkContext,
): Valve | undefined => {
  const linkId = linkIdByRef.get(link.ref);
  const asset =
    linkId === undefined ? undefined : hydraulicModel.assets.get(linkId);
  return asset?.type === "valve" ? (asset as Valve) : undefined;
};

const valveTimedSettingControlOf = (
  controlData: TimedSettingControlData,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): ValveTimedSettingControl | undefined => {
  const valve = scheduledValveOf(controlData, hydraulicModel, context);
  if (valve === undefined) return undefined;

  const convert = settingConverterFor(valve.kind, context);
  let setting = valve.setting ?? 0;
  const steps = controlData.steps.map((step): ValveTimedSettingStep => {
    if ("status" in step)
      return { time: step.time, status: step.status, setting };

    setting = convert(step.setting);
    return { time: step.time, setting };
  });
  const changes = steps.filter((step) => !restatesInitialSetting(step, valve));
  if (changes.length === 0) return undefined;

  return buildValveTimedSetting(valve.id, changes);
};

const restatesInitialSetting = (
  { time, status, setting }: ValveTimedSettingStep,
  valve: Valve,
): boolean => time === 0 && status === undefined && setting === valve.setting;

const variableSpeedPumpControlOf = (
  control: VariableSpeedPumpControlData,
  context: LinkContext,
  issues: IssueCollector,
): VariableSpeedPumpControl | undefined => {
  const { linkIdByRef } = context;
  const linkId = linkIdByRef.get(control.link.ref);
  const targetId = targetIdOf(control.target, context);
  const tankLevels = tankLevelsOf(control, context);
  if (linkId === undefined || targetId === undefined || tankLevels === null) {
    issues.add({
      code: "pumpSpeedControlUnsupported",
      severity: "warning",
      ref: control.link.ref,
      label: context.linkLabelByRef.get(control.link.ref),
    });
    return undefined;
  }

  const convert = targetConverterFor(control.quantity, context);
  const laggedPumpIds = control.laggedPumpRefs.flatMap((ref) => {
    const id = linkIdByRef.get(ref);
    return id === undefined ? [] : [id];
  });

  return {
    id: createControlId(),
    type: "variable-speed-pump",
    linkId,
    quantity: control.quantity,
    targetId,
    target: convert(control.value),
    minSpeed: control.minSpeed,
    maxSpeed: control.maxSpeed,
    laggedPumpIds,
    schedule: control.schedule.map(({ time, target }) => ({
      time,
      target: convert(target),
    })),
    ...(tankLevels === undefined ? {} : { tankLevels }),
  };
};

const targetIdOf = (
  target: ControlNodeRef | ControlLinkRef,
  { linkIdByRef, nodeIdByRef }: LinkContext,
): AssetId | undefined =>
  target.kind === "pipe" || target.kind === "pump" || target.kind === "valve"
    ? linkIdByRef.get(target.ref)
    : nodeIdByRef.get(target.ref)?.id;

const tankLevelsOf = (
  { tankLevels }: VariableSpeedPumpControlData,
  { nodeIdByRef, toLevel }: LinkContext,
): VariableSpeedPumpControl["tankLevels"] | null => {
  if (tankLevels === undefined) return undefined;

  const tank = nodeIdByRef.get(tankLevels.tankRef);
  if (tank === undefined) return null;

  return {
    tankId: tank.id,
    onLevel: toLevel(tankLevels.onLevel),
    offLevel: toLevel(tankLevels.offLevel),
  };
};

const targetConverterFor = (
  quantity: VariableSpeedPumpControlData["quantity"],
  { toPressure, toLevel, toFlow }: LinkContext,
): ((value: number) => number) => {
  switch (quantity) {
    case "pressure":
      return toPressure;
    case "level":
      return toLevel;
    case "flow":
      return toFlow;
  }
};

const flowModulatingValveControlOf = (
  control: FlowModulatedSetpointControlData,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  issues: IssueCollector,
): FlowModulatingValveControl | undefined => {
  const { linkIdByRef, toFlow, toPressure } = context;
  const linkId = linkIdByRef.get(control.link.ref);
  const valve =
    linkId === undefined ? undefined : hydraulicModel.assets.get(linkId);
  const sensorLinkId = linkIdByRef.get(control.source.ref);
  const isPrv = valve?.type === "valve" && (valve as Valve).kind === "prv";
  if (
    linkId === undefined ||
    !isPrv ||
    sensorLinkId === undefined ||
    control.points.length === 0
  ) {
    issues.add({
      code: "flowModulatedSetpointUnsupported",
      severity: "warning",
      ref: control.link.ref,
      label: context.linkLabelByRef.get(control.link.ref),
    });
    return undefined;
  }

  const prv = valve as Valve;
  const points = control.points.map(({ flow, pressure }) => ({
    flow: toFlow(flow),
    pressure: toPressure(pressure),
  }));
  prv.setProperty("setting", points[0].pressure);

  return {
    id: createControlId(),
    type: "flow-modulating-valve",
    linkId,
    points,
    interpolate: control.interpolation !== "step",
    sensorLinkId,
    controlNodeId: prv.targetNodeId ?? prv.connections[1],
  };
};

const tankLevelControlOf = (
  { link, tankRef, on, off }: TankLevelControlData,
  { linkIdByRef, nodeIdByRef, toLevel }: LinkContext,
): LevelSettingControl | undefined => {
  const linkId = linkIdByRef.get(link.ref);
  const tank = nodeIdByRef.get(tankRef);
  if (linkId === undefined || tank === undefined) return undefined;

  return {
    id: createControlId(),
    type: "level-setting",
    linkId,
    tankId: tank.id,
    on: { level: toLevel(on.level), setting: "status" in on ? 1 : on.setting },
    off: { level: toLevel(off.level) },
  };
};

const tankFloatControlOf = (
  {
    link,
    tankRef,
    minLevel,
    closeLevel,
    continuousRegulation,
  }: TankFloatControlData,
  hydraulicModel: HydraulicModel,
  { linkIdByRef, linkLabelByRef, nodeIdByRef, toLevel }: LinkContext,
  issues: IssueCollector,
): LevelOpeningControl | undefined => {
  const linkId = linkIdByRef.get(link.ref);
  const tankId = nodeIdByRef.get(tankRef)?.id;
  const valve =
    linkId === undefined ? undefined : hydraulicModel.assets.get(linkId);
  const tank =
    tankId === undefined ? undefined : hydraulicModel.assets.get(tankId);
  const fullLevel =
    tank?.type === "tank" ? ((tank as Tank).maxLevel ?? undefined) : undefined;
  const close = closeLevel === undefined ? fullLevel : toLevel(closeLevel);
  const drop = toLevel(minLevel);

  if (
    linkId === undefined ||
    tankId === undefined ||
    close === undefined ||
    !(drop > 0) ||
    valve?.type !== "valve" ||
    (valve as Valve).kind !== "pcv" ||
    (valve as Valve).initialStatus === "closed"
  ) {
    issues.add({
      code: "tankFloatControlUnsupported",
      severity: "warning",
      ref: link.ref,
      label: linkLabelByRef.get(link.ref),
    });
    return undefined;
  }

  return buildLevelOpening({
    linkId,
    tankId,
    level: { open: close - drop, close },
    continuous: continuousRegulation === true,
  });
};
