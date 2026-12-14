import { localizeDecimal } from "@epanet-js/i18n";
import type { HydraulicModel } from "src/hydraulic-model";
import type { ScriptTargets, ScriptTargetType } from "src/lib/scripting";
import { USelection, type Sel } from "src/selection";

const NOUNS: Record<ScriptTargetType, [one: string, many: string]> = {
  junction: ["junction", "junctions"],
  reservoir: ["reservoir", "reservoirs"],
  tank: ["tank", "tanks"],
  pipe: ["pipe", "pipes"],
  pump: ["pump", "pumps"],
  valve: ["valve", "valves"],
  customerPoint: ["customer point", "customer points"],
};

export const targetsIn = (selection: Sel): ScriptTargets => ({
  assetIds: [...USelection.getAssetIds(selection)],
  customerPointIds: [...USelection.getCustomerPointIds(selection)],
});

export const matchingTargets = (
  { assetIds, customerPointIds }: ScriptTargets,
  types: ScriptTargetType[],
  model: HydraulicModel,
): ScriptTargets | null => {
  const matching = {
    assetIds: assetIds.filter((id) => {
      const asset = model.assets.get(id);
      return asset !== undefined && types.includes(asset.type);
    }),
    customerPointIds: types.includes("customerPoint")
      ? customerPointIds.filter((id) => model.customerPoints.has(id))
      : [],
  };
  return matching.assetIds.length + matching.customerPointIds.length > 0
    ? matching
    : null;
};

export const describeTargets = (
  { assetIds, customerPointIds }: ScriptTargets,
  model: HydraulicModel,
): string => {
  const counts = new Map<ScriptTargetType, number>();
  for (const id of assetIds) {
    const type = model.assets.get(id)?.type;
    if (type) counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  if (customerPointIds.length > 0) {
    counts.set("customerPoint", customerPointIds.length);
  }
  return [...counts]
    .map(([type, count]) => {
      const [one, many] = NOUNS[type];
      return `${localizeDecimal(count)} ${count === 1 ? one : many}`;
    })
    .join(", ");
};

export const describeTypes = (types: ScriptTargetType[]): string => {
  const names = types.map((type) => NOUNS[type][1]);
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
};
