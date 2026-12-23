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
import {
  deleteUnreferencedRuns,
  forgetLostRun,
} from "src/simulation/stored-runs";
import { useNotifyResultsLost } from "src/hooks/use-notify-results-lost";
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

export type RecordedSimulationRun = {
  epsReader: EPSResultsReader | undefined;
  isMissing: boolean;
};

export const useRecordSimulationRun = () => {
  const notifyResultsLost = useNotifyResultsLost();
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
      ): Promise<RecordedSimulationRun> => {
        const { appId, scenarioKey, runId } = location;
        let epsReader: EPSResultsReader | undefined = undefined;
        let isMissing = false;

        if (status === "success" || status === "warning") {
          const storage = new OPFSStorage(appId, scenarioKey, runId);
          epsReader = new EPSResultsReader(storage);
          let isOpening = true;
          epsReader.onResultsMissing(() => {
            if (isOpening) isMissing = true;
            else if (forgetLostRun(get, set, location).wasShown) {
              notifyResultsLost();
            }
          });
          await epsReader.initialize(metadata);
          isOpening = false;
        }

        const usableReader = isMissing ? undefined : epsReader;
        const result: SimulationFinished = {
          status: isMissing ? "failure" : status,
          report,
          modelVersion,
          settingsVersion: simulationSettings.version,
          demandAdjustmentVersion,
          epsResultsReader: usableReader,
          runLocation: usableReader ? location : undefined,
        };
        const lostRun = isMissing ? location : undefined;

        const branch = get(branchStateAtom).get(scenarioKey);
        if (!branch) {
          void deleteUnreferencedRuns(get(branchStateAtom).values(), [
            result.runLocation,
            lostRun,
          ]);
          return { epsReader: undefined, isMissing };
        }

        const replacedRuns = [
          runLocationOf(branch.simulation),
          branch.simulationRuns.get(demandAdjustmentId)?.runLocation,
          lostRun,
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
        if (usableReader && isActive) {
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

        return { epsReader: usableReader, isMissing };
      },
      [notifyResultsLost],
    ),
  );
};
