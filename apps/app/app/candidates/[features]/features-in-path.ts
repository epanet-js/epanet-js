import { featuresOf, type ScriptingFeature } from "@epanet-js/scripting-docs";

export const featuresInPath = (segment: string): ScriptingFeature[] =>
  featuresOf(decodeURIComponent(segment).split(","));
