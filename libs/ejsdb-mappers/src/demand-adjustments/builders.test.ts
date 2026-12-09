import type { DemandAdjustmentsData } from "@epanet-js/ejsdb";
import { buildDemandAdjustmentsData } from "./builders";

const demandAdjustments: DemandAdjustmentsData = {
  adjustments: [
    {
      id: "max-day",
      version: "max-day-v1",
      label: "Max day",
      defaultFactor: 1.5,
      byPattern: { "12": { factor: 2 }, constant: { factor: 0 } },
    },
  ],
  activeId: "max-day",
};

describe("buildDemandAdjustmentsData", () => {
  it("returns null when nothing is stored", () => {
    expect(buildDemandAdjustmentsData(null)).toBeNull();
  });

  it("round-trips stored adjustments", () => {
    expect(
      buildDemandAdjustmentsData(JSON.stringify(demandAdjustments)),
    ).toEqual(demandAdjustments);
  });

  it("throws when the blob is not valid JSON", () => {
    expect(() => buildDemandAdjustmentsData("not-json")).toThrow(
      /Demand adjustments: data is not valid JSON/,
    );
  });

  it("throws when the blob does not match the schema", () => {
    const withoutActiveId = { adjustments: demandAdjustments.adjustments };

    expect(() =>
      buildDemandAdjustmentsData(JSON.stringify(withoutActiveId)),
    ).toThrow(/Demand adjustments: data does not match schema/);
  });
});
