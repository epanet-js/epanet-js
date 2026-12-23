import { atom } from "jotai";
import {
  simulationStepAtom,
  type SimulationFinished,
  type SimulationState,
} from "src/state/simulation";
import { simulationDerivedAtom } from "src/state/derived-branch-state";
import { branchStateAtom } from "src/state/branch-state";
import { worktreeAtom } from "src/state/scenarios";
import { type SimulationRuns, withoutLostRun } from "src/state/simulation-runs";

// All writes land in one batch so simulationResultsAsyncDerivedAtom never
// recomputes against the incoming step paired with the outgoing reader, which
// would read from a run directory that is about to be deleted.
export const commitSimulationResultAtom = atom(
  null,
  (
    get,
    set,
    {
      branchId,
      simulation,
      simulationRuns,
    }: {
      branchId: string;
      simulation: SimulationState;
      simulationRuns: SimulationRuns;
    },
  ) => {
    const branchStates = get(branchStateAtom);
    const branch = branchStates.get(branchId);
    if (!branch) return;
    set(
      branchStateAtom,
      new Map(branchStates).set(branchId, {
        ...branch,
        simulation,
        simulationRuns,
      }),
    );
    if (get(worktreeAtom).activeBranchId === branchId) {
      set(simulationStepAtom, 0);
    }
  },
);

export const showStoredSimulationAtom = atom(
  null,
  (get, set, simulation: SimulationFinished) => {
    set(simulationDerivedAtom, simulation);
    const timestepCount = simulation.epsResultsReader?.timestepCount ?? 0;
    set(
      simulationStepAtom,
      timestepCount < 1
        ? null
        : Math.min(get(simulationStepAtom) ?? 0, timestepCount - 1),
    );
  },
);

export const forgetLostRunAtom = atom(
  null,
  (get, set, runId: string): { wasShown: boolean } => {
    const branchStates = get(branchStateAtom);
    const next = withoutLostRun(branchStates, runId);
    const hasChanged = [...next].some(
      ([branchId, state]) => branchStates.get(branchId) !== state,
    );
    if (hasChanged) set(branchStateAtom, next);
    const activeBranchId = get(worktreeAtom).activeBranchId;
    const wasShown =
      next.get(activeBranchId)?.simulation !==
      branchStates.get(activeBranchId)?.simulation;
    if (wasShown) set(simulationStepAtom, null);
    return { wasShown };
  },
);

export const setTimestepAtom = atom(null, (get, set, timestepIndex: number) => {
  const simDerived = get(simulationDerivedAtom);
  const epsReader =
    "epsResultsReader" in simDerived ? simDerived.epsResultsReader : undefined;
  if (!epsReader || epsReader.timestepCount < 1) {
    set(simulationStepAtom, null);
    return;
  }

  const newTimeStep = Math.max(
    0,
    Math.min(timestepIndex, epsReader.timestepCount - 1),
  );
  set(simulationStepAtom, newTimeStep);
});
