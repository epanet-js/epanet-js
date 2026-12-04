import { describe, expect, it } from "vitest";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { DemandAdjustment } from "@epanet-js/hydraulic-model";
import type { TranslateFn } from "src/hooks/use-translate";
import {
  assetAccessor,
  buildAssetModelRows,
  isAssetComputedKey,
  type AssetRow,
} from "./data";

const translate = ((key: string) => key) as TranslateFn;

const ctxFor = (model: ReturnType<typeof buildModel>) => ({
  model,
  simulation: null,
  translate,
});

function buildModel() {
  return HydraulicModelBuilder.with()
    .aJunction(1, { label: "J1", elevation: 25 })
    .aJunction(2, { label: "J2", elevation: 30 })
    .aJunctionDemand(1, [{ baseDemand: 10 }])
    .aPipe(3, { label: "P1", startNodeId: 1, endNodeId: 2 })
    .build();
}

describe("isAssetComputedKey", () => {
  it("treats sim_* and known computed columns as computed", () => {
    expect(isAssetComputedKey("junction", "baseDemand")).toBe(true);
    expect(isAssetComputedKey("junction", "sim_pressure")).toBe(true);
    expect(isAssetComputedKey("pipe", "startNode")).toBe(true);
  });

  it("treats direct attributes as not computed", () => {
    expect(isAssetComputedKey("junction", "elevation")).toBe(false);
    expect(isAssetComputedKey("junction", "label")).toBe(false);
    expect(isAssetComputedKey("pipe", "diameter")).toBe(false);
  });
});

describe("buildAssetModelRows", () => {
  it("returns the model objects (with id) filtered by type", () => {
    const model = buildModel();
    const rows = buildAssetModelRows("junction", model);
    expect(rows.map((r) => r.id)).toEqual([1, 2]);
    // Direct attributes resolve straight off the model object (getters), which
    // is what accessorKey reads.
    expect((rows[0] as unknown as { elevation: number }).elevation).toBe(25);
  });

  it("narrows to the given ids, keeping model order", () => {
    const model = buildModel();

    const rows = buildAssetModelRows("junction", model, new Set([2]));

    expect(rows.map((r) => r.id)).toEqual([2]);
  });

  it("ignores ids of a different type", () => {
    const model = buildModel();

    const rows = buildAssetModelRows("junction", model, new Set([1, 999]));

    expect(rows.map((r) => r.id)).toEqual([1]);
  });
});

describe("assetAccessor (computed columns)", () => {
  it("computes junction demand columns from the model", () => {
    const model = buildModel();
    const ctx = ctxFor(model);
    const row = { id: 1 } as AssetRow;

    expect(assetAccessor("junction", "baseDemand", ctx)(row)).toBe(10);
    expect(assetAccessor("junction", "demandsCount", ctx)(row)).toBe(1);
    expect(assetAccessor("junction", "patternId", ctx)(row)).toBeNull();
    expect(assetAccessor("junction", "avgDemand", ctx)(row)).toBe(10);
  });

  it("resolves pipe connection labels from the model", () => {
    const model = buildModel();
    const ctx = ctxFor(model);
    const row = { id: 3 } as AssetRow;

    expect(assetAccessor("pipe", "startNode", ctx)(row)).toBe("J1");
    expect(assetAccessor("pipe", "endNode", ctx)(row)).toBe("J2");
  });

  it("shows a valve target node label only for PRVs targeting an existing node", () => {
    const IDS = { J1: 1, J2: 2, P1: 3, V1: 4, V2: 5, V3: 6, MISSING: 99 };
    const model = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, { label: "J1" })
      .aJunction(IDS.J2, { label: "J2" })
      .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .aValve(IDS.V1, { kind: "prv", targetNodeId: IDS.J2 })
      .aValve(IDS.V2, { kind: "fcv", targetNodeId: IDS.J2 })
      .aValve(IDS.V3, { kind: "prv", targetNodeId: IDS.MISSING })
      .build();
    const targetOf = (id: number) =>
      assetAccessor("valve", "targetNodeId", ctxFor(model))({ id } as AssetRow);

    expect(targetOf(IDS.V1)).toBe("J2");
    expect(targetOf(IDS.V2)).toBeNull();
    expect(targetOf(IDS.V3)).toBe("");
  });

  it("returns null for sim_* columns when there is no simulation", () => {
    const model = buildModel();
    const ctx = ctxFor(model);
    const row = { id: 1 } as AssetRow;

    expect(assetAccessor("junction", "sim_pressure", ctx)(row)).toBeNull();
  });
});

describe("assetAccessor with a demand adjustment", () => {
  const J1 = 1;
  const J2 = 2;
  const P1 = 3;
  const CP1 = 4;
  const RESIDENTIAL = 1;

  const DOUBLE_RESIDENTIAL: DemandAdjustment = {
    id: "double-residential",
    version: "double-residential-v1",
    label: "Double residential",
    defaultFactor: 0.5,
    byPattern: { [RESIDENTIAL]: { factor: 2 } },
  };

  const buildDemandModel = () =>
    HydraulicModelBuilder.with()
      .aDemandPattern(RESIDENTIAL, "RESIDENTIAL", [1])
      .aJunction(J1, { label: "J1" })
      .aJunction(J2, { label: "J2" })
      .aJunctionDemand(J1, [
        { baseDemand: 10, patternId: RESIDENTIAL },
        { baseDemand: 4 },
      ])
      .aPipe(P1, { label: "P1", startNodeId: J1, endNodeId: J2 })
      .aCustomerPoint(CP1, {
        label: "CP1",
        connection: { pipeId: P1, junctionId: J1 },
      })
      .aCustomerPointDemand(CP1, [{ baseDemand: 6, patternId: RESIDENTIAL }])
      .build();

  const ctxWith = (demandAdjustment?: DemandAdjustment) => ({
    ...ctxFor(buildDemandModel()),
    demandAdjustment,
  });

  it("resolves the junction demand columns", () => {
    const ctx = ctxWith(DOUBLE_RESIDENTIAL);
    const row = { id: J1 } as AssetRow;

    expect(assetAccessor("junction", "baseDemand", ctx)(row)).toBe(20);
    expect(assetAccessor("junction", "avgDemand", ctx)(row)).toBe(22);
    expect(assetAccessor("junction", "avgCustomerDemand", ctx)(row)).toBe(12);
  });

  it("leaves the demand count and pattern unchanged", () => {
    const ctx = ctxWith(DOUBLE_RESIDENTIAL);
    const row = { id: J1 } as AssetRow;

    expect(assetAccessor("junction", "demandsCount", ctx)(row)).toBe(2);
    expect(assetAccessor("junction", "patternId", ctx)(row)).toBe(RESIDENTIAL);
  });

  it("resolves the pipe customer demand", () => {
    const ctx = ctxWith(DOUBLE_RESIDENTIAL);

    expect(
      assetAccessor("pipe", "customerDemand", ctx)({ id: P1 } as AssetRow),
    ).toBe(12);
  });

  it("returns the stored demands without an adjustment", () => {
    const ctx = ctxWith(undefined);
    const row = { id: J1 } as AssetRow;

    expect(assetAccessor("junction", "baseDemand", ctx)(row)).toBe(10);
    expect(assetAccessor("junction", "avgDemand", ctx)(row)).toBe(14);
    expect(assetAccessor("junction", "avgCustomerDemand", ctx)(row)).toBe(6);
  });
});
