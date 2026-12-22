import { z } from "zod";
import { intCell, numberCell } from "./cells";
import { pipeStatuses, pumpStatuses, valveKinds, valveStatuses } from "./enums";

export const stopRuleAssetTypes = [
  "junction",
  "tank",
  "reservoir",
  "pipe",
  "pump",
  "valve",
] as const;

export type StopRuleAssetType = (typeof stopRuleAssetTypes)[number];

const linkStatusesByType = {
  pipe: pipeStatuses,
  pump: pumpStatuses,
  valve: valveStatuses,
} as const;

type StopRuleLinkType = keyof typeof linkStatusesByType;

const isLinkType = (type: StopRuleAssetType): type is StopRuleLinkType =>
  type in linkStatusesByType;

const valueOps = z.enum(["is", "isNot"]);
const emptinessOps = z.enum(["isEmpty", "isNotEmpty"]);
const attributeId = z.string().min(1);
const bounds = {
  min: numberCell.nullable(),
  max: numberCell.nullable(),
};

const stopConditionSchema = z.union([
  z.object({
    field: z.literal("valveKind"),
    op: valueOps,
    values: z.array(z.enum(valveKinds)).min(1),
  }),
  z.object({
    field: z.literal("initialStatus"),
    op: valueOps,
    values: z
      .array(
        z.union([
          z.enum(pipeStatuses),
          z.enum(pumpStatuses),
          z.enum(valveStatuses),
        ]),
      )
      .min(1),
  }),
  z.object({
    field: z.literal("diameter"),
    op: z.literal("between"),
    ...bounds,
  }),
  z.object({
    field: z.literal("asset"),
    op: valueOps,
    assetIds: z.array(intCell).min(1),
  }),
  z.object({
    field: z.literal("crossesPolygon"),
    op: z.literal("is"),
    value: z.boolean(),
  }),
  z.object({
    field: z.literal("custom"),
    attributeId,
    op: valueOps,
    values: z.array(z.string()).min(1),
  }),
  z.object({
    field: z.literal("custom"),
    attributeId,
    op: z.literal("between"),
    ...bounds,
  }),
  z.object({
    field: z.literal("custom"),
    attributeId,
    op: emptinessOps,
  }),
]);

type StopConditionData = z.infer<typeof stopConditionSchema>;
type AssetTypes = readonly StopRuleAssetType[] | null;

const onlyOf = (
  types: AssetTypes,
  allowed: readonly StopRuleAssetType[],
): boolean => types !== null && types.every((type) => allowed.includes(type));

const statusesOf = (types: AssetTypes): ReadonlySet<string> =>
  new Set(
    (types ?? [])
      .filter(isLinkType)
      .flatMap((type) => linkStatusesByType[type] as readonly string[]),
  );

const conditionFitsTypes = (
  condition: StopConditionData,
  types: AssetTypes,
): boolean => {
  switch (condition.field) {
    case "valveKind":
      return onlyOf(types, ["valve"]);
    case "initialStatus": {
      if (!onlyOf(types, ["pipe", "pump", "valve"])) return false;
      const allowed = statusesOf(types);
      return condition.values.every((value) => allowed.has(value));
    }
    case "diameter":
      return onlyOf(types, ["pipe", "valve"]);
    case "asset":
      return true;
    case "crossesPolygon":
      return types === null || onlyOf(types, ["pipe", "pump", "valve"]);
    case "custom":
      return types !== null && types.length === 1;
  }
};

const hasValidBounds = (condition: StopConditionData): boolean => {
  if (condition.op !== "between") return true;
  const { min, max } = condition;
  if (min === null && max === null) return false;
  return min === null || max === null || min <= max;
};

export const stopRuleSchema = z
  .object({
    assetTypes: z.array(z.enum(stopRuleAssetTypes)).min(1).nullable(),
    conditions: z.array(stopConditionSchema),
  })
  .superRefine((rule, ctx) => {
    if (rule.assetTypes === null && rule.conditions.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A rule for any asset type needs at least one condition",
      });
    }
    rule.conditions.forEach((condition, index) => {
      if (!conditionFitsTypes(condition, rule.assetTypes)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["conditions", index],
          message: `The ${condition.field} condition does not apply to the rule's asset types`,
        });
      }
      if (!hasValidBounds(condition)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["conditions", index],
          message:
            "A range needs a bound, and its minimum cannot exceed its maximum",
        });
      }
    });
  });
