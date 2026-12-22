import { useMemo } from "react";
import {
  featuresOf,
  scriptingFeatures,
  type ScriptingFeature,
} from "@epanet-js/scripting-docs";
import { useEnabledFeatureFlags } from "src/hooks/use-feature-flags";
import { llmsPathOf, scriptingApiPathOf } from "src/lib/scripting-docs-links";

const FEATURE_FLAGS: Record<ScriptingFeature, string> = {
  parameters: "FLAG_SCRIPT_PARAMETERS",
  demandAdjustmentEdits: "FLAG_DEMAND_ADJUSTMENT_SCRIPT_EDITS",
};

export type ScriptingDocsLinks = {
  features: ScriptingFeature[];
  apiPath: string;
  llmsPath: string;
};

export const useScriptingDocs = (): ScriptingDocsLinks => {
  const enabledFlags = useEnabledFeatureFlags();
  const key = scriptingFeatures
    .filter((feature) => enabledFlags.includes(FEATURE_FLAGS[feature]))
    .join(",");
  return useMemo(() => {
    const features = featuresOf(key.split(","));
    return {
      features,
      apiPath: scriptingApiPathOf(features),
      llmsPath: llmsPathOf(features),
    };
  }, [key]);
};
