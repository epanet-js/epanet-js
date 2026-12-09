import type { CustomAttributeValues, NetworkData } from "../network-data";
import {
  CustomAttribute,
  CustomAttributeAssetType,
  CustomAttributesDefinition,
  buildCustomAttributeId,
  emptyCustomAttributesDefinition,
  setAttributes,
  type CustomAttributeId,
  type CustomAttributeType,
} from "@epanet-js/hydraulic-model";

export type AttributeValue = string | number;

export type CustomAttributePlan = Map<
  string,
  { id: CustomAttributeId; type: CustomAttributeType }
>;

export const resolveCustomAttributeValues = (
  record: { customAttributes?: CustomAttributeValues },
  attributes: CustomAttributePlan,
): Map<CustomAttributeId, AttributeValue> => {
  const values = new Map<CustomAttributeId, AttributeValue>();
  for (const [ref, raw] of Object.entries(record.customAttributes ?? {})) {
    const attribute = attributes.get(ref);
    if (!attribute) continue;

    const value = convert(raw, attribute.type);
    if (value !== null) values.set(attribute.id, value);
  }
  return values;
};

const convert = (
  value: AttributeValue,
  type: CustomAttributeType,
): AttributeValue | null => {
  if (type === "text") return String(value);
  if (typeof value === "number") return value;

  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

export type CustomAttributeIds = Map<
  CustomAttributeAssetType,
  CustomAttributePlan
>;

const customAttributeAssetTypes: CustomAttributeAssetType[] = [
  "junction",
  "reservoir",
  "tank",
  "pipe",
  "pump",
  "valve",
  "customerPoint",
  "zone",
];

export const planCustomAttributes = (
  network: NetworkData,
): { definition: CustomAttributesDefinition; ids: CustomAttributeIds } => {
  const carriedByType = new Map<CustomAttributeAssetType, Set<string>>(
    customAttributeAssetTypes.map((type) => [type, new Set<string>()]),
  );

  const collect = (
    type: CustomAttributeAssetType,
    records: { customAttributes?: CustomAttributeValues }[],
  ) => {
    const carried = carriedByType.get(type) as Set<string>;
    for (const record of records) {
      for (const ref of Object.keys(record.customAttributes ?? {})) {
        carried.add(ref);
      }
    }
  };

  collect("junction", network.junctions);
  collect("reservoir", network.reservoirs);
  collect("tank", network.tanks);
  collect("pipe", network.pipes);
  collect("pump", network.pumps);
  collect("valve", network.valves);
  collect("customerPoint", network.customerPoints);
  collect("zone", network.zones);

  let definition = emptyCustomAttributesDefinition();
  const ids: CustomAttributeIds = new Map();
  let seed = 1;

  for (const type of customAttributeAssetTypes) {
    const carried = carriedByType.get(type) as Set<string>;
    const attributes: CustomAttribute[] = [];
    const plan: CustomAttributePlan = new Map();

    for (const { ref, name, type: valueType } of network.customAttributes) {
      if (!carried.has(ref)) continue;

      const id = buildCustomAttributeId(seed++);
      plan.set(ref, { id, type: valueType });
      attributes.push({ id, label: name, type: valueType });
    }

    ids.set(type, plan);
    if (attributes.length > 0) {
      definition = setAttributes(definition, type, attributes);
    }
  }

  return { definition, ids };
};

export const resolveCustomAttributes = (
  values: CustomAttributeValues | undefined,
  plan: CustomAttributePlan | undefined,
): Record<string, string | number> | undefined => {
  if (values === undefined || plan === undefined) return undefined;

  return Object.fromEntries(
    resolveCustomAttributeValues({ customAttributes: values }, plan),
  );
};
