import { atom } from "jotai";
import type { Getter, Setter } from "jotai";
import { unwrap } from "jotai/utils";
import {
  type HydraulicModel,
  initializeHydraulicModel,
} from "src/hydraulic-model";
import {
  isBranchLoaded,
  type BranchState,
  type UnloadedBranchState,
} from "src/state/branch-state";
import { SessionHistory } from "src/lib/persistence/session-history";
import { catchErrors } from "src/infra/errors";
import { captureWarning } from "src/infra/error-tracking";
import { USelection } from "src/selection";
import { branchStateAtom } from "src/state/branch-state";
import { selectionAtom } from "src/state/selection";
import { worktreeAtom } from "src/state/scenarios";
import {
  type SimulationState,
  initialSimulationState,
  simulationStepAtom,
} from "src/state/simulation";
import {
  type SimulationRuns,
  emptySimulationRuns,
} from "src/state/simulation-runs";
import type { ResultsReader } from "@epanet-js/simulation";
import {
  type SimulationSettings,
  defaultSimulationSettings,
} from "src/simulation/simulation-settings";
import {
  type DemandAdjustments,
  BASE_DEMAND_ADJUSTMENT_ID,
} from "@epanet-js/hydraulic-model";

export const emptyHydraulicModel = (): HydraulicModel =>
  initializeHydraulicModel({});

function getActiveBranchState(
  get: Getter,
): BranchState | UnloadedBranchState | undefined {
  const worktree = get(worktreeAtom);
  return get(branchStateAtom).get(worktree.activeBranchId);
}

function updateActiveBranchState(
  get: Getter,
  set: Setter,
  update: Partial<BranchState>,
): void {
  const worktree = get(worktreeAtom);
  const branchStates = get(branchStateAtom);
  const currentState = branchStates.get(worktree.activeBranchId);
  if (!currentState) {
    captureWarning("Branch state missing on active branch update", undefined, {
      branchState: {
        activeBranchId: worktree.activeBranchId,
        mainId: worktree.mainId,
        knownBranchIds: [...branchStates.keys()],
      },
    });
    return;
  }
  const updated = new Map(branchStates);
  updated.set(worktree.activeBranchId, { ...currentState, ...update });
  set(branchStateAtom, updated);
}

export const stagingModelDerivedAtom = atom(
  (get): HydraulicModel => {
    const state = getActiveBranchState(get);
    return state && isBranchLoaded(state)
      ? state.hydraulicModel
      : emptyHydraulicModel();
  },
  (get, set, value: HydraulicModel) => {
    updateActiveBranchState(get, set, {
      hydraulicModel: value,
      version: value.version,
    });
  },
);

export const baseModelDerivedAtom = atom((get): HydraulicModel => {
  const worktree = get(worktreeAtom);
  const mainState = get(branchStateAtom).get(worktree.mainId);
  return mainState && isBranchLoaded(mainState)
    ? mainState.hydraulicModel
    : emptyHydraulicModel();
});

export const baseSimulationSettingsDerivedAtom = atom(
  (get): SimulationSettings => {
    const worktree = get(worktreeAtom);
    return (
      get(branchStateAtom).get(worktree.mainId)?.simulationSettings ??
      defaultSimulationSettings
    );
  },
);

export const baseSimulationDerivedAtom = atom((get): SimulationState => {
  const worktree = get(worktreeAtom);
  const branchStates = get(branchStateAtom);
  return (
    branchStates.get(worktree.mainId)?.simulation ?? initialSimulationState
  );
});

export const sessionHistoryDerivedAtom = atom(
  (get): SessionHistory => {
    return getActiveBranchState(get)?.sessionHistory ?? new SessionHistory();
  },
  (get, set, value: SessionHistory) => {
    updateActiveBranchState(get, set, { sessionHistory: value });
  },
);

export const canUndoDerivedAtom = atom((get): boolean => {
  return get(sessionHistoryDerivedAtom).nextUndo() !== null;
});

export const canRedoDerivedAtom = atom((get): boolean => {
  return get(sessionHistoryDerivedAtom).nextRedo() !== null;
});

export const simulationDerivedAtom = atom(
  (get): SimulationState => {
    return getActiveBranchState(get)?.simulation ?? initialSimulationState;
  },
  (get, set, value: SimulationState) => {
    updateActiveBranchState(get, set, {
      simulation: value,
    });
  },
);

export const simulationRunsDerivedAtom = atom(
  (get): SimulationRuns =>
    getActiveBranchState(get)?.simulationRuns ?? emptySimulationRuns(),
  (get, set, value: SimulationRuns) => {
    updateActiveBranchState(get, set, { simulationRuns: value });
  },
);

const simulationResultsAsyncDerivedAtom = atom(
  async (get): Promise<ResultsReader | null> => {
    const simulationStep = get(simulationStepAtom);
    const simulationState = get(simulationDerivedAtom);
    if (
      simulationState.status !== "failure" &&
      "epsResultsReader" in simulationState &&
      simulationState.epsResultsReader &&
      simulationStep !== null
    ) {
      const results = await catchErrors(
        () =>
          simulationState.epsResultsReader!.getResultsForTimestep(
            simulationStep,
          ),
        {
          as: "simulationResults: failed to read results",
          onUnexpected: "warn",
        },
      );
      return results ?? null;
    }
    return null;
  },
);

export const simulationResultsDerivedAtom = unwrap(
  simulationResultsAsyncDerivedAtom,
  (prev) => prev ?? null,
);

export const simulationSettingsDerivedAtom = atom(
  (get): SimulationSettings => {
    return (
      getActiveBranchState(get)?.simulationSettings ?? defaultSimulationSettings
    );
  },
  (get, set, value: SimulationSettings) => {
    updateActiveBranchState(get, set, { simulationSettings: value });
  },
);

const noDemandAdjustments: DemandAdjustments = Object.freeze({
  adjustments: Object.freeze([]) as unknown as DemandAdjustments["adjustments"],
  activeId: BASE_DEMAND_ADJUSTMENT_ID,
});

const demandAdjustmentsOf = (
  state: BranchState | UnloadedBranchState | undefined,
): DemandAdjustments => state?.demandAdjustments ?? noDemandAdjustments;

export const baseDemandAdjustmentsDerivedAtom = atom(
  (get): DemandAdjustments => {
    const worktree = get(worktreeAtom);
    return demandAdjustmentsOf(get(branchStateAtom).get(worktree.mainId));
  },
);

export const demandAdjustmentsDerivedAtom = atom(
  (get): DemandAdjustments => demandAdjustmentsOf(getActiveBranchState(get)),
  (get, set, value: DemandAdjustments) => {
    updateActiveBranchState(get, set, { demandAdjustments: value });
  },
);

export const assetsDerivedAtom = atom((get) => {
  return get(stagingModelDerivedAtom).assets;
});

export const patternsDerivedAtom = atom((get) => {
  return get(stagingModelDerivedAtom).patterns;
});

export const customerPointsDerivedAtom = atom((get) => {
  return get(stagingModelDerivedAtom).customerPoints;
});

export const selectedAssetsDerivedAtom = atom((get) => {
  const selection = get(selectionAtom);
  const { assets } = get(stagingModelDerivedAtom);
  const features = [];
  for (const id of USelection.getAssetIds(selection)) {
    const asset = assets.get(id);
    if (asset) features.push(asset);
  }
  return features;
});

export const selectedCustomerPointsDerivedAtom = atom((get) => {
  const selection = get(selectionAtom);
  const { customerPoints } = get(stagingModelDerivedAtom);
  const result = [];
  for (const id of USelection.getCustomerPointIds(selection)) {
    const cp = customerPoints.get(id);
    if (cp) result.push(cp);
  }
  return result;
});
