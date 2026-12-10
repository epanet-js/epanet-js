import { useCallback } from "react";
import { useSetAtom } from "jotai";
import type { Getter, Setter } from "jotai";
import { useAtomCallback } from "jotai/utils";
import { nanoid } from "nanoid";
import {
  type DemandAdjustments,
  areDemandAdjustmentListsEqual,
} from "@epanet-js/hydraulic-model";
import {
  serializeDemandAdjustments,
  setActiveDemandAdjustmentId,
  setDemandAdjustments,
} from "src/lib/db";
import { captureError } from "src/infra/error-tracking";
import { writeQueue } from "src/lib/persistence/write-queue";
import { demandAdjustmentsDerivedAtom } from "src/state/derived-branch-state";
import { dialogAtom } from "src/state/dialog";
import { projectDataVersionAtom } from "src/state/project-revision";
import { worktreeAtom } from "src/state/scenarios";
import { getBranchStore } from "src/lib/branching";
import { useWriteFailureHandler } from "src/hooks/persistence/use-write-failure-handler";

export const useDemandAdjustmentsTransaction = () => {
  const setDialog = useSetAtom(dialogAtom);
  const onWriteFailure = useWriteFailureHandler();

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
      [setDialog, onWriteFailure],
    ),
  );

  return { transact };
};
