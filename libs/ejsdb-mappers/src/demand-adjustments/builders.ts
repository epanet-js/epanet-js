import {
  demandAdjustmentsSchema,
  type DemandAdjustmentsData,
} from "@epanet-js/ejsdb";

export const buildDemandAdjustmentsData = (
  data: string | null,
): DemandAdjustmentsData | null => {
  if (data === null) return null;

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
  return result.data;
};
