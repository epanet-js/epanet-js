import { useCallback } from "react";
import { useAtomCallback } from "jotai/utils";
import type { Getter, Setter } from "jotai";
import type { EPSResultsReader } from "src/simulation";
import { branchStateAtom } from "src/state/branch-state";
import type { SimulationState } from "src/state/simulation";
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

        const reader = deleted && readerOf(deleted.simulation);
        if (!reader) return;
        const isShared = Array.from(branchStates.values()).some(
          (state) => readerOf(state.simulation) === reader,
        );
        if (!isShared) void reader.dispose().catch(() => {});
      },
      [switchBranch],
    ),
  );

  return { deleteBranch };
};

const readerOf = (
  simulation: SimulationState | null,
): EPSResultsReader | undefined =>
  simulation && "epsResultsReader" in simulation
    ? simulation.epsResultsReader
    : undefined;
