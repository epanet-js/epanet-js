import {
  AssetId,
  CurveId,
  PatternId,
  LabelManager,
  LabelType,
} from "@epanet-js/hydraulic-model";
import type { Unit } from "@epanet-js/quantity";
import type { Position } from "geojson";
import { type CustomAttributeIds } from "./custom-attributes";

export type BuiltNode = { id: AssetId; coordinates: Position };

export type NodeContext = {
  labelManager: LabelManager;
  labelMaxLength?: number;
  customAttributeIds: CustomAttributeIds;
  toWgs84: (coordinates: Position) => Position;
  toElevation: (value: number) => number;
  toLevel: (value: number) => number;
  toTankDiameter: (value: number) => number;
  toDemand: (value: number) => number;
  nodeIdByRef: Map<string, BuiltNode>;
  curveIdByRef: Map<string, CurveId>;
  patternIdByRef: Map<string, PatternId>;
};

export type LinkContext = NodeContext & {
  linkIdByRef: Map<string, AssetId>;
  linkLabelByRef: Map<string, string>;
  lengthUnit: Unit;
  defaultRoughness: number;
  toLength: (value: number) => number;
  toDiameter: (value: number) => number;
  toPressure: (value: number) => number;
  toFlow: (value: number) => number;
};

export const converted = (
  value: number | undefined,
  convert: (value: number) => number,
): number | undefined => (value === undefined ? undefined : convert(value));

export const resolveLabel = (
  labelManager: LabelManager,
  { label }: { label?: string },
  type: LabelType,
  labelMaxLength?: number,
): string | undefined => {
  if (label === undefined) return undefined;

  const candidate = sanitize(label, type, labelMaxLength);
  if (candidate.trim() === "") return undefined;
  if (labelManager.isLabelAvailable(candidate, type)) return candidate;

  return labelManager.generateNextLabel(
    candidate,
    labelMaxLength === undefined
      ? {}
      : type === "customerPoint"
        ? { maxLength: labelMaxLength }
        : { maxByteLength: labelMaxLength },
    { continueCounter: false },
  );
};

const sanitize = (
  label: string,
  type: LabelType,
  labelMaxLength?: number,
): string =>
  labelMaxLength === undefined
    ? label
    : LabelManager.sanitizeLabel(label, type, labelMaxLength);
