import { useCallback } from "react";
import { useAtomCallback } from "jotai/utils";
import { useDefaultPanels } from "src/panels/use-default-panels";
import type { Setter } from "jotai";
import * as db from "src/lib/db";
import type { HydraulicModel } from "src/hydraulic-model";
import type { ProjectSettings } from "@epanet-js/project-settings";
import type { FetchProjectPhase } from "src/lib/db";
import {
  buildMainBranchState,
  clearSimulationStorage,
  loadModel,
  resetAppState,
  type ProjectLoadInput,
} from "./use-start-new-project";
import { captureError, setProjectFileContext } from "src/infra/error-tracking";
import { getBranchStore } from "src/lib/branching";
import {
  buildUnloadedBranchStates,
  commitStoredBranches,
} from "./use-initialize-branch";
import type { Worktree } from "@epanet-js/worktree";
import type { BranchState, UnloadedBranchState } from "src/state/branch-state";
import { startTrace, type Trace } from "src/infra/trace";
import { isTraceProjectOpenOn } from "src/infra/debug-mode";
import {
  markProjectSavedAtom,
  markProjectUnsavedAtom,
} from "src/state/project-revision";
import { handleError } from "src/infra/errors";
import { opfsUnavailableErrors } from "src/infra/storage";
import type { FileIntegrity } from "@epanet-js/ejsdb-tag";
import { applyMapThemeSymbologyAtom } from "src/state/map-themes";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import {
  type DemandAdjustments,
  demandAdjustmentsFromMultiplier,
} from "@epanet-js/hydraulic-model";

type RestoredBranches = {
  worktree: Worktree;
  branchStates: Map<string, BranchState | UnloadedBranchState>;
};

const restoreBranches = async (
  loadInput: ProjectLoadInput,
  trace: Trace,
): Promise<RestoredBranches> => {
  const branchStore = getBranchStore();
  const storedBranches = await trace.measureAsync("load-scenarios", () =>
    branchStore.load(),
  );
  const mainState = trace.measure("build-main-state", () =>
    buildMainBranchState(loadInput),
  );
  return {
    worktree: storedBranches.worktree,
    branchStates: await buildUnloadedBranchStates(
      mainState,
      loadInput.factories,
      storedBranches,
      (branchId) => branchStore.loadBranch(branchId),
      trace,
    ),
  };
};

export type OpenPersistedProjectPhase =
  | FetchProjectPhase
  | "reading-scenarios"
  | "finalizing";

type OpenPersistedProjectInput = {
  file: File;
  onProgress?: (phase: OpenPersistedProjectPhase) => void;
};

export type OpenPersistedProjectResult =
  | {
      status: "ok";
      hydraulicModel: HydraulicModel;
      projectSettings: ProjectSettings;
      uniqueId: string | null;
      integrity: FileIntegrity;
      plan: string | null;
    }
  | { status: "too-new"; fileVersion: number; appVersion: number }
  | { status: "corrupt" | "internal"; errorDetails: string }
  | { status: "scenarios-failed"; errorDetails: string }
  | {
      status: "migration-failed";
      errorDetails: string;
      fileVersion: number;
      appVersion: number;
    };

const storeDemandAdjustments = async (
  demandAdjustments: DemandAdjustments,
): Promise<void> => {
  try {
    await db.setDemandAdjustments(
      db.serializeDemandAdjustments(demandAdjustments.adjustments),
    );
    await db.setActiveDemandAdjustmentId(demandAdjustments.activeId);
  } catch (error) {
    handleError(error, {
      as: "Open project: storing the multiplier demand adjustment failed",
      warn: opfsUnavailableErrors,
      onUnexpected: "capture",
    });
  }
};

export const useOpenPersistedProject = () => {
  const defaultPanelsFor = useDefaultPanels();
  const isDemandScalingOn = useFeatureFlag("FLAG_DEMAND_SCALING");
  const openPersistedProject = useAtomCallback(
    useCallback(
      async (
        _get,
        set: Setter,
        { file, onProgress }: OpenPersistedProjectInput,
      ): Promise<OpenPersistedProjectResult> => {
        const trace = startTrace("open-project", isTraceProjectOpenOn);
        const result = await trace.measureAsync("open-db", () =>
          db.openProject(file),
        );

        setProjectFileContext(
          "integrity" in result ? result.integrity : "unknown",
        );

        if (result.status !== "ok" && result.status !== "migrated") {
          trace.end();
          return result;
        }

        let uniqueId: string | null = null;
        try {
          uniqueId = await trace.measureAsync("ensure-unique-id", () =>
            db.ensureUniqueId(),
          );
        } catch (error) {
          captureError(error as Error);
        }

        const fetchProject = db.fetchProject;
        const {
          projectSettings,
          selectionSetGroups,
          selectionSets,
          bookmarks,
          scripts,
          mapThemes,
          activeMapThemeId,
          hydraulicModel,
          factories,
          simulationSettings,
          demandAdjustments: storedDemandAdjustments,
        } = await trace.measureAsync("fetch-project", () =>
          fetchProject({ onProgress }),
        );
        const multiplierDemandAdjustments =
          storedDemandAdjustments === undefined && isDemandScalingOn
            ? demandAdjustmentsFromMultiplier(
                simulationSettings.globalDemandMultiplier,
              )
            : undefined;
        if (multiplierDemandAdjustments) {
          await storeDemandAdjustments(multiplierDemandAdjustments);
        }
        const demandAdjustments =
          storedDemandAdjustments ?? multiplierDemandAdjustments;
        onProgress?.("reading-scenarios");

        const loadInput: ProjectLoadInput = {
          hydraulicModel,
          factories,
          projectSettings,
          selectionSetGroups,
          selectionSets,
          bookmarks,
          scripts,
          mapThemes,
          activeMapThemeId,
          simulationSettings,
          demandAdjustments,
          autoElevations: projectSettings.projection.type !== "xy-grid",
        };

        let restored: RestoredBranches;
        try {
          restored = await restoreBranches(loadInput, trace);
        } catch (error) {
          trace.end();
          captureError(error as Error);
          return {
            status: "scenarios-failed",
            errorDetails: (error as Error).message,
          };
        }

        onProgress?.("finalizing");
        await trace.measureAsync("clear-simulation-storage", () =>
          clearSimulationStorage(),
        );
        trace.measure("reset-app-state", () =>
          resetAppState(set, defaultPanelsFor()),
        );
        trace.measure("load-model", () => loadModel(set, loadInput));
        const { worktree, branchStates } = restored;
        trace.measure("commit-scenarios", () =>
          commitStoredBranches(set, worktree, branchStates),
        );
        set(
          applyMapThemeSymbologyAtom,
          mapThemes.find((theme) => theme.id === activeMapThemeId) ?? null,
        );
        set(markProjectSavedAtom);
        if (multiplierDemandAdjustments) set(markProjectUnsavedAtom);
        trace.end();
        return {
          status: "ok",
          hydraulicModel,
          projectSettings,
          uniqueId,
          integrity: result.integrity,
          plan: result.label,
        };
      },
      [defaultPanelsFor, isDemandScalingOn],
    ),
  );

  return { openPersistedProject };
};
