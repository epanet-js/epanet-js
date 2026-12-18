import type { DemandAdjustment } from "@epanet-js/hydraulic-model";
import { buildDemandAdjustments } from "./builders";
import { serializeDemandAdjustments } from "./to-rows";

const RESIDENTIAL = 12;

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
  byPattern: { [RESIDENTIAL]: { factor: 2 }, constant: { factor: 0 } },
};

const MIN_NIGHT: DemandAdjustment = {
  id: "min-night",
  version: "min-night-v1",
  label: "Min night",
};

describe("demand adjustments mappers", () => {
  it("has nothing to build when nothing is stored", () => {
    expect(buildDemandAdjustments(null)).toBeUndefined();
  });

  it("round-trips adjustments with default and pattern factors", () => {
    const adjustments = [MAX_DAY, MIN_NIGHT];

    expect(
      buildDemandAdjustments(serializeDemandAdjustments(adjustments)),
    ).toEqual(adjustments);
  });

  it("reads a pattern factor back by its pattern id", () => {
    const stored = buildDemandAdjustments(
      serializeDemandAdjustments([MAX_DAY]),
    );

    expect(stored?.[0].byPattern?.[RESIDENTIAL]).toEqual({
      factor: 2,
    });
  });

  it("round-trips pattern swaps, with and without a factor", () => {
    const swapping: DemandAdjustment = {
      ...MIN_NIGHT,
      byPattern: {
        [RESIDENTIAL]: { factor: 2, swapTo: 7 },
        7: { swapTo: "constant" },
        constant: { swapTo: RESIDENTIAL },
      },
    };

    expect(
      buildDemandAdjustments(serializeDemandAdjustments([swapping])),
    ).toEqual([swapping]);
  });

  it("leaves out pattern rules without a value", () => {
    const withEmptyRule: DemandAdjustment = {
      ...MIN_NIGHT,
      byPattern: { [RESIDENTIAL]: undefined },
    };

    const data = serializeDemandAdjustments([withEmptyRule]);

    const stored = JSON.parse(data) as { byPattern?: object }[];
    expect(stored[0].byPattern).toEqual({});
  });

  it("throws when the blob is not valid JSON", () => {
    expect(() => buildDemandAdjustments("not-json")).toThrow(
      /Demand adjustments: data is not valid JSON/,
    );
  });

  it("throws when the blob does not match the schema", () => {
    expect(() => buildDemandAdjustments(JSON.stringify([{ id: "" }]))).toThrow(
      /Demand adjustments: data does not match schema/,
    );
  });

  it("refuses to serialize a factor that is not a finite number", () => {
    expect(() =>
      serializeDemandAdjustments([{ ...MAX_DAY, defaultFactor: NaN }]),
    ).toThrow(/Demand adjustments: data does not match schema/);
  });
});
