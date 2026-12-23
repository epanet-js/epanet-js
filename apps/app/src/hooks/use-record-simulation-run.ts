import { useAtomCallback } from "jotai/utils";
import { useCallback } from "react";
import {
  type DemandAdjustmentId,
  BASE_DEMAND_ADJUSTMENT_ID,
  isDemandAdjustmentAvailable,
} from "@epanet-js/hydraulic-model";
import { EPSResultsReader } from "src/simulation";
import type { EPSSimulationResult } from "src/simulation/epanet/worker";
import type { SimulationSettings } from "src/simulation/simulation-settings";
import { OPFSStorage } from "src/infra/storage";
import { branchStateAtom } from "src/state/branch-state";
import { clearUnavailableQualityGraphsAtom } from "src/state/quick-graph";
import { worktreeAtom } from "src/state/scenarios";
import type {
  SimulationFinished,
  SimulationRunLocation,
} from "src/state/simulation";
import { runLocationOf, storedRunOf } from "src/state/simulation-runs";
import { deleteUnreferencedRuns } from "src/simulation/stored-runs";
import { commitSimulationResultAtom } from "src/state/simulation-step";

export type SimulationRunToRecord = {
  status: EPSSimulationResult["status"];
  report: string;
  metadata: ArrayBuffer;
  location: SimulationRunLocation;
  modelVersion: string;
  simulationSettings: SimulationSettings;
  demandAdjustmentId: DemandAdjustmentId;
  demandAdjustmentVersion?: string;
};

export const useRecordSimulationRun = () => {
  return useAtomCallback(
    useCallback(
      async (
        get,
        set,
        {
          status,
          report,
          metadata,
          location,
          modelVersion,
          simulationSettings,
          demandAdjustmentId,
          demandAdjustmentVersion,
        }: SimulationRunToRecord,
      ): Promise<EPSResultsReader | undefined> => {
        const { appId, scenarioKey, runId } = location;
        let epsReader: EPSResultsReader | undefined = undefined;

        if (status === "success" || status === "warning") {
          const storage = new OPFSStorage(appId, scenarioKey, runId);
          epsReader = new EPSResultsReader(storage);
          await epsReader.initialize(metadata);
        }

        const result: SimulationFinished = {
          status,
          report,
          modelVersion,
          settingsVersion: simulationSettings.version,
          demandAdjustmentVersion,
          epsResultsReader: epsReader,
          runLocation: epsReader ? { appId, scenarioKey, runId } : undefined,
        };

        const branch = get(branchStateAtom).get(scenarioKey);
        if (!branch) {
          void deleteUnreferencedRuns(get(branchStateAtom).values(), [
            result.runLocation,
          ]);
          return undefined;
        }

        const replacedRuns = [
          runLocationOf(branch.simulation),
          branch.simulationRuns.get(demandAdjustmentId)?.runLocation,
        ];
        const runs = new Map(branch.simulationRuns);
        const storedRun = storedRunOf(result);
        const adjustmentStillExists = branch.demandAdjustments
          ? isDemandAdjustmentAvailable(
              branch.demandAdjustments,
              demandAdjustmentId,
            )
          : demandAdjustmentId === BASE_DEMAND_ADJUSTMENT_ID;
        if (storedRun && adjustmentStillExists) {
          runs.set(demandAdjustmentId, storedRun);
        } else {
          runs.delete(demandAdjustmentId);
        }

        const isActive = get(worktreeAtom).activeBranchId === scenarioKey;
        if (epsReader && isActive) {
          set(
            clearUnavailableQualityGraphsAtom,
            simulationSettings.qualitySimulationType,
          );
        }
        set(commitSimulationResultAtom, {
          branchId: scenarioKey,
          simulation: result,
          simulationRuns: runs,
        });

        void deleteUnreferencedRuns(
          get(branchStateAtom).values(),
          replacedRuns,
        );

        return epsReader;
      },
      [],
    ),
  );
};
