import type { RuleData } from "../network-data";
import { buildModel } from "./build-model";
import {
  aCatalogue,
  aPump,
  aTank,
  aJunction,
  aNetwork,
  getByLabel,
} from "./__helpers__/network-data";

describe("build rules from network data", () => {
  it("builds a rule as an EPANET rule that refers to its assets", () => {
    const { hydraulicModel, issues } = buildModel(
      aRuleNetwork([
        {
          name: "FILL",
          priority: 2,
          premises: [
            {
              subject: "node",
              node: { kind: "tank", ref: "2" },
              quantity: "level",
              operator: "<=",
              value: 7.95,
            },
            { subject: "clockTime", operator: ">", value: 27000 },
            {
              subject: "linkStatus",
              link: { kind: "pump", ref: "10" },
              status: "closed",
            },
          ],
          actions: [{ link: { kind: "pump", ref: "10" }, status: "open" }],
        },
      ]),
      { projections: aCatalogue() },
    );

    const tank = getByLabel(hydraulicModel.assets, "T1")!;
    const pump = getByLabel(hydraulicModel.assets, "P1")!;
    expect(issues).toEqual([]);
    expect(hydraulicModel.rawControls.rules).toEqual([
      {
        ruleId: "FILL",
        template: [
          "RULE {{id}}",
          "IF NODE {{0}} LEVEL <= 7.95",
          "AND SYSTEM CLOCKTIME > 7:30",
          "AND LINK {{1}} STATUS IS CLOSED",
          "THEN LINK {{2}} STATUS IS OPEN",
          "PRIORITY 2",
        ].join("\n"),
        assetReferences: [
          { assetId: tank.id, isActionTarget: false },
          { assetId: pump.id, isActionTarget: false },
          { assetId: pump.id, isActionTarget: true },
        ],
      },
    ]);
  });

  it("builds a rule on link flow and on time since the start of the run", () => {
    const { hydraulicModel } = buildModel(
      aRuleNetwork([
        {
          name: "STOP",
          premises: [
            {
              subject: "linkFlow",
              link: { kind: "pump", ref: "10" },
              operator: "!=",
              value: 5,
            },
            { subject: "elapsedTime", operator: ">=", value: 3600 },
          ],
          actions: [{ link: { kind: "pump", ref: "10" }, status: "closed" }],
        },
      ]),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.rawControls.rules[0].template).toEqual(
      [
        "RULE {{id}}",
        "IF LINK {{0}} FLOW <> 5",
        "AND SYSTEM TIME >= 1:00",
        "THEN LINK {{1}} STATUS IS CLOSED",
      ].join("\n"),
    );
  });

  it("builds a rule with no premises as a rule that always applies", () => {
    const { hydraulicModel } = buildModel(
      aRuleNetwork([aRuleSettingThePump("ALWAYS")]),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.rawControls.rules[0].template).toEqual(
      "RULE {{id}}\nIF SYSTEM TIME >= 0\nTHEN LINK {{0}} SETTING IS 0.8",
    );
  });

  it("gives two rules with the same name different ids", () => {
    const rule = aRuleSettingThePump("ALWAYS ON");

    const { hydraulicModel } = buildModel(aRuleNetwork([rule, rule]), {
      projections: aCatalogue(),
    });

    expect(
      hydraulicModel.rawControls.rules.map(({ ruleId }) => ruleId),
    ).toEqual(["ALWAYS_ON", "ALWAYS_ON_2"]);
  });

  it("shortens a rule name longer than 31 characters", () => {
    const { hydraulicModel } = buildModel(
      aRuleNetwork([aRuleSettingThePump("R".repeat(40))]),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.rawControls.rules[0].ruleId).toEqual("R".repeat(31));
  });

  it("skips a rule and reports it when one of its assets is not in the model", () => {
    const { hydraulicModel, issues } = buildModel(
      aRuleNetwork([
        {
          name: "LOST",
          premises: [
            {
              subject: "node",
              node: { kind: "tank", ref: "missing" },
              quantity: "level",
              operator: "<",
              value: 1,
            },
          ],
          actions: [{ link: { kind: "pump", ref: "10" }, status: "closed" }],
        },
      ]),
      { projections: aCatalogue() },
    );

    expect(hydraulicModel.rawControls.rules).toEqual([]);
    expect(issues).toEqual([
      expect.objectContaining({
        code: "controlScriptUnsupported",
        ref: "10",
        label: "P1",
      }),
    ]);
  });

  const aRuleNetwork = (rules: RuleData[]) =>
    aNetwork({
      junctions: [aJunction({ ref: "1", label: "J1", coordinates: [0, 0] })],
      tanks: [aTank({ ref: "2", label: "T1", coordinates: [1, 0] })],
      pumps: [
        aPump({ ref: "10", label: "P1", startNodeRef: "1", endNodeRef: "2" }),
      ],
      rules,
      units: { level: "m" },
    });

  const aRuleSettingThePump = (name: string): RuleData => ({
    name,
    premises: [],
    actions: [{ link: { kind: "pump", ref: "10" }, setting: 0.8 }],
  });
});
