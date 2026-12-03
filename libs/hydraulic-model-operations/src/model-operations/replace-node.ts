import {
  AssetId,
  LinkAsset,
  NodeAsset,
  AssetFactory,
  CustomerPoints,
  Pipe,
  isNodeAsset,
  remapControlNodeReference,
} from "@epanet-js/hydraulic-model";
import { DemandAssignment, ModelOperation } from "../model-operation";
import { HydraulicModel } from "@epanet-js/hydraulic-model";
import { Position } from "geojson";
import { updateLinkConnections } from "../mutations/update-link-connections";
import { reassignCustomerPoints } from "../mutations/reassign-customer-points";
import { getJunctionDemands } from "@epanet-js/hydraulic-model";
import {
  changeSet,
  dropAssets,
  putAssets,
  putCustomerPoints,
  replaceControls,
  setDemands,
} from "../change-sets";

type NodeType = "junction" | "reservoir" | "tank";

type InputData = {
  oldNodeId: AssetId;
  newNodeType: NodeType;
  assetFactory: AssetFactory;
  elevationFallback?: number | null;
};

export const replaceNode: ModelOperation<InputData> = (
  hydraulicModel,
  data,
) => {
  const {
    note,
    oldNodeId,
    newNode,
    updatedLinks,
    customerPoints,
    demands,
    controls,
  } = planReplacement(hydraulicModel, data);

  return changeSet(hydraulicModel, note, [
    dropAssets(oldNodeId),
    putAssets([newNode, ...updatedLinks]),
    putCustomerPoints(customerPoints),
    setDemands(demands),
    ...(controls ? [replaceControls(controls)] : []),
  ]);
};

const planReplacement = (
  hydraulicModel: HydraulicModel,
  { oldNodeId, newNodeType, assetFactory, elevationFallback }: InputData,
) => {
  const { assets, topology, customerPointsLookup, controlsLookup } =
    hydraulicModel;

  const oldNode = assets.get(oldNodeId) as NodeAsset;
  if (!oldNode || !isNodeAsset(oldNode)) {
    throw new Error(`Invalid node ID: ${oldNodeId}`);
  }

  const oldCoordinates = oldNode.coordinates;
  const newElevation = oldNode.elevation ?? elevationFallback;
  const oldIsActive = oldNode.isActive;

  const newNode = createNode(
    assetFactory,
    newNodeType,
    oldCoordinates,
    newElevation,
    oldIsActive,
  );

  const connectedLinkIds = topology.getLinks(oldNodeId);
  const updatedLinks: LinkAsset[] = [];
  const updatedCustomerPoints = new CustomerPoints();

  for (const linkId of connectedLinkIds) {
    const link = assets.get(linkId) as LinkAsset;
    const linkCopy = link.copy();

    updateLinkConnections(linkCopy, oldNodeId, newNode.id);

    updatedLinks.push(linkCopy);

    if (linkCopy.type === "pipe") {
      const pipeCopy = linkCopy as Pipe;
      reassignCustomerPoints(
        pipeCopy,
        newNode,
        assets,
        customerPointsLookup,
        updatedCustomerPoints,
      );
    }
  }

  const demands: DemandAssignment[] =
    oldNode.type === "junction" &&
    newNodeType !== "junction" &&
    getJunctionDemands(hydraulicModel.demands, oldNodeId).length > 0
      ? [{ junctionId: oldNodeId, demands: [] }]
      : [];

  return {
    note: "replaceNode" as const,
    oldNodeId,
    newNode,
    updatedLinks,
    customerPoints: [...updatedCustomerPoints.values()],
    demands,
    controls: controlsLookup.hasControls(oldNodeId)
      ? (remapControlNodeReference(
          hydraulicModel.controls,
          oldNodeId,
          newNode,
        ) ?? undefined)
      : undefined,
  };
};

const createNode = (
  assetFactory: AssetFactory,
  nodeType: NodeType,
  coordinates: Position,
  elevation: number | null | undefined,
  isActive: boolean,
): NodeAsset => {
  switch (nodeType) {
    case "junction":
      return assetFactory.createJunction({
        coordinates,
        elevation,
        isActive,
      });
    case "reservoir":
      return assetFactory.createReservoir({
        coordinates,
        elevation,
        isActive,
      });
    case "tank":
      return assetFactory.createTank({
        coordinates,
        elevation,
        isActive,
      });
    default:
      throw new Error(`Unsupported node type: ${nodeType as string}`);
  }
};
