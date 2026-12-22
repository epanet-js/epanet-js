import type { DemandAdjustmentId } from "@epanet-js/hydraulic-model";
import type {
  SimulationFinished,
  SimulationRunLocation,
  SimulationState,
} from "src/state/simulation";

export type StoredSimulationRun = Omit<
  SimulationFinished,
  "epsResultsReader" | "runLocation"
> & { runLocation: SimulationRunLocation };

export type SimulationRuns = ReadonlyMap<
  DemandAdjustmentId,
  StoredSimulationRun
>;

export const emptySimulationRuns = (): SimulationRuns => new Map();

export type SimulationHolder = {
  simulation: SimulationState | null;
  simulationRuns: SimulationRuns;
};

export const storedRunOf = (
  result: SimulationFinished,
): StoredSimulationRun | undefined => {
  const {
    status,
    report,
    modelVersion,
    settingsVersion,
    demandAdjustmentVersion,
    runLocation,
  } = result;
  if (!runLocation) return undefined;
  return {
    status,
    report,
    modelVersion,
    settingsVersion,
    demandAdjustmentVersion,
    runLocation,
  };
};

export const runLocationOf = (
  simulation: SimulationState | null | undefined,
): SimulationRunLocation | undefined =>
  simulation && "runLocation" in simulation
    ? simulation.runLocation
    : undefined;
