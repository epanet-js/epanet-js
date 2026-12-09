import { demandAdjustmentsSchema } from "@epanet-js/ejsdb";
import type {
  DemandAdjustment,
  PatternRules,
} from "@epanet-js/hydraulic-model";

export const buildDemandAdjustments = (
  data: string | null,
): DemandAdjustment[] | undefined => {
  if (data === null) return undefined;

  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch (error) {
    throw new Error("Demand adjustments: data is not valid JSON", {
      cause: error,
    });
  }

  const result = demandAdjustmentsSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Demand adjustments: data does not match schema — ${result.error.message}`,
    );
  }

  return result.data.map(
    ({ id, version, label, defaultFactor, byPattern }) => ({
      id,
      version,
      label,
      ...(defaultFactor !== undefined && { defaultFactor }),
      ...(byPattern !== undefined && { byPattern: byPattern as PatternRules }),
    }),
  );
};
