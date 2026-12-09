import type { NetworkData, PumpData, ReservoirData } from "../network-data";
import {
  HydraulicModel,
  PatternId,
  PatternType,
  LabelManager,
} from "@epanet-js/hydraulic-model";
import { IdGenerator } from "@epanet-js/id-generator";
import { resolveLabel } from "./context";

type PatternContext = {
  idGenerator: IdGenerator;
  labelManager: LabelManager;
  labelMaxLength?: number;
};

export const addPatterns = (
  hydraulicModel: HydraulicModel,
  { patterns, reservoirs, pumps }: NetworkData,
  { idGenerator, labelManager, labelMaxLength }: PatternContext,
): Map<string, PatternId> => {
  const typeByRef = patternTypesByRef(reservoirs, pumps);
  const patternIdByRef = new Map<string, PatternId>();

  for (const patternData of patterns) {
    const id = idGenerator.newId();
    const stated = resolveLabel(
      labelManager,
      patternData,
      "pattern",
      labelMaxLength,
    );
    if (stated !== undefined) labelManager.register(stated, "pattern", id);

    hydraulicModel.patterns.set(id, {
      id,
      label: stated ?? labelManager.generateFor("pattern", id),
      type: typeByRef.get(patternData.ref) ?? "demand",
      multipliers: patternData.multipliers,
    });
    patternIdByRef.set(patternData.ref, id);
  }

  return patternIdByRef;
};

const patternTypesByRef = (
  reservoirs: ReservoirData[],
  pumps: PumpData[],
): Map<string, PatternType> => {
  const types = new Map<string, PatternType>();

  for (const { headPatternRef } of reservoirs) {
    if (headPatternRef !== undefined)
      types.set(headPatternRef, "reservoirHead");
  }
  for (const { speedPatternRef } of pumps) {
    if (speedPatternRef !== undefined) types.set(speedPatternRef, "pumpSpeed");
  }

  return types;
};
