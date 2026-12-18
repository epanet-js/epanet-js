import { z } from "zod";

const finiteNumber = z.number().finite();

const patternKeySchema = z.string().regex(/^(constant|\d+)$/);

const swapTargetSchema = z.union([
  z.literal("constant"),
  z.number().int().nonnegative(),
]);

const patternRuleSchema = z.object({
  factor: finiteNumber.optional(),
  swapTo: swapTargetSchema.optional(),
});

const demandAdjustmentSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1),
  label: z.string(),
  defaultFactor: finiteNumber.optional(),
  byPattern: z.record(patternKeySchema, patternRuleSchema).optional(),
});

export const demandAdjustmentsSchema = z.array(demandAdjustmentSchema);

export type DemandAdjustmentsData = z.infer<typeof demandAdjustmentsSchema>;
