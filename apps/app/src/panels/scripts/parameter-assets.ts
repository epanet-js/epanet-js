import { localizeDecimal } from "@epanet-js/i18n";
import type { SelectorOption } from "@epanet-js/ui-kit";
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

const ASSET_KEY = "asset";
const CUSTOMER_POINT_KEY = "customerPoint";

export const singleTargetKey = ({
  assetIds: [assetId],
  customerPointIds: [customerPointId],
}: ScriptTargets): string =>
  assetId !== undefined
    ? `${ASSET_KEY}:${assetId}`
    : `${CUSTOMER_POINT_KEY}:${customerPointId}`;

export const singleTargetFrom = (key: string): ScriptTargets => {
  const [kind, id] = key.split(":");
  return kind === ASSET_KEY
    ? { assetIds: [Number(id)], customerPointIds: [] }
    : { assetIds: [], customerPointIds: [Number(id)] };
};

export const singleTargetOptions = (
  types: ScriptTargetType[],
  model: HydraulicModel,
): SelectorOption<string>[] => {
  const options: SelectorOption<string>[] = [];
  const addOption = (value: string, label: string, type: ScriptTargetType) =>
    options.push(
      types.length > 1
        ? { value, label, description: NOUNS[type][0] }
        : { value, label },
    );
  for (const { id, label, type } of model.assets.values()) {
    if (types.includes(type)) addOption(`${ASSET_KEY}:${id}`, label, type);
  }
  if (types.includes("customerPoint")) {
    for (const { id, label } of model.customerPoints.values()) {
      addOption(`${CUSTOMER_POINT_KEY}:${id}`, label, "customerPoint");
    }
  }
  return options;
};

export const labelOfSingle = (
  { assetIds: [assetId], customerPointIds: [customerPointId] }: ScriptTargets,
  model: HydraulicModel,
): string =>
  (model.assets.get(assetId) ?? model.customerPoints.get(customerPointId))
    ?.label ?? "";

export const countOf = ({ assetIds, customerPointIds }: ScriptTargets) =>
  assetIds.length + customerPointIds.length;
