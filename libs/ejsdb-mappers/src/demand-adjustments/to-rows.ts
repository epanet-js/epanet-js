import { demandAdjustmentsSchema } from "@epanet-js/ejsdb";
import type { DemandAdjustment, PatternRule } from "@epanet-js/hydraulic-model";

export const serializeDemandAdjustments = (
  adjustments: DemandAdjustment[],
): string => {
  const result = demandAdjustmentsSchema.safeParse(
    adjustments.map(({ id, version, label, defaultFactor, byPattern }) => ({
      id,
      version,
      label,
      ...(defaultFactor !== undefined && { defaultFactor }),
      ...(byPattern !== undefined && {
        byPattern: Object.fromEntries(
          Object.entries(byPattern).filter(
            (entry): entry is [string, PatternRule] => entry[1] !== undefined,
          ),
        ),
      }),
    })),
  );
  if (!result.success) {
    throw new Error(
      `Demand adjustments: data does not match schema — ${result.error.message}`,
    );
  }
  return JSON.stringify(result.data);
};
