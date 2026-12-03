import { describe, it, expect } from "vitest";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustments,
  areDemandAdjustmentListsEqual,
  demandAdjustmentDefaultFactor,
  demandAdjustmentsFromMultiplier,
  isDemandAdjustmentAvailable,
  isDemandAdjustmentLabelAvailable,
  newDemandAdjustmentId,
  replaceDemandAdjustments,
} from "./demand-adjustments";

const maxDay: DemandAdjustment = {
  id: "max-day",
  label: "Max day",
  defaultFactor: 1.5,
};
const minNight: DemandAdjustment = { id: "min-night", label: "Min night" };

describe("demandAdjustmentDefaultFactor", () => {
  it("returns the stored factor", () => {
    expect(demandAdjustmentDefaultFactor(maxDay)).toEqual(1.5);
  });

  it("falls back to 1 when unset", () => {
    expect(demandAdjustmentDefaultFactor(minNight)).toEqual(1);
  });
});

describe("demandAdjustmentsFromMultiplier", () => {
  it("has no adjustments and Base active for a multiplier of 1", () => {
    expect(demandAdjustmentsFromMultiplier(1)).toEqual({
      adjustments: [],
      activeId: BASE_DEMAND_ADJUSTMENT_ID,
    });
  });

  it("creates an active adjustment named after the multiplier", () => {
    const { adjustments, activeId } = demandAdjustmentsFromMultiplier(0.9);

    expect(adjustments).toHaveLength(1);
    expect(adjustments[0].label).toEqual("×0.9");
    expect(adjustments[0].defaultFactor).toEqual(0.9);
    expect(activeId).toEqual(adjustments[0].id);
  });
});

describe("isDemandAdjustmentAvailable", () => {
  const demandAdjustments: DemandAdjustments = {
    adjustments: [maxDay],
    activeId: BASE_DEMAND_ADJUSTMENT_ID,
  };

  it("is true for Base", () => {
    expect(
      isDemandAdjustmentAvailable(demandAdjustments, BASE_DEMAND_ADJUSTMENT_ID),
    ).toBe(true);
  });

  it("is true for a listed adjustment", () => {
    expect(isDemandAdjustmentAvailable(demandAdjustments, maxDay.id)).toBe(
      true,
    );
  });

  it("is false for an unknown id", () => {
    expect(isDemandAdjustmentAvailable(demandAdjustments, "unknown")).toBe(
      false,
    );
  });
});

describe("replaceDemandAdjustments", () => {
  it("keeps the active adjustment when it is still listed", () => {
    const current = { adjustments: [maxDay], activeId: maxDay.id };

    expect(replaceDemandAdjustments(current, [maxDay, minNight])).toEqual({
      adjustments: [maxDay, minNight],
      activeId: maxDay.id,
    });
  });

  it("falls back to Base when the active adjustment was removed", () => {
    const current = { adjustments: [maxDay, minNight], activeId: maxDay.id };

    expect(replaceDemandAdjustments(current, [minNight])).toEqual({
      adjustments: [minNight],
      activeId: BASE_DEMAND_ADJUSTMENT_ID,
    });
  });

  it("keeps Base active", () => {
    const current = {
      adjustments: [maxDay],
      activeId: BASE_DEMAND_ADJUSTMENT_ID,
    };

    expect(replaceDemandAdjustments(current, []).activeId).toEqual(
      BASE_DEMAND_ADJUSTMENT_ID,
    );
  });
});

describe("newDemandAdjustmentId", () => {
  it("returns a unique id that is not Base", () => {
    const first = newDemandAdjustmentId();
    const second = newDemandAdjustmentId();

    expect(first).not.toEqual(second);
    expect(first).not.toEqual(BASE_DEMAND_ADJUSTMENT_ID);
  });
});

describe("isDemandAdjustmentLabelAvailable", () => {
  const adjustments = [maxDay, minNight];
  const reserved = ["Base"];

  it("accepts a new label", () => {
    expect(
      isDemandAdjustmentLabelAvailable(adjustments, "Peak hour", reserved),
    ).toBe(true);
  });

  it("rejects an empty or blank label", () => {
    expect(isDemandAdjustmentLabelAvailable(adjustments, "", reserved)).toBe(
      false,
    );
    expect(isDemandAdjustmentLabelAvailable(adjustments, "   ", reserved)).toBe(
      false,
    );
  });

  it("rejects a reserved label regardless of case", () => {
    expect(
      isDemandAdjustmentLabelAvailable(adjustments, "base", reserved),
    ).toBe(false);
  });

  it("rejects an existing label regardless of case and surrounding spaces", () => {
    expect(
      isDemandAdjustmentLabelAvailable(adjustments, "  MAX DAY ", reserved),
    ).toBe(false);
  });

  it("accepts the label of the excluded adjustment", () => {
    expect(
      isDemandAdjustmentLabelAvailable(
        adjustments,
        "max day",
        reserved,
        maxDay.id,
      ),
    ).toBe(true);
  });
});

describe("areDemandAdjustmentListsEqual", () => {
  it("is true for the same adjustments", () => {
    expect(
      areDemandAdjustmentListsEqual([maxDay, minNight], [maxDay, minNight]),
    ).toBe(true);
  });

  it("treats an unset factor as 1", () => {
    expect(
      areDemandAdjustmentListsEqual(
        [minNight],
        [{ ...minNight, defaultFactor: 1 }],
      ),
    ).toBe(true);
  });

  it("is false when a label changes", () => {
    expect(
      areDemandAdjustmentListsEqual([maxDay], [{ ...maxDay, label: "Peak" }]),
    ).toBe(false);
  });

  it("is false when a factor changes", () => {
    expect(
      areDemandAdjustmentListsEqual(
        [maxDay],
        [{ ...maxDay, defaultFactor: 2 }],
      ),
    ).toBe(false);
  });

  it("is false when the order or length changes", () => {
    expect(
      areDemandAdjustmentListsEqual([maxDay, minNight], [minNight, maxDay]),
    ).toBe(false);
    expect(areDemandAdjustmentListsEqual([maxDay], [maxDay, minNight])).toBe(
      false,
    );
  });
});
