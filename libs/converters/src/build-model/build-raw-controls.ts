import type {
  ControlData,
  TankLevelControlData,
  TimedSettingControlData,
} from "../network-data";
import { IssueCollector } from "../issues";
import {
  HydraulicModel,
  AssetId,
  SimpleControl,
  Valve,
} from "@epanet-js/hydraulic-model";
import { type LinkContext } from "./context";
import { settingConverterFor } from "./build-links";

export const rawControlsFor = (
  controlData: ControlData,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  issues: IssueCollector,
): SimpleControl[] | undefined => {
  const linkId = context.linkIdByRef.get(controlData.link.ref);
  if (linkId === undefined) return [];

  switch (controlData.type) {
    case "timedSetting":
      reportScheduledRemoteTarget(
        controlData,
        linkId,
        hydraulicModel,
        context,
        issues,
      );
      return scheduleRows(controlData, linkId, hydraulicModel, context);
    case "tankLevel":
      return controlData.link.kind === "pump"
        ? undefined
        : levelRows(controlData, linkId, hydraulicModel, context);
    case "variableSpeedPump":
    case "flowModulatedSetpoint":
    case "tankFloat":
      return undefined;
    default:
      return [];
  }
};

const reportScheduledRemoteTarget = (
  { link }: TimedSettingControlData,
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
  issues: IssueCollector,
): void => {
  const asset = hydraulicModel.assets.get(linkId);
  if (asset?.type !== "valve" || (asset as Valve).targetNodeId === undefined)
    return;

  issues.add({
    code: "remoteSetpointScheduleUnsupported",
    severity: "warning",
    ref: link.ref,
    label: context.linkLabelByRef.get(link.ref),
  });
};

const linkRow = (
  linkId: AssetId,
  action: string,
  condition?: { nodeId: AssetId; direction: "ABOVE" | "BELOW"; level: number },
): SimpleControl =>
  condition === undefined
    ? {
        template: `LINK {{0}} ${action}`,
        assetReferences: [{ assetId: linkId, isActionTarget: true }],
      }
    : {
        template: `LINK {{0}} ${action} IF NODE {{1}} ${condition.direction} ${condition.level}`,
        assetReferences: [
          { assetId: linkId, isActionTarget: true },
          { assetId: condition.nodeId, isActionTarget: false },
        ],
      };

const scheduleRows = (
  { steps }: TimedSettingControlData,
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): SimpleControl[] => {
  const convert = settingConverter(linkId, hydraulicModel, context);
  if (convert === undefined) return [];

  return steps.map((step) =>
    linkRow(
      linkId,
      `${
        "setting" in step
          ? String(convert(step.setting))
          : step.status.toUpperCase()
      } AT TIME ${asClockTime(step.time)}`,
    ),
  );
};

const levelRows = (
  { tankRef, on, off }: TankLevelControlData,
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): SimpleControl[] => {
  const tank = context.nodeIdByRef.get(tankRef);
  if (tank === undefined) return [];

  const onAction =
    "status" in on ? openAction(linkId, hydraulicModel) : String(on.setting);

  return [
    linkRow(linkId, onAction, {
      nodeId: tank.id,
      direction: "BELOW",
      level: context.toLevel(on.level),
    }),
    linkRow(linkId, "CLOSED", {
      nodeId: tank.id,
      direction: "ABOVE",
      level: context.toLevel(off.level),
    }),
  ];
};

export const openAction = (
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
): string => {
  const link = hydraulicModel.assets.get(linkId);
  if (link === undefined || link.type !== "valve") return "OPEN";

  const { setting } = link as Valve;
  return setting == null ? "OPEN" : String(setting);
};

export const settingConverter = (
  linkId: AssetId,
  hydraulicModel: HydraulicModel,
  context: LinkContext,
): ((value: number) => number) | undefined => {
  const link = hydraulicModel.assets.get(linkId);
  if (link === undefined) return undefined;
  if (link.type !== "valve") return (value) => value;

  return settingConverterFor((link as Valve).kind, context);
};

export const asClockTime = (seconds: number): string => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  return `${hours}:${String(minutes).padStart(2, "0")}`;
};
