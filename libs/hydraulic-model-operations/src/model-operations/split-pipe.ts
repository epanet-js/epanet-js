import {
  Asset,
  AssetId,
  NodeAsset,
  Pipe,
  PipeProperties,
  AssetFactory,
  LabelManager,
  CustomerPoint,
  Controls,
  computeLinkLength,
  remapControlLinkReference,
} from "@epanet-js/hydraulic-model";
import { HydraulicModel } from "@epanet-js/hydraulic-model";
import { findJunctionForCustomerPoint } from "../utilities/junction-assignment";
import { lineString, point } from "@turf/helpers";
import { findNearestPointOnLine } from "@epanet-js/geometry";
import { isCustomProperty } from "@epanet-js/hydraulic-model";
import { Position } from "geojson";
import { Unit } from "@epanet-js/quantity";

type CopyablePipeProperties = Pick<
  PipeProperties,
  | "diameter"
  | "roughness"
  | "minorLoss"
  | "initialStatus"
  | "material"
  | "year"
  | "bulkReactionCoeff"
  | "wallReactionCoeff"
  | "leakArea"
  | "leakExpansion"
>;
type CopyablePipePropertyKeys = keyof CopyablePipeProperties;

type SplitPipeInput = {
  pipe: Pipe;
  splits: NodeAsset[];
  lengthUnit: Unit;
  assetFactory: AssetFactory;
  labelManager: LabelManager;
};

export type PipeSplit = {
  removedPipeId: AssetId;
  newPipes: Pipe[];
  customerPoints: CustomerPoint[];
};

export const splitPipe = (
  hydraulicModel: HydraulicModel,
  { pipe, splits, lengthUnit, assetFactory, labelManager }: SplitPipeInput,
): PipeSplit => {
  if (splits.length === 0) {
    throw new Error("At least one split is required");
  }

  const newPipes = splitPipeIteratively(
    hydraulicModel,
    pipe,
    splits,
    lengthUnit,
    assetFactory,
    labelManager,
  );

  const reconnectedCustomerPoints = updateCustomerPoints(
    hydraulicModel,
    pipe,
    splits,
    newPipes,
  );

  return {
    removedPipeId: pipe.id,
    newPipes,
    customerPoints: reconnectedCustomerPoints,
  };
};

export const controlsAfterSplits = (
  hydraulicModel: HydraulicModel,
  splits: PipeSplit[],
): Controls | undefined => {
  let controls: Controls | null = null;
  for (const { removedPipeId, newPipes } of splits) {
    if (!hydraulicModel.controlsLookup.hasControls(removedPipeId)) continue;
    controls =
      remapControlLinkReference(
        controls ?? hydraulicModel.controls,
        removedPipeId,
        newPipes[0].id,
      ) ?? controls;
  }
  return controls ?? undefined;
};

const updateCustomerPoints = (
  hydraulicModel: HydraulicModel,
  originalPipe: Pipe,
  splits: NodeAsset[],
  newPipes: Pipe[],
): CustomerPoint[] => {
  const tempAssets = new Map(hydraulicModel.assets);
  for (const splitNode of splits) {
    tempAssets.set(splitNode.id, splitNode);
  }

  const connectedCustomerPoints =
    hydraulicModel.customerPointsLookup.getCustomerPoints(originalPipe.id);
  const reconnectedCustomerPoints: CustomerPoint[] = [];

  if (connectedCustomerPoints.size > 0) {
    for (const customerPoint of connectedCustomerPoints) {
      if (customerPoint.connection?.snapPoint) {
        const targetPipe = findTargetPipeForCustomerPoint(
          newPipes,
          customerPoint.connection.snapPoint as [number, number],
        );
        if (targetPipe) {
          const reconnectedPoint = reconnectCustomerPointToPipe(
            customerPoint,
            targetPipe,
            tempAssets,
          );
          if (reconnectedPoint) {
            reconnectedCustomerPoints.push(reconnectedPoint);
          }
        }
      }
    }
  }

  return reconnectedCustomerPoints;
};

const findPipeContainingSplit = (pipes: Pipe[], split: NodeAsset): number => {
  let bestPipeIndex = 0;
  let minDistance = Number.MAX_VALUE;

  for (let i = 0; i < pipes.length; i++) {
    const pipe = pipes[i];
    const line = lineString(pipe.coordinates);
    const splitPoint = point(split.coordinates);

    const nearestPoint = findNearestPointOnLine(line, splitPoint);

    if (nearestPoint.distance !== null && nearestPoint.distance < minDistance) {
      minDistance = nearestPoint.distance;
      bestPipeIndex = i;
    }
  }

  return bestPipeIndex;
};

const splitPipeIteratively = (
  hydraulicModel: HydraulicModel,
  originalPipe: Pipe,
  splits: NodeAsset[],
  lengthUnit: Unit,
  assetFactory: AssetFactory,
  labelManager: LabelManager,
): Pipe[] => {
  if (splits.length === 0) {
    return [originalPipe];
  }

  const baseLabel = originalPipe.label;
  const currentPipes = [originalPipe];
  const createdPipes: Pipe[] = [];
  let remainingSplits = [...splits];

  while (remainingSplits.length > 0) {
    const splitToProcess = remainingSplits[0];

    const targetPipeIndex = findPipeContainingSplit(
      currentPipes,
      splitToProcess,
    );
    const targetPipe = currentPipes[targetPipeIndex];

    const [pipe1, pipe2] = splitPipeAtPoint(
      hydraulicModel,
      targetPipe,
      splitToProcess,
      lengthUnit,
      assetFactory,
    );

    currentPipes.splice(targetPipeIndex, 1, pipe1, pipe2);
    createdPipes.push(pipe1, pipe2);

    remainingSplits = remainingSplits.slice(1);
  }

  for (const pipe of createdPipes) {
    if (pipe !== currentPipes[0])
      labelManager.remove(baseLabel, "pipe", pipe.id);
  }
  relabelPipes(labelManager, currentPipes, baseLabel);

  return currentPipes;
};

const relabelPipes = (
  labelManager: LabelManager,
  pipes: Pipe[],
  baseLabel: string,
): void => {
  if (pipes.length === 0) return;

  pipes[0].setProperty("label", baseLabel);

  for (let i = 1; i < pipes.length; i++) {
    const newLabel = labelManager.generateNextLabel(
      i === 1 ? baseLabel : pipes[i - 1].label,
    );
    pipes[i].setProperty("label", newLabel);
  }
};

const splitPipeAtPoint = (
  hydraulicModel: HydraulicModel,
  pipe: Pipe,
  split: NodeAsset,
  lengthUnit: Unit,
  assetFactory: AssetFactory,
): [Pipe, Pipe] => {
  const matchingVertexIndex = findMatchingVertexIndex(
    pipe.coordinates,
    split.coordinates,
  );

  if (isValidVertexSplit(matchingVertexIndex, pipe.coordinates.length)) {
    return splitPipeAtVertex(
      pipe,
      split,
      matchingVertexIndex,
      lengthUnit,
      assetFactory,
    );
  }

  const segmentIndex = findNearestSegment(pipe.coordinates, split.coordinates);
  return splitPipeAtNewPoint(
    pipe,
    split,
    segmentIndex,
    lengthUnit,
    assetFactory,
  );
};

const splitPipeAtVertex = (
  pipe: Pipe,
  split: NodeAsset,
  vertexIndex: number,
  lengthUnit: Unit,
  assetFactory: AssetFactory,
): [Pipe, Pipe] => {
  const coords1 = pipe.coordinates.slice(0, vertexIndex + 1);
  const coords2 = pipe.coordinates.slice(vertexIndex);

  return buildPipePair(pipe, split, coords1, coords2, lengthUnit, assetFactory);
};

const splitPipeAtNewPoint = (
  pipe: Pipe,
  split: NodeAsset,
  segmentIndex: number,
  lengthUnit: Unit,
  assetFactory: AssetFactory,
): [Pipe, Pipe] => {
  const coords1 = [
    ...pipe.coordinates.slice(0, segmentIndex + 1),
    split.coordinates,
  ];
  const coords2 = [
    split.coordinates,
    ...pipe.coordinates.slice(segmentIndex + 1),
  ];

  return buildPipePair(pipe, split, coords1, coords2, lengthUnit, assetFactory);
};

const findMatchingVertexIndex = (
  coordinates: Position[],
  splitCoords: Position,
): number => {
  return coordinates.findIndex(
    (coord) => coord[0] === splitCoords[0] && coord[1] === splitCoords[1],
  );
};

const isValidVertexSplit = (
  vertexIndex: number,
  totalVertices: number,
): boolean => {
  return (
    vertexIndex !== -1 && vertexIndex > 0 && vertexIndex < totalVertices - 1
  );
};

const findNearestSegment = (
  coordinates: Position[],
  splitCoords: Position,
): number => {
  const splitPoint = point(splitCoords);
  let splitIndex = -1;
  let minDistance = Number.MAX_VALUE;

  for (let i = 0; i < coordinates.length - 1; i++) {
    const segmentLine = lineString([coordinates[i], coordinates[i + 1]]);
    const segmentNearest = findNearestPointOnLine(segmentLine, splitPoint);

    if (
      segmentNearest.distance !== null &&
      segmentNearest.distance < minDistance
    ) {
      minDistance = segmentNearest.distance;
      splitIndex = i;
    }
  }

  if (splitIndex === -1) {
    splitIndex = Math.floor((coordinates.length - 1) / 2);
  }

  return splitIndex;
};

const buildPipePair = (
  originalPipe: Pipe,
  split: NodeAsset,
  coords1: Position[],
  coords2: Position[],
  lengthUnit: Unit,
  assetFactory: AssetFactory,
): [Pipe, Pipe] => {
  const [originalStartNodeId, originalEndNodeId] = originalPipe.connections;

  const pipe1 = assetFactory.createPipe({
    label: originalPipe.label,
    coordinates: coords1,
    connections: [originalStartNodeId, split.id],
    isActive: originalPipe.isActive,
  });

  const pipe2 = assetFactory.createPipe({
    label: originalPipe.label,
    coordinates: coords2,
    connections: [split.id, originalEndNodeId],
    isActive: originalPipe.isActive,
  });

  copyPipeProperties(originalPipe, pipe1);
  copyPipeProperties(originalPipe, pipe2);
  updatePipeLength(pipe1, lengthUnit);
  updatePipeLength(pipe2, lengthUnit);

  return [pipe1, pipe2];
};

const copyPipeProperties = (source: Pipe, target: Pipe) => {
  const propertiesToCopy: CopyablePipePropertyKeys[] = [
    "diameter",
    "roughness",
    "minorLoss",
    "initialStatus",
    "material",
    "year",
    "bulkReactionCoeff",
    "wallReactionCoeff",
    "leakArea",
    "leakExpansion",
  ];

  for (const property of propertiesToCopy) {
    if (source.hasProperty(property)) {
      const value = source.getProperty(property);
      if (value !== null && value !== undefined) {
        target.setProperty(property, value);
      }
    }
  }

  for (const property of source.listProperties()) {
    if (!isCustomProperty(property)) continue;
    const value = source.getProperty(property);
    if (value !== null && value !== undefined) {
      target.setProperty(property, value);
    }
  }
};

const updatePipeLength = (pipe: Pipe, lengthUnit: Unit) => {
  pipe.setProperty("length", computeLinkLength(pipe, lengthUnit));
};

const findTargetPipeForCustomerPoint = (
  pipes: Pipe[],
  snapPoint: [number, number],
): Pipe | null => {
  let closestPipe: Pipe | null = null;
  let minDistance = Number.MAX_VALUE;

  const customerSnapPoint = point(snapPoint);

  for (const pipe of pipes) {
    const pipeLineString = lineString(pipe.coordinates);
    const nearestPoint = findNearestPointOnLine(
      pipeLineString,
      customerSnapPoint,
    );

    if (nearestPoint.distance !== null && nearestPoint.distance < minDistance) {
      minDistance = nearestPoint.distance;
      closestPipe = pipe;
    }
  }

  return closestPipe;
};

const reconnectCustomerPointToPipe = (
  customerPoint: CustomerPoint,
  targetPipe: Pipe,
  assets: Map<AssetId, Asset>,
): CustomerPoint | null => {
  const [startNodeId, endNodeId] = targetPipe.connections;
  const startNode = assets.get(startNodeId) as NodeAsset | undefined;
  const endNode = assets.get(endNodeId) as NodeAsset | undefined;

  if (!startNode || startNode.isLink || !endNode || endNode.isLink) {
    return null;
  }

  const startNodeData = {
    id: startNodeId,
    type: startNode.type,
    coordinates: startNode.coordinates,
  };
  const endNodeData = {
    id: endNodeId,
    type: endNode.type,
    coordinates: endNode.coordinates,
  };

  const targetJunctionId = findJunctionForCustomerPoint(
    startNodeData,
    endNodeData,
    customerPoint.connection!.snapPoint,
  );

  if (!targetJunctionId) {
    return customerPoint.copyDisconnected();
  }

  const reconnectedPoint = customerPoint.copyDisconnected();
  reconnectedPoint.connect({
    pipeId: targetPipe.id,
    snapPoint: customerPoint.connection!.snapPoint,
    junctionId: targetJunctionId,
  });

  return reconnectedPoint;
};
