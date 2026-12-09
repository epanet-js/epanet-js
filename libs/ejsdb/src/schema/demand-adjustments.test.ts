import { describe, expect, it } from "vitest";
import { demandAdjustmentsSchema } from "./demand-adjustments";

const RESIDENTIAL = 12;

const aMaxDay = (overrides: Record<string, unknown> = {}) => ({
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
  byPattern: { [RESIDENTIAL]: { factor: 2 }, constant: { factor: 0 } },
  ...overrides,
});

const parse = (value: unknown) => demandAdjustmentsSchema.safeParse(value);

describe("demandAdjustmentsSchema", () => {
  it("accepts adjustments with default and pattern factors", () => {
    expect(
      parse({ adjustments: [aMaxDay()], activeId: "max-day" }).success,
    ).toBe(true);
  });

  it("accepts Base active with no adjustments", () => {
    expect(parse({ adjustments: [], activeId: "base" }).success).toBe(true);
  });

  it("accepts an adjustment without factors", () => {
    const bare = { id: "bare", version: "bare-v1", label: "Bare" };

    expect(parse({ adjustments: [bare], activeId: "bare" }).success).toBe(true);
  });

  it("accepts negative and zero factors", () => {
    const adjustment = aMaxDay({
      defaultFactor: -1,
      byPattern: { [RESIDENTIAL]: { factor: 0 } },
    });

    expect(
      parse({ adjustments: [adjustment], activeId: "max-day" }).success,
    ).toBe(true);
  });

  it("rejects a factor that is not a finite number", () => {
    const adjustment = aMaxDay({ defaultFactor: Infinity });

    expect(
      parse({ adjustments: [adjustment], activeId: "max-day" }).success,
    ).toBe(false);
  });

  it("rejects a pattern key that is neither a pattern id nor constant", () => {
    const adjustment = aMaxDay({ byPattern: { residential: { factor: 2 } } });

    expect(
      parse({ adjustments: [adjustment], activeId: "max-day" }).success,
    ).toBe(false);
  });

  it("rejects an adjustment without a version", () => {
    const adjustment = aMaxDay({ version: undefined });

    expect(
      parse({ adjustments: [adjustment], activeId: "max-day" }).success,
    ).toBe(false);
  });

  it("rejects a missing active id", () => {
    expect(parse({ adjustments: [aMaxDay()] }).success).toBe(false);
  });
});
