import { z } from "zod";
import { intCell } from "./cells";
import { stopRuleSchema } from "./trace-stop-rules";

export const zoneDefinitionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("trace"),
    seeds: z.array(intCell),
    stopRules: z.array(stopRuleSchema),
  }),
]);

export type ZoneDefinitionData = z.infer<typeof zoneDefinitionSchema>;
