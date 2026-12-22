export const scriptingFeatures = [
  "parameters",
  "demandAdjustmentEdits",
] as const;

export type ScriptingFeature = (typeof scriptingFeatures)[number];

export const isScriptingFeature = (value: unknown): value is ScriptingFeature =>
  scriptingFeatures.includes(value as ScriptingFeature);

export const featuresOf = (values: readonly unknown[]): ScriptingFeature[] =>
  scriptingFeatures.filter((feature) => values.includes(feature));

export type FeatureScope = {
  addedBy?: ScriptingFeature;
  replacedBy?: ScriptingFeature;
};

export const isShownWith =
  (features: readonly ScriptingFeature[]) =>
  ({ addedBy, replacedBy }: FeatureScope): boolean =>
    (addedBy === undefined || features.includes(addedBy)) &&
    (replacedBy === undefined || !features.includes(replacedBy));
