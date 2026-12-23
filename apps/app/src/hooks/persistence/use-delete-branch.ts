import { useCallback } from "react";
import { useAtomCallback } from "jotai/utils";
import type { Getter, Setter } from "jotai";
import { branchStateAtom } from "src/state/branch-state";
import { runLocationOf } from "src/state/simulation-runs";
import { deleteUnreferencedRuns } from "src/simulation/stored-runs";
import { useSwitchBranch } from "./use-switch-branch";

export const useDeleteBranch = () => {
  const { switchBranch } = useSwitchBranch();

  const deleteBranch = useAtomCallback(
    useCallback(
      (
        get: Getter,
        set: Setter,
        branchId: string,
        switchToId: string | null,
      ) => {
        if (switchToId) {
          switchBranch(switchToId);
        }

        const branchStates = new Map(get(branchStateAtom));
        const deleted = branchStates.get(branchId);
        branchStates.delete(branchId);
        set(branchStateAtom, branchStates);

        if (!deleted) return;
        void deleteUnreferencedRuns(branchStates.values(), [
          runLocationOf(deleted.simulation),
          ...Array.from(
            deleted.simulationRuns.values(),
            (run) => run.runLocation,
          ),
        ]);
      },
      [switchBranch],
    ),
  );

  return { deleteBranch };
};
