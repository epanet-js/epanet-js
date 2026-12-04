import { createStore } from "jotai";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustments,
  LabelManager,
} from "@epanet-js/hydraulic-model";
import type { Branch, Worktree } from "@epanet-js/worktree";
import type { HydraulicModel } from "src/hydraulic-model";
import type { Store } from "src/state";
import { branchStateAtom } from "src/state/branch-state";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { worktreeAtom } from "src/state/scenarios";
import { initialSimulationState } from "src/state/simulation";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { SessionHistory } from "src/lib/persistence/session-history";

export const MAIN_ID = "main";
export const SCENARIO_ID = "scenario-1";
export const SCENARIO_NAME = "Scenario 1";

export type BranchSetup = {
  model: HydraulicModel;
  demandAdjustments?: DemandAdjustments;
};

export const baseDemandsOnly: DemandAdjustments = {
  adjustments: [],
  activeId: BASE_DEMAND_ADJUSTMENT_ID,
};

export const activeDemandAdjustment = (
  adjustment: DemandAdjustment,
): DemandAdjustments => ({
  adjustments: [adjustment],
  activeId: adjustment.id,
});

const mainBranch: Branch = {
  id: MAIN_ID,
  name: "main branch",
  parentId: null,
  status: "locked",
};

const scenarioBranch: Branch = {
  id: SCENARIO_ID,
  name: SCENARIO_NAME,
  parentId: MAIN_ID,
  status: "open",
};

const branchState = ({
  model,
  demandAdjustments = baseDemandsOnly,
}: BranchSetup) => ({
  version: model.version,
  hydraulicModel: model,
  labelManager: new LabelManager(),
  sessionHistory: new SessionHistory(),
  simulation: initialSimulationState,
  simulationSourceId: MAIN_ID,
  simulationSettings: defaultSimulationSettings,
  demandAdjustments,
});

export const setBranchesState = ({
  main,
  scenario,
}: {
  main: BranchSetup;
  scenario?: BranchSetup;
}): Store => {
  const store = createStore();
  const worktree: Worktree = {
    activeBranchId: scenario ? SCENARIO_ID : MAIN_ID,
    lastActiveBranchId: MAIN_ID,
    branches: new Map(
      scenario
        ? [
            [MAIN_ID, mainBranch],
            [SCENARIO_ID, scenarioBranch],
          ]
        : [[MAIN_ID, { ...mainBranch, status: "open" }]],
    ),
    mainId: MAIN_ID,
    scenarios: scenario ? [SCENARIO_ID] : [],
    highestScenarioNumber: scenario ? 1 : 0,
  };
  store.set(worktreeAtom, worktree);
  store.set(
    branchStateAtom,
    new Map(
      scenario
        ? [
            [MAIN_ID, branchState(main)],
            [SCENARIO_ID, branchState(scenario)],
          ]
        : [[MAIN_ID, branchState(main)]],
    ),
  );
  store.set(stagingModelDerivedAtom, (scenario ?? main).model);
  return store;
};
