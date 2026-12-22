import { atom } from "jotai";
import type { SessionHistory } from "src/lib/persistence/session-history";
import type { SimulationState } from "src/state/simulation";
import type { SimulationRuns } from "src/state/simulation-runs";
import type { SimulationSettings } from "src/simulation/simulation-settings";
import { HydraulicModel } from "src/hydraulic-model";
import {
  LabelManager,
  type DemandAdjustments,
} from "@epanet-js/hydraulic-model";

export type BranchState = {
  version: string;
  hydraulicModel: HydraulicModel;
  labelManager: LabelManager;
  sessionHistory: SessionHistory;
  simulation: SimulationState | null;
  simulationRuns: SimulationRuns;
  simulationSettings: SimulationSettings;
  demandAdjustments?: DemandAdjustments;
};

export type UnloadedBranchState = Omit<
  BranchState,
  "hydraulicModel" | "labelManager"
>;

export const isBranchLoaded = (
  state: BranchState | UnloadedBranchState,
): state is BranchState => "hydraulicModel" in state;

export const branchStateAtom = atom(
  new Map<string, BranchState | UnloadedBranchState>(),
);
