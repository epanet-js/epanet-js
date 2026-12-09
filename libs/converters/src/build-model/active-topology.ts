import type { NetworkData } from "../network-data";
import {
  HydraulicModel,
  Asset,
  AssetId,
  LinkAsset,
  NodeAsset,
  type AssetsMap,
  type TopologyQueries,
} from "@epanet-js/hydraulic-model";
import { type LinkContext } from "./context";

export function inferNodeIsActive(
  node: NodeAsset,
  deletedAssetIds: Set<AssetId>,
  updatedAssets: Asset[],
  topology: TopologyQueries,
  assets: AssetsMap,
): boolean {
  const nodeNewConnections = updatedAssets.filter((asset) => {
    return asset.isLink && (asset as LinkAsset).connections.includes(node.id);
  }) as LinkAsset[];

  const nodeHasNewActiveConnections = nodeNewConnections.some(
    (link) => link.isActive,
  );
  if (nodeHasNewActiveConnections) return true;

  const remainingConnectedLinkIds = topology
    .getLinks(node.id)
    .filter((linkId) => !deletedAssetIds.has(linkId));

  const isOrphanNode =
    remainingConnectedLinkIds.length === 0 && nodeNewConnections.length === 0;

  if (isOrphanNode) return true;

  const hasOtherActiveLinks = remainingConnectedLinkIds.some((linkId) => {
    const link = assets.get(linkId) as LinkAsset;
    return link && link.isActive;
  });

  return hasOtherActiveLinks;
}

export const deactivateStrandedNodes = (
  hydraulicModel: HydraulicModel,
  network: NetworkData,
  { nodeIdByRef }: LinkContext,
): void => {
  const { topology, assets } = hydraulicModel;
  const candidates = new Set<AssetId>();

  for (const link of [...network.pipes, ...network.pumps, ...network.valves]) {
    if (link.isActive !== false) continue;

    for (const ref of [link.startNodeRef, link.endNodeRef]) {
      const built = nodeIdByRef.get(ref);
      if (built !== undefined) candidates.add(built.id);
    }
  }

  const noDeletions = new Set<AssetId>();
  const noNewAssets: Asset[] = [];

  for (const nodeId of candidates) {
    const node = assets.get(nodeId) as NodeAsset;
    if (inferNodeIsActive(node, noDeletions, noNewAssets, topology, assets))
      continue;

    node.setProperty("isActive", false);
  }
};
