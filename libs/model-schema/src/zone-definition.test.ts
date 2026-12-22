import { describe, expect, it } from "vitest";

import { zoneDefinitionSchema } from "./zone-definition";

const withRules = (stopRules: unknown[]) => ({
  kind: "trace",
  seeds: [1, 2],
  stopRules,
});

const accepts = (stopRules: unknown[]) =>
  zoneDefinitionSchema.safeParse(withRules(stopRules)).success;

describe("zoneDefinitionSchema", () => {
  it("accepts the default stop rules", () => {
    expect(
      accepts([
        { assetTypes: ["tank", "reservoir"], conditions: [] },
        { assetTypes: ["pump"], conditions: [] },
        {
          assetTypes: ["valve"],
          conditions: [{ field: "valveKind", op: "isNot", values: ["tcv"] }],
        },
        {
          assetTypes: ["pipe", "valve"],
          conditions: [
            { field: "initialStatus", op: "is", values: ["closed"] },
          ],
        },
        {
          assetTypes: null,
          conditions: [{ field: "crossesPolygon", op: "is", value: true }],
        },
      ]),
    ).toBe(true);
  });

  it("rejects a definition kind it does not know", () => {
    expect(
      zoneDefinitionSchema.safeParse({ kind: "assetIds", assetIds: [1] })
        .success,
    ).toBe(false);
  });

  it("rejects a definition holding a rule that does not fit its asset types", () => {
    expect(
      accepts([
        {
          assetTypes: ["pipe"],
          conditions: [{ field: "valveKind", op: "is", values: ["prv"] }],
        },
      ]),
    ).toBe(false);
  });
});
