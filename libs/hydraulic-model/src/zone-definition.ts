import type { AssetId } from "./asset-types/base-asset";
import { stopRuleAssetIds, type StopRule } from "./trace/stop-rules";

export type ZoneDefinition = {
  kind: "trace";
  seeds: AssetId[];
  stopRules: StopRule[];
};

export const referencedAssetIds = (definition: ZoneDefinition): AssetId[] => [
  ...definition.seeds,
  ...stopRuleAssetIds(definition.stopRules),
];
