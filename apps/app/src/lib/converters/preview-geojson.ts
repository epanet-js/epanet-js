import type { NetworkData } from "@epanet-js/converters";
import type { Feature, FeatureCollection, Position } from "geojson";

export const generateGeoJsonPreview = (
  network: NetworkData,
): FeatureCollection => {
  const nodes = [...network.junctions, ...network.reservoirs, ...network.tanks];
  const positionByRef = new Map<string, Position>(
    nodes.map(({ ref, coordinates }) => [ref, coordinates]),
  );

  const features: Feature[] = nodes.map(({ coordinates }) => ({
    type: "Feature",
    properties: {},
    geometry: { type: "Point", coordinates },
  }));

  for (const link of [...network.pipes, ...network.pumps, ...network.valves]) {
    const start = positionByRef.get(link.startNodeRef);
    const end = positionByRef.get(link.endNodeRef);
    if (start === undefined || end === undefined) continue;

    features.push({
      type: "Feature",
      properties: {},
      geometry: {
        type: "LineString",
        coordinates: [start, ...(link.vertices ?? []), end],
      },
    });
  }

  return { type: "FeatureCollection", features };
};
