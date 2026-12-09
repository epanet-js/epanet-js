import type {
  CurvePointData,
  NetworkData,
  PumpData,
  TankData,
  ValveData,
} from "../network-data";
import {
  HydraulicModel,
  CurveId,
  CurvePoint,
  CurveType,
  LabelManager,
} from "@epanet-js/hydraulic-model";
import { IdGenerator } from "@epanet-js/id-generator";
import { resolveLabel } from "./context";

type CurveContext = {
  idGenerator: IdGenerator;
  labelManager: LabelManager;
  labelMaxLength?: number;
  toVolume: (value: number) => number;
  toLevel: (value: number) => number;
  toFlow: (value: number) => number;
  toHead: (value: number) => number;
};

export const addCurves = (
  hydraulicModel: HydraulicModel,
  { curves, pumps, tanks, valves }: NetworkData,
  context: CurveContext,
): Map<string, CurveId> => {
  const { idGenerator, labelManager, labelMaxLength } = context;
  const typeByRef = curveTypesByRef(pumps, tanks, valves);
  const curveIdByRef = new Map<string, CurveId>();

  for (const curveData of curves) {
    const id = idGenerator.newId();
    const stated = resolveLabel(
      labelManager,
      curveData,
      "curve",
      labelMaxLength,
    );
    if (stated !== undefined) labelManager.register(stated, "curve", id);

    const type = typeByRef.get(curveData.ref);

    hydraulicModel.curves.set(id, {
      id,
      label: stated ?? labelManager.generateFor("curve", id),
      ...(type === undefined ? {} : { type }),
      points: curvePoints(curveData.points, type, context),
    });
    curveIdByRef.set(curveData.ref, id);
  }

  return curveIdByRef;
};

const curvePoints = (
  points: CurvePointData[],
  type: CurveType | undefined,
  { toVolume, toLevel, toFlow, toHead }: CurveContext,
): CurvePoint[] => {
  if (type === "valve") return points.map(({ x, y }) => ({ x, y }));

  if (type === "efficiency")
    return points.map(({ x, y }) => ({ x: toFlow(x), y }));

  const [toX, toY] = type === "volume" ? [toLevel, toVolume] : [toFlow, toHead];

  return points.map(({ x, y }) => ({ x: toX(x), y: toY(y) }));
};

const curveTypesByRef = (
  pumps: PumpData[],
  tanks: TankData[],
  valves: ValveData[],
): Map<string, CurveType> => {
  const types = new Map<string, CurveType>();

  for (const { curveRef, efficiencyCurveRef } of pumps) {
    if (curveRef !== undefined) types.set(curveRef, "pump");
    if (efficiencyCurveRef !== undefined) {
      types.set(efficiencyCurveRef, "efficiency");
    }
  }
  for (const { volumeCurveRef } of tanks) {
    if (volumeCurveRef !== undefined) types.set(volumeCurveRef, "volume");
  }
  for (const { curveRef } of valves) {
    if (curveRef !== undefined) types.set(curveRef, "valve");
  }

  return types;
};
