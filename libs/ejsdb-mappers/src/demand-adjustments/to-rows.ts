import {
  demandAdjustmentsSchema,
  type DemandAdjustmentsData,
} from "@epanet-js/ejsdb";

export const serializeDemandAdjustments = (
  demandAdjustments: DemandAdjustmentsData,
): string => {
  const result = demandAdjustmentsSchema.safeParse(demandAdjustments);
  if (!result.success) {
    throw new Error(
      `Demand adjustments: data does not match schema — ${result.error.message}`,
    );
  }
  return JSON.stringify(result.data);
};
