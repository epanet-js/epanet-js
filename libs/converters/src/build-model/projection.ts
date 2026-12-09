import type { NetworkData, ZoneData } from "../network-data";
import {
  WGS84,
  computeCentroid,
  findProjectionByCode,
  type Proj4Projection,
  type Projection,
} from "@epanet-js/projections";
import type { Position } from "geojson";

export const reprojectZones = (
  zones: ZoneData[],
  toWgs84: (coordinates: Position) => Position,
): ZoneData[] =>
  zones.map((zone) => ({
    ...zone,
    polygons: zone.polygons.map((polygon) =>
      polygon.map((ring) => ring.map(toWgs84)),
    ),
  }));

export const resolveProjection = (
  network: NetworkData,
  projections: Map<string, Proj4Projection>,
): Projection => {
  const { crs } = network;
  if (crs.type === "xy-grid") return xyGridAround(network);
  if (crs.type !== "epsg") return WGS84;

  return findProjectionByCode(String(crs.code), projections) ?? WGS84;
};

const xyGridAround = (network: NetworkData): Projection => {
  const positions: Position[] = [];
  for (const nodes of [network.junctions, network.reservoirs, network.tanks]) {
    for (const node of nodes) positions.push(node.coordinates);
  }
  for (const links of [network.pipes, network.pumps, network.valves]) {
    for (const link of links) {
      for (const vertex of link.vertices ?? []) positions.push(vertex);
    }
  }

  return {
    type: "xy-grid",
    id: "xy-grid",
    name: "XY Grid",
    centroid: computeCentroid(positions),
  };
};
