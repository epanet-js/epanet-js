import { useCallback } from "react";
import type { Getter } from "jotai";
import { useAtomCallback } from "jotai/utils";
import { cleanupStaleDbPools, measureDbPoolBytes } from "@epanet-js/ejsdb";
import { getAppId } from "src/infra/app-instance";
import { readRecoveryFingerprints } from "src/infra/session-recovery";
import {
  canDetectLiveSessions,
  isSessionAlive,
  otherLiveSessionIds,
} from "src/infra/session-lock";
import { handleError } from "src/infra/errors";
import {
  OPFSStorage,
  initStorage,
  opfsUnavailableErrors,
  listSimulationAppIds,
  measureSimulationBytes,
} from "src/infra/storage";
import { useUserTracking } from "src/infra/user-tracking";
import { deleteUnreferencedRuns } from "src/simulation/stored-runs";
import { branchStateAtom } from "src/state/branch-state";
import {
  type SimulationHolder,
  runLocationOf,
  storedRunsNotShown,
  withoutStoredRuns,
} from "src/state/simulation-runs";

export type FreeableSimulationSpace = {
  savedRunsBytes: number;
  otherTabsBytes: number;
  closingOtherTabsBytes: number;
};

export type SimulationSpaceToFree = {
  savedRuns: boolean;
  otherTabs: boolean;
};

export const measureFreeableSimulationSpace = async (
  get: Getter,
): Promise<FreeableSimulationSpace> => {
  await removeClosedTabsLeftovers();
  const branches = [...get(branchStateAtom).values()];
  const openTabIds = await otherLiveSessionIds();
  const [savedRunsBytes, otherTabsBytes, closingOtherTabsBytes] =
    await Promise.all([
      sumOf(
        storedRunsNotShown(branches).map(({ appId, scenarioKey, runId }) =>
          measureSimulationBytes(appId, scenarioKey, runId),
        ),
      ),
      sumOf(
        (await otherTabAppIds(branches)).map((appId) =>
          measureSimulationBytes(appId),
        ),
      ),
      sumOf(
        openTabIds.flatMap((appId) => [
          measureSimulationBytes(appId),
          measureDbPoolBytes(appId),
        ]),
      ),
    ]);
  return { savedRunsBytes, otherTabsBytes, closingOtherTabsBytes };
};

export const useFreeSimulationSpace = () => {
  const userTracking = useUserTracking();

  return useAtomCallback(
    useCallback(
      async (get, set, { savedRuns, otherTabs }: SimulationSpaceToFree) => {
        userTracking.capture({
          name: "simulationStorage.freed",
          savedRuns,
          otherTabs,
        });
        await removeClosedTabsLeftovers();
        const deletions: Promise<void>[] = [];

        if (savedRuns) {
          const branchStates = get(branchStateAtom);
          const notShown = storedRunsNotShown(branchStates.values());
          const remaining = withoutStoredRuns(
            branchStates,
            new Set(notShown.map(({ runId }) => runId)),
          );
          set(branchStateAtom, remaining);
          deletions.push(deleteUnreferencedRuns(remaining.values(), notShown));
        }

        if (otherTabs) {
          const branches = [...get(branchStateAtom).values()];
          for (const appId of await otherTabAppIds(branches)) {
            deletions.push(new OPFSStorage(appId).clear());
          }
        }

        await Promise.all(deletions);
      },
      [userTracking],
    ),
  );
};

export const removeClosedTabsLeftovers = async () => {
  try {
    if (!(await canDetectLiveSessions())) return;
    await initStorage();
    await cleanupStaleDbPools(
      getAppId(),
      readRecoveryFingerprints().map(({ poolId }) => poolId),
      isSessionAlive,
    );
  } catch (error) {
    handleError(error, {
      as: "Removing closed tabs' storage failed",
      warn: opfsUnavailableErrors,
      onUnexpected: "capture",
    });
  }
};

const ownAppIdsOf = (branches: SimulationHolder[]): Set<string> => {
  const ownAppIds = new Set([getAppId()]);
  for (const { simulation, simulationRuns } of branches) {
    const shown = runLocationOf(simulation);
    if (shown) ownAppIds.add(shown.appId);
    for (const { runLocation } of simulationRuns.values()) {
      ownAppIds.add(runLocation.appId);
    }
  }
  return ownAppIds;
};

const otherTabAppIds = async (
  branches: SimulationHolder[],
): Promise<string[]> => {
  const ownAppIds = ownAppIdsOf(branches);
  return (await listSimulationAppIds()).filter((id) => !ownAppIds.has(id));
};

const sumOf = async (sizes: Promise<number>[]): Promise<number> =>
  (await Promise.all(sizes)).reduce((total, size) => total + size, 0);
