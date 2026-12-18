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
    expect(parse([aMaxDay()]).success).toBe(true);
  });

  it("accepts no adjustments", () => {
    expect(parse([]).success).toBe(true);
  });

  it("accepts an adjustment without factors", () => {
    const bare = { id: "bare", version: "bare-v1", label: "Bare" };

    expect(parse([bare]).success).toBe(true);
  });

  it("accepts negative and zero factors", () => {
    const adjustment = aMaxDay({
      defaultFactor: -1,
      byPattern: { [RESIDENTIAL]: { factor: 0 } },
    });

    expect(parse([adjustment]).success).toBe(true);
  });

  it("accepts a rule that swaps to another pattern or to constant", () => {
    const adjustment = aMaxDay({
      byPattern: {
        [RESIDENTIAL]: { factor: 2, swapTo: 7 },
        constant: { swapTo: RESIDENTIAL },
        7: { swapTo: "constant" },
      },
    });

    const result = parse([adjustment]);

    expect(result.success && result.data[0].byPattern).toEqual(
      adjustment.byPattern,
    );
  });

  it("rejects a swap target that is neither a pattern id nor constant", () => {
    const byName = aMaxDay({ byPattern: { [RESIDENTIAL]: { swapTo: "7" } } });
    const fractional = aMaxDay({
      byPattern: { [RESIDENTIAL]: { swapTo: 1.5 } },
    });

    expect(parse([byName]).success).toBe(false);
    expect(parse([fractional]).success).toBe(false);
  });

  it("rejects a factor that is not a finite number", () => {
    const adjustment = aMaxDay({ defaultFactor: Infinity });

    expect(parse([adjustment]).success).toBe(false);
  });

  it("rejects a pattern key that is neither a pattern id nor constant", () => {
    const adjustment = aMaxDay({ byPattern: { residential: { factor: 2 } } });

    expect(parse([adjustment]).success).toBe(false);
  });

  it("rejects an adjustment without a version", () => {
    const adjustment = aMaxDay({ version: undefined });

    expect(parse([adjustment]).success).toBe(false);
  });

  it("rejects anything but a list", () => {
    expect(parse({ adjustments: [] }).success).toBe(false);
  });
});
