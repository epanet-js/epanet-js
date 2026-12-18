import { memberOf } from "../members";
import type { SectionDef } from "../types";

const network = memberOf("Network");

export const SECTION: SectionDef = {
  id: "demand-adjustments",
  title: "Demand adjustments",
  intro: (features) =>
    `A demand adjustment ${
      features.includes("demandPatternSwap")
        ? "scales the base demands for a run, and can move them to another pattern, without changing them"
        : "scales the base demands for a run without changing them"
    }. Each scenario has its own adjustments, and at most one is active; with none active, runs use the base demands as they are.`,
  types: [
    {
      name: "DemandAdjustment",
      definition: `interface DemandAdjustment {
  label: string;
  defaultFactor: number;
  patternRules: PatternRule[];
}`,
      summary:
        "A named adjustment that runs apply to the base demands without changing them.",
      description:
        "`label` is unique among the adjustments. `defaultFactor` multiplies every demand that no `patternRules` entry covers.",
    },
    {
      name: "PatternRule",
      replacedBy: "demandPatternSwap",
      definition: `interface PatternRule {
  pattern: string | null;
  factor: number;
}`,
      summary:
        "The factor for the demands that use one pattern, instead of the adjustment's `defaultFactor`.",
      description:
        "`pattern` is the pattern's label, or `null` for demands with no pattern.",
    },
    {
      name: "PatternRule",
      addedBy: "demandPatternSwap",
      definition: `interface PatternRule {
  pattern: string | null;
  factor: number;
  appliedPattern: string | null;
}`,
      summary:
        "What the adjustment does to the demands that use one pattern: the factor that multiplies them and the pattern they run on.",
      description:
        "`pattern` is the pattern's label, or `null` for demands with no pattern. `factor` is the rule's own factor, or the adjustment's `defaultFactor` when the rule sets none. `appliedPattern` is the label of the pattern those demands run on, or `null` for no pattern; it equals `pattern` when the rule replaces nothing, so `appliedPattern !== pattern` tells a replacement. The rule is found by the pattern the model stores, so a rule for the applied pattern does not apply on top. `adjustedDemands` returns these demands on `appliedPattern`.",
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
      description:
        "The label matches whatever its case and surrounding spaces. It takes effect at once for `network.activeDemandAdjustment`, `adjustedDemands`, `network.simulate()` and `network.toInp()`, and `network.results` reads as stale while it comes from another adjustment. The app switches to the same adjustment when the script ends; it does not if the script's changes are not applied, a simulation is playing, the user moved to another scenario, or the adjustment was deleted meanwhile.",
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
  ],
};
