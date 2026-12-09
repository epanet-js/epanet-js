import { z } from "zod";

const finiteNumber = z.number().finite();

const patternKeySchema = z.string().regex(/^(constant|\d+)$/);

const patternRuleSchema = z.object({
  factor: finiteNumber.optional(),
});

const demandAdjustmentSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1),
  label: z.string(),
  defaultFactor: finiteNumber.optional(),
  byPattern: z.record(patternKeySchema, patternRuleSchema).optional(),
});

export const demandAdjustmentsSchema = z.object({
  adjustments: z.array(demandAdjustmentSchema),
  activeId: z.string().min(1),
});

export type DemandAdjustmentsData = z.infer<typeof demandAdjustmentsSchema>;
