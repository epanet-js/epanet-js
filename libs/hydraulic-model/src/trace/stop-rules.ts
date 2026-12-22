import type {
  PipeStatus,
  PumpStatus,
  ValveKind,
  ValveStatus,
} from "@epanet-js/model-schema";
import type { AssetId } from "../asset-types/base-asset";
import type { AssetType } from "../asset-types/types";
import type { CustomAttributeId } from "../custom-attributes/definition";

export type StopRuleLinkStatus = PipeStatus | PumpStatus | ValveStatus;

type Bounds = { min: number | null; max: number | null };

export type StopCondition =
  | { field: "valveKind"; op: "is" | "isNot"; values: ValveKind[] }
  | {
      field: "initialStatus";
      op: "is" | "isNot";
      values: StopRuleLinkStatus[];
    }
  | ({ field: "diameter"; op: "between" } & Bounds)
  | { field: "asset"; op: "is" | "isNot"; assetIds: AssetId[] }
  | { field: "crossesPolygon"; op: "is"; value: boolean }
  | {
      field: "custom";
      attributeId: CustomAttributeId;
      op: "is" | "isNot";
      values: string[];
    }
  | ({
      field: "custom";
      attributeId: CustomAttributeId;
      op: "between";
    } & Bounds)
  | {
      field: "custom";
      attributeId: CustomAttributeId;
      op: "isEmpty" | "isNotEmpty";
    };

export type StopRule = {
  assetTypes: AssetType[] | null;
  conditions: StopCondition[];
};

export const stopRuleAssetIds = (rules: readonly StopRule[]): AssetId[] => {
  const ids: AssetId[] = [];
  for (const rule of rules) {
    for (const condition of rule.conditions) {
      if (condition.field === "asset") ids.push(...condition.assetIds);
    }
  }
  return ids;
};
