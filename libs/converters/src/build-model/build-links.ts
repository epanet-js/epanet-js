import type { LinkData, PipeData, PumpData, ValveData } from "../network-data";
import { IssueCollector } from "../issues";
import {
  HydraulicModel,
  AssetFactory,
  AssetId,
  LinkAsset,
  LinkConnections,
  ValveKind,
  computeLinkLength,
  AssetType,
} from "@epanet-js/hydraulic-model";
import type { Position } from "geojson";
import { resolveCustomAttributes } from "./custom-attributes";
import { type LinkContext, converted, resolveLabel } from "./context";

type LinkGeometry = {
  coordinates: Position[];
  connections: LinkConnections;
};

export const addPipe = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  pipeData: PipeData,
  context: LinkContext,
) => {
  const geometry = linkGeometry(pipeData, context);
  if (geometry === null) return;

  const pipe = assetFactory.createPipe({
    ...linkProperties(pipeData, "pipe", geometry, context),
    length: converted(pipeData.length, context.toLength),
    diameter: converted(pipeData.diameter, context.toDiameter),
    roughness: pipeData.roughness,
    minorLoss: pipeData.minorLoss,
    material: pipeData.material,
    year: pipeData.year,
    initialStatus: pipeData.initialStatus,
  });

  if (pipe.length === null) {
    pipe.setProperty("length", computeLinkLength(pipe, context.lengthUnit));

    if (pipe.roughness === null) {
      pipe.setProperty("roughness", context.defaultRoughness);
    }
  }

  registerLink(
    hydraulicModel,
    pipe,
    pipeData.ref,
    geometry.connections,
    context,
  );
};

export const addPump = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  pumpData: PumpData,
  context: LinkContext,
) => {
  const geometry = linkGeometry(pumpData, context);
  if (geometry === null) return;

  const curveId =
    pumpData.curveRef === undefined
      ? undefined
      : context.curveIdByRef.get(pumpData.curveRef);

  const efficiencyCurveId =
    pumpData.efficiencyCurveRef === undefined
      ? undefined
      : context.curveIdByRef.get(pumpData.efficiencyCurveRef);

  const pump = assetFactory.createPump({
    ...linkProperties(pumpData, "pump", geometry, context),
    speed: pumpData.speed,
    speedPatternId:
      pumpData.speedPatternRef === undefined
        ? undefined
        : context.patternIdByRef.get(pumpData.speedPatternRef),
    initialStatus: pumpData.initialStatus,
    ...(curveId === undefined
      ? {}
      : { definitionType: "curveId" as const, curveId }),
    ...(efficiencyCurveId === undefined ? {} : { efficiencyCurveId }),
  });

  registerLink(
    hydraulicModel,
    pump,
    pumpData.ref,
    geometry.connections,
    context,
  );
};

export const addValve = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  valveData: ValveData,
  context: LinkContext,
  issues: IssueCollector,
) => {
  const geometry = linkGeometry(valveData, context);
  if (geometry === null) return;

  const kind = valveKindOf(valveData);
  const targetNodeId = remoteTargetOf(valveData, kind, context);
  const curveId =
    kind === "pcv" && valveData.curveRef !== undefined
      ? context.curveIdByRef.get(valveData.curveRef)
      : undefined;
  const valve = assetFactory.createValve({
    ...linkProperties(valveData, "valve", geometry, context),
    kind,
    setting: converted(valveData.setting, settingConverterFor(kind, context)),
    diameter: converted(valveData.diameter, context.toDiameter),
    minorLoss: valveData.minorLoss,
    initialStatus: valveData.initialStatus,
    ...(targetNodeId === undefined ? {} : { targetNodeId }),
    ...(curveId === undefined ? {} : { curveId }),
  });

  registerLink(
    hydraulicModel,
    valve,
    valveData.ref,
    geometry.connections,
    context,
  );

  const remoteSetpointIssue = remoteSetpointIssueOf(
    valveData,
    kind,
    targetNodeId,
  );
  if (remoteSetpointIssue !== undefined) {
    issues.add({
      code: remoteSetpointIssue,
      severity: "warning",
      ref: valveData.ref,
      label: valve.label,
    });
  }
};

const remoteSetpointIssueOf = (
  { targetNodeRef }: ValveData,
  kind: ValveKind,
  targetNodeId: AssetId | undefined,
): "remoteSetpointPsvUnsupported" | "remoteSetpointNodeMissing" | undefined => {
  if (targetNodeRef === undefined) return undefined;
  if (kind === "psv") return "remoteSetpointPsvUnsupported";

  const isMissingNode = kind === "prv" && targetNodeId === undefined;
  return isMissingNode ? "remoteSetpointNodeMissing" : undefined;
};

const remoteTargetOf = (
  { targetNodeRef }: ValveData,
  kind: ValveKind,
  { nodeIdByRef }: LinkContext,
): AssetId | undefined => {
  if (targetNodeRef === undefined) return undefined;

  const target = nodeIdByRef.get(targetNodeRef);
  return kind === "prv" ? target?.id : undefined;
};

const unknownValveFallback = "tcv" as const satisfies ValveKind;

const valveKindOf = ({ kind }: ValveData): ValveKind =>
  kind === "unknown" ? unknownValveFallback : kind;

export const settingConverterFor = (
  kind: ValveKind,
  { toPressure, toFlow }: LinkContext,
): ((value: number) => number) => {
  if (kind === "prv" || kind === "psv" || kind === "pbv") return toPressure;
  if (kind === "fcv") return toFlow;

  return (value) => value;
};

const linkGeometry = (
  linkData: LinkData,
  { nodeIdByRef, toWgs84 }: LinkContext,
): LinkGeometry | null => {
  const start = nodeIdByRef.get(linkData.startNodeRef);
  const end = nodeIdByRef.get(linkData.endNodeRef);
  if (start === undefined || end === undefined) return null;

  const vertices = (linkData.vertices ?? []).map(toWgs84);

  return {
    coordinates: [start.coordinates, ...vertices, end.coordinates],
    connections: [start.id, end.id],
  };
};

const linkProperties = (
  linkData: LinkData,
  type: AssetType,
  { coordinates, connections }: LinkGeometry,
  { labelManager, labelMaxLength, customAttributeIds }: LinkContext,
) => ({
  label: resolveLabel(labelManager, linkData, type, labelMaxLength),
  coordinates,
  connections,
  isActive: linkData.isActive,
  customAttributes: resolveCustomAttributes(
    linkData.customAttributes,
    customAttributeIds.get(type),
  ),
});

const registerLink = (
  hydraulicModel: HydraulicModel,
  link: LinkAsset,
  ref: string,
  connections: LinkConnections,
  { linkIdByRef, linkLabelByRef }: LinkContext,
) => {
  hydraulicModel.assets.set(link.id, link);
  hydraulicModel.assetIndex.addLink(link.id);
  hydraulicModel.topology.addLink(link.id, connections[0], connections[1]);
  linkIdByRef.set(ref, link.id);
  linkLabelByRef.set(ref, link.label);
};
