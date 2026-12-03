import {
  Rule,
  ValidationIssues,
  modelAttributesValidationSteps,
} from "@epanet-js/network-review";
import { HydraulicModel } from "src/hydraulic-model";
import { runSteps } from "src/infra/yield-to-main";

export {
  validateAsset,
  countValidationIssues,
} from "@epanet-js/network-review";

export const validateModelAttributes = (
  model: HydraulicModel,
  options: { rules?: Rule[]; signal?: AbortSignal } = {},
): Promise<ValidationIssues> => {
  const { rules, signal } = options;
  return runSteps(modelAttributesValidationSteps(model, { rules }), signal);
};
