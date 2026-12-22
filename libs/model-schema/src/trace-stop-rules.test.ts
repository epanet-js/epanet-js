import { describe, expect, it } from "vitest";

import { stopRuleSchema } from "./trace-stop-rules";

const acceptsRules = (rules: unknown[]) =>
  rules.every((rule) => stopRuleSchema.safeParse(rule).success);

describe("stopRuleSchema", () => {
  it("rejects a rule for any asset type without conditions", () => {
    expect(acceptsRules([{ assetTypes: null, conditions: [] }])).toBe(false);
  });

  it("rejects a valve kind condition unless the rule is for valves only", () => {
    const valveKind = { field: "valveKind", op: "is", values: ["prv"] };

    expect(
      acceptsRules([{ assetTypes: ["valve"], conditions: [valveKind] }]),
    ).toBe(true);
    expect(
      acceptsRules([
        { assetTypes: ["pipe", "valve"], conditions: [valveKind] },
      ]),
    ).toBe(false);
    expect(acceptsRules([{ assetTypes: null, conditions: [valveKind] }])).toBe(
      false,
    );
  });

  it("accepts only the statuses the rule's link types can have", () => {
    const status = (values: string[]) => ({
      field: "initialStatus",
      op: "is",
      values,
    });

    expect(
      acceptsRules([
        { assetTypes: ["pipe", "valve"], conditions: [status(["cv"])] },
      ]),
    ).toBe(true);
    expect(
      acceptsRules([
        { assetTypes: ["pipe"], conditions: [status(["active"])] },
      ]),
    ).toBe(false);
    expect(
      acceptsRules([
        { assetTypes: ["junction"], conditions: [status(["open"])] },
      ]),
    ).toBe(false);
  });

  it("rejects a diameter condition on asset types without a diameter", () => {
    const diameter = { field: "diameter", op: "between", min: 300, max: null };

    expect(
      acceptsRules([{ assetTypes: ["pipe", "valve"], conditions: [diameter] }]),
    ).toBe(true);
    expect(
      acceptsRules([{ assetTypes: ["pump"], conditions: [diameter] }]),
    ).toBe(false);
  });

  it("rejects a custom attribute condition unless the rule has one asset type", () => {
    const custom = {
      field: "custom",
      attributeId: "custom-7",
      op: "is",
      values: ["Boundary meter"],
    };

    expect(acceptsRules([{ assetTypes: ["pipe"], conditions: [custom] }])).toBe(
      true,
    );
    expect(
      acceptsRules([{ assetTypes: ["pipe", "valve"], conditions: [custom] }]),
    ).toBe(false);
  });

  it("rejects the polygon condition on rules that include nodes", () => {
    const polygon = { field: "crossesPolygon", op: "is", value: true };

    expect(
      acceptsRules([{ assetTypes: ["pipe"], conditions: [polygon] }]),
    ).toBe(true);
    expect(
      acceptsRules([
        { assetTypes: ["junction", "pipe"], conditions: [polygon] },
      ]),
    ).toBe(false);
  });

  it("accepts an asset condition on a rule for any asset type", () => {
    expect(
      acceptsRules([
        {
          assetTypes: null,
          conditions: [{ field: "asset", op: "is", assetIds: [10, 11] }],
        },
      ]),
    ).toBe(true);
  });

  it("rejects a range without bounds or with its bounds reversed", () => {
    const range = (min: number | null, max: number | null) => [
      {
        assetTypes: ["pipe"],
        conditions: [{ field: "diameter", op: "between", min, max }],
      },
    ];

    expect(acceptsRules(range(100, 300))).toBe(true);
    expect(acceptsRules(range(null, 300))).toBe(true);
    expect(acceptsRules(range(null, null))).toBe(false);
    expect(acceptsRules(range(300, 100))).toBe(false);
  });
});
