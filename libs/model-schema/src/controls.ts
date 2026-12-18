import { z } from "zod";
import {
  pumpStatuses,
  valveStatuses,
  variableSpeedPumpQuantities,
} from "./enums";

const timedSettingStepSchema = z.object({
  time: z.number(),
  status: z.enum(pumpStatuses),
  setting: z.number(),
});

const timedSettingControlSchema = z.object({
  id: z.string(),
  type: z.literal("timed-setting"),
  linkId: z.number(),
  steps: z.array(timedSettingStepSchema),
});

const valveTimedSettingStepSchema = z.object({
  time: z.number(),
  status: z.enum(valveStatuses).optional(),
  setting: z.number(),
});

const valveTimedSettingControlSchema = z.object({
  id: z.string(),
  type: z.literal("valve-timed-setting"),
  linkId: z.number(),
  steps: z.array(valveTimedSettingStepSchema),
});

const levelSettingControlSchema = z.object({
  id: z.string(),
  type: z.literal("level-setting"),
  linkId: z.number(),
  tankId: z.number(),
  on: z.object({ level: z.number(), setting: z.number() }),
  off: z.object({ level: z.number() }),
});

const variableSpeedPumpSchedulePointSchema = z.object({
  time: z.number(),
  target: z.number(),
});

const variableSpeedPumpControlSchema = z.object({
  id: z.string(),
  type: z.literal("variable-speed-pump"),
  linkId: z.number(),
  quantity: z.enum(variableSpeedPumpQuantities),
  targetId: z.number(),
  target: z.number(),
  minSpeed: z.number(),
  maxSpeed: z.number(),
  laggedPumpIds: z.array(z.number()),
  schedule: z.array(variableSpeedPumpSchedulePointSchema),
  tankLevels: z
    .object({
      tankId: z.number(),
      offLevel: z.number(),
      onLevel: z.number(),
    })
    .optional(),
});

const flowModulatingValvePointSchema = z.object({
  flow: z.number(),
  pressure: z.number(),
});

const flowModulatingValveControlSchema = z.object({
  id: z.string(),
  type: z.literal("flow-modulating-valve"),
  linkId: z.number(),
  points: z.array(flowModulatingValvePointSchema),
  interpolate: z.boolean(),
  sensorLinkId: z.number(),
  controlNodeId: z.number(),
});

const levelOpeningControlSchema = z.object({
  id: z.string(),
  type: z.literal("level-opening"),
  linkId: z.number(),
  tankId: z.number(),
  level: z.object({ open: z.number(), close: z.number() }),
  continuous: z.boolean(),
});

export const controlSchema = z.discriminatedUnion("type", [
  timedSettingControlSchema,
  valveTimedSettingControlSchema,
  levelSettingControlSchema,
  variableSpeedPumpControlSchema,
  flowModulatingValveControlSchema,
  levelOpeningControlSchema,
]);

export const controlsSchema = z.array(controlSchema);
