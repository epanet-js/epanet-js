import { atom } from "jotai";
import type { EPSResultsReader } from "src/simulation";

export const simulationStepAtom = atom<number | null>(null);

export const isScriptSimulatingAtom = atom(false);

export type SimulationIdle = { status: "idle" };

export type SimulationRunLocation = {
  appId: string;
  scenarioKey: string;
  runId: string;
};

type ExecutionResult = {
  report: string;
  modelVersion: string;
  settingsVersion: string;
  demandAdjustmentVersion?: string;
  epsResultsReader?: EPSResultsReader;
  runLocation?: SimulationRunLocation;
};
type PreviousExecutionResult = ExecutionResult;

export type SimulationFinished = {
  status: "success" | "failure" | "warning" | "stopped";
} & ExecutionResult;

export type SimulationRunning =
  | { status: "running" }
  | ({
      status: "running";
    } & PreviousExecutionResult);

export type SimulationState =
  | SimulationIdle
  | SimulationFinished
  | SimulationRunning;

export const initialSimulationState: SimulationIdle = Object.freeze({
  status: "idle",
});

export type SimulationInputVersions = {
  modelVersion: string;
  settingsVersion: string;
  demandAdjustmentVersion: string | undefined;
};

export const isSimulationOutdated = (
  simulation: SimulationState,
  current: SimulationInputVersions,
): boolean =>
  "modelVersion" in simulation &&
  (simulation.modelVersion !== current.modelVersion ||
    simulation.settingsVersion !== current.settingsVersion ||
    simulation.demandAdjustmentVersion !== current.demandAdjustmentVersion);
