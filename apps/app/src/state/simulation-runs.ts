import type { DemandAdjustmentId } from "@epanet-js/hydraulic-model";
import {
  type SimulationFinished,
  type SimulationRunLocation,
  type SimulationState,
  initialSimulationState,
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

export const storedRunsNotShown = (
  holders: Iterable<SimulationHolder>,
): SimulationRunLocation[] => {
  const branches = [...holders];
  const shown = new Set(
    branches.flatMap(({ simulation }) => {
      const location = runLocationOf(simulation);
      return location ? [location.runId] : [];
    }),
  );
  const notShown = new Map<string, SimulationRunLocation>();
  for (const { simulationRuns } of branches) {
    for (const { runLocation } of simulationRuns.values()) {
      if (!shown.has(runLocation.runId)) {
        notShown.set(runLocation.runId, runLocation);
      }
    }
  }
  return [...notShown.values()];
};

export const withoutStoredRuns = <T extends SimulationHolder>(
  branchStates: ReadonlyMap<string, T>,
  runIds: ReadonlySet<string>,
): Map<string, T> => {
  const remaining = new Map(branchStates);
  for (const [branchId, state] of branchStates) {
    const kept = [...state.simulationRuns].filter(
      ([, run]) => !runIds.has(run.runLocation.runId),
    );
    if (kept.length !== state.simulationRuns.size) {
      remaining.set(branchId, { ...state, simulationRuns: new Map(kept) });
    }
  }
  return remaining;
};

export const withoutLostRun = <T extends SimulationHolder>(
  branchStates: ReadonlyMap<string, T>,
  runId: string,
): Map<string, T> => {
  const next = withoutStoredRuns(branchStates, new Set([runId]));
  for (const [branchId, state] of next) {
    if (state.simulation?.status === "running") continue;
    if (runLocationOf(state.simulation)?.runId !== runId) continue;
    next.set(branchId, { ...state, simulation: initialSimulationState });
  }
  return next;
};
