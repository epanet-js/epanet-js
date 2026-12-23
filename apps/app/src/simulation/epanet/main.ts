import * as Comlink from "comlink";
import { lib as webWorker } from "src/lib/worker";
import { EPSSimulationResult, ProgressCallback } from "./worker";
import { withDebugInstrumentation } from "src/infra/with-instrumentation";
import { captureError, captureWarning } from "src/infra/error-tracking";
import { enrichWorkerError } from "src/infra/worker";
import type { SimulationInp } from "@epanet-js/simulation";

let cancelRequested = false;

export const cancelSimulation = () => {
  cancelRequested = true;
};

export const runSimulation = withDebugInstrumentation(
  async (
    inp: SimulationInp,
    appId: string,
    onProgress?: ProgressCallback,
    flags: Record<string, boolean> = {},
    scenarioKey?: string,
    runId?: string,
  ): Promise<EPSSimulationResult> => {
    cancelRequested = false;
    const proxiedCallback = Comlink.proxy(
      (progress: Parameters<ProgressCallback>[0]) => {
        onProgress?.(progress);
        return cancelRequested ? false : undefined;
      },
    );
    let result: EPSSimulationResult;
    try {
      result = await webWorker.runSimulation(
        typeof inp === "string"
          ? inp
          : Comlink.transfer(inp, [inp.buffer as ArrayBuffer]),
        appId,
        proxiedCallback,
        flags,
        scenarioKey,
        runId,
      );
    } catch (e) {
      throw enrichWorkerError("simulation", e);
    }
    if (result.jsError) {
      const contexts = result.simulationStats
        ? { Simulation: result.simulationStats }
        : undefined;
      if (result.errorKind === "oom") {
        captureWarning(`Out of memory: ${result.jsError}`, undefined, contexts);
      } else if (result.errorKind === "quota") {
        captureWarning(
          `Simulation results storage is full: ${result.jsError}`,
          undefined,
          contexts,
        );
      } else if (result.errorKind === "storage") {
        captureWarning(
          `Simulation results storage failed: ${result.jsError}`,
          undefined,
          contexts,
        );
      } else {
        captureError(
          new Error(`Simulation JS error: ${result.jsError}`),
          contexts,
        );
      }
    }
    return result;
  },
  { name: "SIMULATION:RUN", maxDurationMs: 5000 },
);
