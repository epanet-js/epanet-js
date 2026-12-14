import { Asset, AssetsMap } from "src/hydraulic-model";
import { e6position, precisionForZoom } from "@epanet-js/geometry";
import { decodeId } from "src/lib/id";
import { QueryProvider, getClickedFeature } from "src/map/fuzzy-click";
import { MapEngine } from "@epanet-js/map";
import type { CustomerPoint } from "@epanet-js/hydraulic-model";

export function getMapCoord(
  e: mapboxgl.MapMouseEvent | mapboxgl.MapTouchEvent,
) {
  return e6position(
    e.lngLat.toArray(),
    precisionForZoom(e.target.getZoom()),
  ) as Pos2;
}

export const useClickedAsset = (map: MapEngine, assets: AssetsMap) => {
  const getClickedAsset = (
    e: mapboxgl.MapMouseEvent | mapboxgl.MapTouchEvent,
  ): Asset | null => {
    const rawId = getClickedFeature(map as QueryProvider, e.point);
    if (rawId === null) return null;

    const decodedId = decodeId(rawId);
    const assetId = decodedId.featureId;

    const asset = assets.get(assetId);
    if (!asset) return null;

    return asset;
  };

  return { getClickedAsset };
};

export const useClickedCustomerPoint = (map: MapEngine) => {
  const getClickedCustomerPoint = (
    e: mapboxgl.MapMouseEvent | mapboxgl.MapTouchEvent,
  ): CustomerPoint | null => {
    const pickedObjects = map.pickOverlayObjects({
      x: e.point.x,
      y: e.point.y,
      radius: 7,
    });

    // Find the closest picked customer point, if any
    let closest: CustomerPoint | null = null;
    let closestDistSq = Infinity;
    for (const pickInfo of pickedObjects) {
      if (pickInfo.layer?.id !== "customer-points-layer" || !pickInfo.object) {
        continue;
      }
      const cp = pickInfo.object as CustomerPoint;
      const [lng, lat] = cp.coordinates;
      const { x, y } = map.map.project([lng, lat]);
      const dx = x - e.point.x;
      const dy = y - e.point.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < closestDistSq) {
        closestDistSq = distSq;
        closest = cp;
      }
    }

    return closest;
  };

  return { getClickedCustomerPoint };
};
