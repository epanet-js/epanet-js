import type { DemandAdjustmentsData } from "@epanet-js/ejsdb";
import { serializeDemandAdjustments } from "./to-rows";

const demandAdjustments: DemandAdjustmentsData = {
  adjustments: [
    {
      id: "max-day",
      version: "max-day-v1",
      label: "Max day",
      defaultFactor: 1.5,
      byPattern: { "12": { factor: 2 } },
    },
  ],
  activeId: "max-day",
};

describe("serializeDemandAdjustments", () => {
  it("produces a JSON string that round-trips through JSON.parse", () => {
    expect(JSON.parse(serializeDemandAdjustments(demandAdjustments))).toEqual(
      demandAdjustments,
    );
  });

  it("throws when a factor is NaN", () => {
    expect(() =>
      serializeDemandAdjustments({
        ...demandAdjustments,
        adjustments: [
          { ...demandAdjustments.adjustments[0], defaultFactor: NaN },
        ],
      }),
    ).toThrow(/Demand adjustments: data does not match schema/);
  });
});
