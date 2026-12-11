import type { ScriptingFeature } from "@epanet-js/scripting-docs";

const featuresPrefixOf = (features: readonly ScriptingFeature[]): string =>
  features.length > 0 ? `/candidates/${features.join(",")}` : "";

export const scriptingApiPathOf = (
  features: readonly ScriptingFeature[],
): string => `${featuresPrefixOf(features)}/scripting-api`;

export const llmsPathOf = (features: readonly ScriptingFeature[]): string =>
  `${featuresPrefixOf(features)}/llms.txt`;
