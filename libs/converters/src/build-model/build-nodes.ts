import type {
  DemandData,
  JunctionData,
  NodeData,
  ReservoirData,
  TankData,
} from "../network-data";
import {
  HydraulicModel,
  AssetFactory,
  Demand,
  PatternId,
  NodeAsset,
  AssetType,
} from "@epanet-js/hydraulic-model";
import { resolveCustomAttributes } from "./custom-attributes";
import { type NodeContext, converted, resolveLabel } from "./context";

export const addJunction = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  junctionData: JunctionData,
  context: NodeContext,
) => {
  const junction = assetFactory.createJunction({
    ...nodeProperties(junctionData, "junction", context),
  });

  registerNode(hydraulicModel, junction, junctionData.ref, context);
  hydraulicModel.demands.junctions.set(
    junction.id,
    demandsOf(junctionData.demands, context.toDemand, context.patternIdByRef),
  );
};

export const demandsOf = (
  demands: DemandData[] | undefined,
  toDemand: (value: number) => number,
  patternIdByRef: Map<string, PatternId>,
): Demand[] =>
  (demands ?? []).map(({ baseDemand, patternRef }) => {
    const patternId =
      patternRef === undefined ? undefined : patternIdByRef.get(patternRef);

    return {
      baseDemand: toDemand(baseDemand),
      ...(patternId === undefined ? {} : { patternId }),
    };
  });

export const addReservoir = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  reservoirData: ReservoirData,
  context: NodeContext,
) => {
  const { head, headPatternRef } = reservoirData;
  const headPatternId =
    headPatternRef === undefined
      ? undefined
      : context.patternIdByRef.get(headPatternRef);

  const reservoir = assetFactory.createReservoir({
    ...nodeProperties(reservoirData, "reservoir", context),
    head: head === undefined ? undefined : context.toElevation(head),
    headPatternId,
  });

  registerNode(hydraulicModel, reservoir, reservoirData.ref, context);
};

export const addTank = (
  hydraulicModel: HydraulicModel,
  assetFactory: AssetFactory,
  tankData: TankData,
  context: NodeContext,
) => {
  const { toLevel, toTankDiameter } = context;

  const tank = assetFactory.createTank({
    ...nodeProperties(tankData, "tank", context),
    minLevel: converted(tankData.minLevel, toLevel),
    initialLevel: converted(tankData.initialLevel, toLevel),
    maxLevel: converted(tankData.maxLevel, toLevel),
    diameter: converted(tankData.diameter, toTankDiameter),
    minVolume: tankData.minVolume,
    overflow: tankData.overflow,
    volumeCurveId:
      tankData.volumeCurveRef === undefined
        ? undefined
        : context.curveIdByRef.get(tankData.volumeCurveRef),
  });

  registerNode(hydraulicModel, tank, tankData.ref, context);
};

const registerNode = (
  hydraulicModel: HydraulicModel,
  node: NodeAsset,
  ref: string,
  { nodeIdByRef }: NodeContext,
) => {
  hydraulicModel.assets.set(node.id, node);
  hydraulicModel.assetIndex.addNode(node.id);
  nodeIdByRef.set(ref, { id: node.id, coordinates: node.coordinates });
};

const nodeProperties = (
  nodeData: NodeData,
  type: AssetType,
  {
    labelManager,
    labelMaxLength,
    toWgs84,
    toElevation,
    customAttributeIds,
  }: NodeContext,
) => ({
  label: resolveLabel(labelManager, nodeData, type, labelMaxLength),
  coordinates: toWgs84(nodeData.coordinates),
  elevation:
    nodeData.elevation === undefined
      ? undefined
      : toElevation(nodeData.elevation),
  customAttributes: resolveCustomAttributes(
    nodeData.customAttributes,
    customAttributeIds.get(type),
  ),
});
