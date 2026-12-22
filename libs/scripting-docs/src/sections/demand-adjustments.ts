import { memberOf, propertyOf } from "../members";
import type { SectionDef } from "../types";

const network = memberOf("Network");
const adjustment = memberOf("DemandAdjustment");
const adjustmentProperty = propertyOf("DemandAdjustment");

const PATTERN_RULE_SUMMARY =
  "What the adjustment does to the demands that use one pattern: the factor that multiplies them and the pattern they run on.";

const PATTERN_RULE_DESCRIPTION =
  "`pattern` is the pattern's label, or `null` for demands with no pattern. `factor` is the rule's own factor, or the adjustment's `defaultFactor` when the rule sets none. `appliedPattern` is the label of the pattern those demands run on, or `null` for no pattern; it equals `pattern` when the rule replaces nothing, so `appliedPattern !== pattern` tells a replacement. The rule is found by the pattern the model stores, so a rule for the applied pattern does not apply on top. `adjustedDemands` returns these demands on `appliedPattern`.";

const FOUND_BY_LABEL =
  "The label matches whatever its case and surrounding spaces.";

export const SECTION: SectionDef = {
  id: "demand-adjustments",
  title: "Demand adjustments",
  intro:
    "A demand adjustment scales the base demands for a run, and can move them to another pattern, without changing them. Each scenario has its own adjustments, and at most one is active; with none active, runs use the base demands as they are.",
  types: [
    {
      name: "PatternRule",
      replacedBy: "demandAdjustmentEdits",
      definition: `interface PatternRule {
  pattern: string | null;
  factor: number;
  appliedPattern: string | null;
}`,
      summary: PATTERN_RULE_SUMMARY,
      description: PATTERN_RULE_DESCRIPTION,
    },
    {
      name: "PatternRule",
      addedBy: "demandAdjustmentEdits",
      definition: `interface PatternRule {
  pattern: string | null;
  factor: number;
  appliedPattern: string | null;
  isFactorSet: boolean;
}`,
      summary: PATTERN_RULE_SUMMARY,
      description: `${PATTERN_RULE_DESCRIPTION} \`factor\` and \`appliedPattern\` are what the rule does, not what it sets: \`isFactorSet\` is \`true\` when the rule sets a factor of its own, and \`false\` when \`factor\` is the \`defaultFactor\` it follows.`,
    },
  ],
  members: [
    network({
      name: "demandAdjustments",
      signature: "readonly demandAdjustments: DemandAdjustment[]",
      summary:
        "The demand adjustments of the scenario the script runs in, in the order the app lists them.",
    }),
    network({
      name: "getDemandAdjustment",
      addedBy: "demandAdjustmentEdits",
      signature: "getDemandAdjustment(label: string): DemandAdjustment | null",
      summary: "One demand adjustment by label, or `null`.",
      description: FOUND_BY_LABEL,
    }),
    network({
      name: "activeDemandAdjustment",
      signature: "readonly activeDemandAdjustment: string | null",
      summary:
        "The label of the demand adjustment runs use, or `null` when none is active and runs use the base demands as they are.",
      description:
        "`network.simulate()`, `network.toInp()` and `adjustedDemands` apply it.",
    }),
    network({
      name: "setActiveDemandAdjustment",
      signature: "setActiveDemandAdjustment(label: string | null): void",
      summary:
        "Makes the demand adjustment with this label the active one, or `null` to run with the base demands as they are.",
      description: `${FOUND_BY_LABEL} It takes effect at once for \`network.activeDemandAdjustment\`, \`adjustedDemands\`, \`network.simulate()\` and \`network.toInp()\`, and \`network.results\` reads as stale while it comes from another adjustment. The app switches to the same adjustment when the script ends; it does not if the script's changes are not applied, a simulation is playing, the user moved to another scenario, or the adjustment was deleted meanwhile.`,
      throws: [
        "`TypeError` when `label` is neither `null` nor the label of one of `network.demandAdjustments`.",
      ],
      examples: [
        {
          code: `network.setActiveDemandAdjustment("Max day");
const maxDay = await network.simulate();
network.setActiveDemandAdjustment(null);
const base = await network.simulate();`,
        },
      ],
    }),
    adjustmentProperty(
      "label",
      "string",
      "The adjustment's label, unique among the adjustments whatever its case and surrounding spaces.",
    ),
    adjustmentProperty(
      "defaultFactor",
      "number",
      "The factor that multiplies every demand whose pattern rule sets no factor of its own, or that has no rule. `1` when the adjustment sets none.",
    ),
    adjustmentProperty(
      "patternRules",
      "PatternRule[]",
      "The rules that set a factor or a replacement pattern for the demands on one pattern.",
    ),
    network({
      name: "addDemandAdjustment",
      addedBy: "demandAdjustmentEdits",
      signature: `addDemandAdjustment(adjustment: {
  /** unique among the adjustments, whatever its case and surrounding spaces */
  label: string;
  /** left out, it is 1 */
  defaultFactor?: number;
}): DemandAdjustment`,
      summary:
        "Adds a demand adjustment to the scenario and returns it. It is not made active.",
      description:
        "It reads straight away through `demandAdjustments` and `getDemandAdjustment`. Give it pattern rules with `setPatternRule`, and make it active with `network.setActiveDemandAdjustment`. It reaches the scenario when the script ends, with the other changes.",
      throws: [
        "`TypeError` when `label` is empty or another adjustment has it, `defaultFactor` is not a number, or `adjustment` has another field.",
      ],
      examples: [
        {
          code: `const peak = network.addDemandAdjustment({ label: "Peak 2030", defaultFactor: 1.4 });
peak.setPatternRule(null, { factor: 1.8 });
network.setActiveDemandAdjustment(peak.label);
const results = await network.simulate();`,
        },
      ],
    }),
    adjustment({
      name: "set",
      addedBy: "demandAdjustmentEdits",
      signature: `set(changes: {
  /** unique among the adjustments, whatever its case and surrounding spaces */
  label?: string;
  defaultFactor?: number;
}): void`,
      summary:
        "Changes the adjustment's label or default factor. What `changes` leaves out keeps its value.",
      description:
        "The adjustment reads its new values straight away, and stays active if it was. A new `defaultFactor` moves every rule that follows it, and leaves rules with a factor of their own as they are. Pattern rules are changed one at a time with `setPatternRule`.",
      throws: [
        "`TypeError` when the new label is empty or another adjustment has it, `defaultFactor` is not a number, or `changes` has another field.",
      ],
      examples: [
        {
          code: `const adjustment = network.demandAdjustments[0];
adjustment.set({ defaultFactor: adjustment.defaultFactor * 1.1 });`,
        },
      ],
    }),
    adjustment({
      name: "setPatternRule",
      addedBy: "demandAdjustmentEdits",
      signature: `setPatternRule(pattern: string | null, changes: {
  /** null: the rule follows defaultFactor */
  factor?: number | null;
  /** the label of a demand pattern, or null for no pattern; pattern itself removes the replacement */
  appliedPattern?: string | null;
}): void`,
      summary:
        "Sets the rule for the demands on `pattern`, or with no pattern for `null`. What `changes` leaves out keeps its setting.",
      description:
        "`pattern` is a demand pattern's label, ignoring case: the rule matches demands by the pattern the model stores. A rule that does not exist yet starts from the fallbacks, so setting only `appliedPattern` leaves its factor following `defaultFactor`. A `factor` equal to `defaultFactor` is not kept as the rule's own: the rule follows `defaultFactor` from then on, as it does after `factor: null`. Setting `appliedPattern` to the rule's own pattern removes the replacement. A rule left with no factor and no replacement is removed.",
      throws: [
        "`TypeError` when `pattern` or `appliedPattern` is not a demand pattern's label or `null`, `factor` is not a number or `null`, or `changes` has another field.",
      ],
      examples: [
        {
          code: `const adjustment = network.demandAdjustments[0];
network.addPattern({ label: "SUMMER", type: "demand", multipliers: [1.1, 1.3] });
adjustment.setPatternRule(null, { factor: 0.5, appliedPattern: "SUMMER" });`,
        },
      ],
    }),
    adjustment({
      name: "deletePatternRule",
      addedBy: "demandAdjustmentEdits",
      signature: "deletePatternRule(pattern: string | null): void",
      summary:
        "Removes the rule for the demands on `pattern`, or with no pattern for `null`, so they follow `defaultFactor` on their own pattern.",
      description: "Removing a rule the adjustment does not have does nothing.",
      throws: [
        "`TypeError` when `pattern` is not a demand pattern's label or `null`.",
      ],
    }),
    network({
      name: "deleteDemandAdjustment",
      addedBy: "demandAdjustmentEdits",
      signature: "deleteDemandAdjustment(label: string): void",
      summary: "Deletes the demand adjustment with this label.",
      description: `${FOUND_BY_LABEL} Deleting the active adjustment leaves none active, so runs use the base demands as they are. Its label is free again straight away. The deletion reaches the scenario when the script ends, with the other changes.`,
      throws: [
        "`TypeError` when `label` is not a string, or no adjustment has it.",
      ],
    }),
  ],
};
