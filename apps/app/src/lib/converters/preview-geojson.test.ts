import { emptyNetworkData } from "@epanet-js/converters";
import { generateGeoJsonPreview } from "./preview-geojson";

describe("generateGeoJsonPreview", () => {
  it("returns a point for each node and a line through the vertices of each link", () => {
    const preview = generateGeoJsonPreview({
      ...emptyNetworkData(),
      junctions: [{ ref: "1", coordinates: [0, 0] }],
      tanks: [{ ref: "2", coordinates: [10, 0] }],
      pipes: [
        { ref: "1", startNodeRef: "1", endNodeRef: "2", vertices: [[5, 5]] },
      ],
    });

    expect(preview.features.map(({ geometry }) => geometry)).toEqual([
      { type: "Point", coordinates: [0, 0] },
      { type: "Point", coordinates: [10, 0] },
      {
        type: "LineString",
        coordinates: [
          [0, 0],
          [5, 5],
          [10, 0],
        ],
      },
    ]);
  });
});
