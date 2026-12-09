import { Zone } from "@epanet-js/hydraulic-model";
import { buildModel } from "./build-model";
import { aCatalogue, aZone, aNetwork } from "./__helpers__/network-data";

describe("build zones from network data", () => {
  it("builds a zone with its label and closed geometry", () => {
    const { zones } = buildModel(
      aNetwork({ zones: [aZone({ ref: "3", label: "NORTH" })] }),
      { projections: aCatalogue() },
    ).hydraulicModel;

    expect([...zones.values()]).toEqual([
      new Zone(
        1,
        {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [0, 0],
                [10, 0],
                [10, 10],
                [0, 0],
              ],
            ],
          ],
        },
        [0, 0, 10, 10],
        { label: "NORTH" },
      ),
    ]);
  });

  it("registers the zone labels in the label manager", () => {
    const { factories } = buildModel(
      aNetwork({ zones: [aZone({ ref: "3", label: "NORTH" })] }),
      { projections: aCatalogue() },
    );

    expect(factories.labelManager.isLabelAvailable("NORTH", "zone")).toBe(
      false,
    );
  });

  it("generates a label when the source named no zone", () => {
    const { zones } = buildModel(aNetwork({ zones: [aZone({ ref: "3" })] }), {
      projections: aCatalogue(),
    }).hydraulicModel;

    expect([...zones.values()].map((zone) => zone.label)).toEqual(["Z1"]);
  });

  it("reprojects zone boundaries out of the source coordinate system", () => {
    const { zones } = buildModel(
      aNetwork({
        zones: [
          aZone({
            polygons: [
              [
                [
                  [1113194.9, 0],
                  [2226389.8, 0],
                  [1113194.9, 1118889.9],
                  [1113194.9, 0],
                ],
              ],
            ],
          }),
        ],
        crs: { type: "epsg", code: 3857 },
      }),
      { projections: aCatalogue() },
    ).hydraulicModel;

    const [zone] = [...zones.values()];
    const ring = zone.geometry.coordinates[0][0];
    expect(ring[0][0]).toBeCloseTo(10, 5);
    expect(ring[1][0]).toBeCloseTo(20, 5);
    expect(ring[2][1]).toBeCloseTo(10, 5);
  });

  it("merges boundaries the source gave the same name into one zone", () => {
    const { zones } = buildModel(
      aNetwork({
        zones: [
          aZone({ ref: "3", label: "SHARED" }),
          aZone({ ref: "4", label: "SHARED" }),
        ],
      }),
      { projections: aCatalogue() },
    ).hydraulicModel;

    expect(zones.size).toBe(1);
    const [zone] = [...zones.values()];
    expect(zone.label).toBe("SHARED");
    expect(zone.geometry.coordinates).toHaveLength(2);
  });

  it("builds no zones when the source states none", () => {
    const { zones } = buildModel(aNetwork(), {
      projections: aCatalogue(),
    }).hydraulicModel;

    expect(zones.size).toBe(0);
  });
});
