import { useCallback } from "react";
import { useSetAtom } from "jotai";
import { useAtomCallback } from "jotai/utils";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustmentId,
  isDemandAdjustmentAvailable,
  buildUpdatedDemandAdjustments,
} from "@epanet-js/hydraulic-model";
import { useUserTracking } from "src/infra/user-tracking";
import { dialogAtom } from "src/state/dialog";
import { demandAdjustmentsDerivedAtom } from "src/state/derived-branch-state";
import { worktreeAtom } from "src/state/scenarios";
import { useDemandAdjustmentsTransaction } from "src/hooks/persistence/use-demand-adjustments-transaction";

export const useShowDemandAdjustments = () => {
  const setDialog = useSetAtom(dialogAtom);
  const userTracking = useUserTracking();
  return useCallback(
    ({ source }: { source: "footer" }) => {
      userTracking.capture({ name: "demandAdjustments.opened", source });
      setDialog({ type: "demandAdjustments" });
    },
    [setDialog, userTracking],
  );
};

export const useSwitchDemandAdjustment = () => {
  const userTracking = useUserTracking();
  const { transact } = useDemandAdjustmentsTransaction();
  return useAtomCallback(
    useCallback(
      (get, _set, id: DemandAdjustmentId) => {
        const demandAdjustments = get(demandAdjustmentsDerivedAtom);
        if (demandAdjustments.activeId === id) return;
        if (!isDemandAdjustmentAvailable(demandAdjustments, id)) return;
        const worktree = get(worktreeAtom);
        userTracking.capture({
          name: "demandAdjustment.switched",
          toBase: id === BASE_DEMAND_ADJUSTMENT_ID,
          adjustmentsCount: demandAdjustments.adjustments.length,
          isMain: worktree.activeBranchId === worktree.mainId,
        });
        transact({ ...demandAdjustments, activeId: id });
      },
      [userTracking, transact],
    ),
  );
};

export const useSaveDemandAdjustments = () => {
  const { transact } = useDemandAdjustmentsTransaction();
  return useAtomCallback(
    useCallback(
      (get, _set, adjustments: DemandAdjustment[]) =>
        transact(
          buildUpdatedDemandAdjustments(
            get(demandAdjustmentsDerivedAtom),
            adjustments,
          ),
        ),
      [transact],
    ),
  );
};
