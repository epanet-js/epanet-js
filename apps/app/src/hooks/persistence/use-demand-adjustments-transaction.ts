import { useCallback } from "react";
import { useSetAtom } from "jotai";
import type { Getter, Setter } from "jotai";
import { useAtomCallback } from "jotai/utils";
import { nanoid } from "nanoid";
import {
  type DemandAdjustmentId,
  type DemandAdjustments,
  BASE_DEMAND_ADJUSTMENT_ID,
  activeDemandAdjustment,
  areDemandAdjustmentListsEqual,
} from "@epanet-js/hydraulic-model";
import {
  serializeDemandAdjustments,
  setActiveDemandAdjustmentId,
  setDemandAdjustments,
} from "src/lib/db";
import { captureError } from "src/infra/error-tracking";
import { writeQueue } from "src/lib/persistence/write-queue";
import { branchStateAtom } from "src/state/branch-state";
import {
  demandAdjustmentsDerivedAtom,
  simulationDerivedAtom,
  simulationRunsDerivedAtom,
  simulationSettingsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import {
  type SimulationFinished,
  isSimulationOutdated,
} from "src/state/simulation";
import {
  type StoredSimulationRun,
  runLocationOf,
} from "src/state/simulation-runs";
import {
  deleteUnreferencedRuns,
  forgetLostRun,
  openStoredRun,
} from "src/simulation/stored-runs";
import { useNotifyResultsLost } from "src/hooks/use-notify-results-lost";
import { handleError } from "src/infra/errors";
import { opfsUnavailableErrors } from "src/infra/storage";
import { showStoredSimulationAtom } from "src/state/simulation-step";
import { clearUnavailableQualityGraphsAtom } from "src/state/quick-graph";
import { dialogAtom } from "src/state/dialog";
import { projectDataVersionAtom } from "src/state/project-revision";
import { worktreeAtom } from "src/state/scenarios";
import { getBranchStore } from "src/lib/branching";
import { useWriteFailureHandler } from "src/hooks/persistence/use-write-failure-handler";

export const useDemandAdjustmentsTransaction = () => {
  const setDialog = useSetAtom(dialogAtom);
  const onWriteFailure = useWriteFailureHandler();
  const notifyResultsLost = useNotifyResultsLost();

  const transact = useAtomCallback(
    useCallback(
      (get: Getter, set: Setter, next: DemandAdjustments): boolean => {
        const current = get(demandAdjustmentsDerivedAtom);
        const adjustmentsChanged = !areDemandAdjustmentListsEqual(
          current.adjustments,
          next.adjustments,
        );
        const activeChanged = current.activeId !== next.activeId;
        if (!adjustmentsChanged && !activeChanged) return true;

        let data: string | undefined;
        try {
          data = adjustmentsChanged
            ? serializeDemandAdjustments(next.adjustments)
            : undefined;
        } catch (error) {
          captureError(
            error instanceof Error ? error : new Error(String(error)),
          );
          setDialog({ type: "changeNotApplied" });
          return false;
        }

        set(demandAdjustmentsDerivedAtom, next);
        set(projectDataVersionAtom, nanoid());
        followSimulationRuns(get, set, next, activeChanged, notifyResultsLost);

        const worktree = get(worktreeAtom);
        const branchId = worktree.activeBranchId;
        const isMain = branchId === worktree.mainId;

        if (data !== undefined) {
          const definitions = data;
          writeQueue.enqueue(
            () =>
              isMain
                ? setDemandAdjustments(definitions)
                : getBranchStore().recordDemandAdjustments(
                    branchId,
                    definitions,
                  ),
            onWriteFailure,
          );
        }
        if (activeChanged) {
          const activeId = next.activeId;
          writeQueue.enqueue(
            () =>
              isMain
                ? setActiveDemandAdjustmentId(activeId)
                : getBranchStore().recordActiveDemandAdjustmentId(
                    branchId,
                    activeId,
                  ),
            onWriteFailure,
          );
        }

        return true;
      },
      [setDialog, onWriteFailure, notifyResultsLost],
    ),
  );

  return { transact };
};

const followSimulationRuns = (
  get: Getter,
  set: Setter,
  next: DemandAdjustments,
  activeChanged: boolean,
  notifyResultsLost: () => void,
) => {
  const runs = get(simulationRunsDerivedAtom);
  const adjustmentIds = new Set([
    BASE_DEMAND_ADJUSTMENT_ID,
    ...next.adjustments.map(({ id }) => id),
  ]);
  const deletedRuns = [...runs].filter(([id]) => !adjustmentIds.has(id));
  if (deletedRuns.length > 0) {
    set(
      simulationRunsDerivedAtom,
      new Map([...runs].filter(([id]) => adjustmentIds.has(id))),
    );
    void deleteUnreferencedRuns(
      get(branchStateAtom).values(),
      deletedRuns.map(([, run]) => run.runLocation),
    );
  }

  const stored = runs.get(next.activeId);
  const shownRunId = runLocationOf(get(simulationDerivedAtom))?.runId;
  if (
    activeChanged &&
    stored &&
    stored.runLocation.runId !== shownRunId &&
    isShowableOnActiveBranch(get, stored, next)
  ) {
    void showStoredRun(get, set, stored, next.activeId, notifyResultsLost);
  }
};

const isShowableOnActiveBranch = (
  get: Getter,
  stored: StoredSimulationRun,
  next: DemandAdjustments,
): boolean => {
  const isOwnRun =
    stored.runLocation.scenarioKey === get(worktreeAtom).activeBranchId;
  if (isOwnRun) return true;
  return !isSimulationOutdated(stored, {
    modelVersion: get(stagingModelDerivedAtom).version,
    settingsVersion: get(simulationSettingsDerivedAtom).version,
    demandAdjustmentVersion: activeDemandAdjustment(next)?.version,
  });
};

const showStoredRun = async (
  get: Getter,
  set: Setter,
  stored: StoredSimulationRun,
  adjustmentId: DemandAdjustmentId,
  notifyResultsLost: () => void,
) => {
  const branchId = get(worktreeAtom).activeBranchId;
  let opening: { opened: SimulationFinished; isMissing: boolean };
  try {
    opening = await openStoredRun(stored, () => {
      if (forgetLostRun(get, set, stored.runLocation).wasShown) {
        notifyResultsLost();
      }
    });
  } catch (error) {
    handleError(error, {
      as: "Opening a stored simulation run failed",
      warn: opfsUnavailableErrors,
      onUnexpected: "capture",
    });
    return;
  }

  const displayed = get(simulationDerivedAtom);
  const isStillWanted =
    get(worktreeAtom).activeBranchId === branchId &&
    get(demandAdjustmentsDerivedAtom).activeId === adjustmentId &&
    get(simulationRunsDerivedAtom).get(adjustmentId) === stored &&
    displayed.status !== "running";

  const { opened, isMissing } = opening;
  if (isMissing) {
    forgetLostRun(get, set, stored.runLocation);
    if (isStillWanted) notifyResultsLost();
    return;
  }

  const hasResults = (opened.epsResultsReader?.timestepCount ?? 0) > 0;
  if (!isStillWanted || !hasResults) return;

  set(
    clearUnavailableQualityGraphsAtom,
    opened.epsResultsReader?.qualityType ?? "none",
  );
  set(showStoredSimulationAtom, opened);
  void deleteUnreferencedRuns(get(branchStateAtom).values(), [
    runLocationOf(displayed),
  ]);
};
