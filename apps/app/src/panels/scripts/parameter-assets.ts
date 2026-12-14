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
  return countOf(matching) > 0 ? matching : null;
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

const anyOf = (names: string[]): string =>
  names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;

export const describeTypes = (types: ScriptTargetType[]): string =>
  anyOf(types.map((type) => NOUNS[type][1]));

export const describeOneOf = (types: ScriptTargetType[]): string =>
  `a ${anyOf(types.map((type) => NOUNS[type][0]))}`;

export const describeSingle = (
  { assetIds: [assetId], customerPointIds: [customerPointId] }: ScriptTargets,
  model: HydraulicModel,
): string => {
  const asset = model.assets.get(assetId);
  if (asset) return `${asset.label} (${NOUNS[asset.type][0]})`;
  const customerPoint = model.customerPoints.get(customerPointId);
  return customerPoint
    ? `${customerPoint.label} (${NOUNS.customerPoint[0]})`
    : "";
};

export const countOf = ({ assetIds, customerPointIds }: ScriptTargets) =>
  assetIds.length + customerPointIds.length;
