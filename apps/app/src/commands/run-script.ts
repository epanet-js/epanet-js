import { useAtomValue, useSetAtom, useStore, type Getter } from "jotai";
import { useCallback, useContext, useRef } from "react";
import { ChangeSet } from "@epanet-js/change-set";
import { Just } from "purify-ts/Maybe";
import {
  getScripting,
  type ScriptDemandAdjustmentChanges,
  type ScriptEvent,
  type ScriptLastResults,
  type ScriptParameterValue,
  type ScriptProject,
  type ScriptRunOutcome,
  type ScriptSimulationRun,
  type ScriptSimulationSettings,
  type ScriptTargets,
  type ScriptViewport,
} from "src/lib/scripting";
import { MapContext } from "src/map";
import { useZoomTo } from "src/hooks/use-zoom-to";
import { usePermissions } from "src/hooks/use-permissions";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { useScriptingDocs } from "src/hooks/use-scripting-docs";
import { useFeatureLock } from "src/components/form/paywall";
import {
  useEditionBlock,
  type EditionBlock,
} from "src/hooks/use-is-edition-blocked";
import { useModelTransaction } from "src/hooks/persistence/use-model-transaction";
import { useUserTracking } from "src/infra/user-tracking";
import { useCreateSelectionSet } from "src/commands/selection-sets";
import { useBookmarksTransaction } from "src/hooks/persistence/use-bookmarks-transaction";
import { useDemandAdjustmentsTransaction } from "src/hooks/persistence/use-demand-adjustments-transaction";
import { newBookmark, setPath } from "src/lib/collections";
import { USelection, type Sel } from "src/selection";
import {
  type DemandAdjustments,
  type Zones,
  activeDemandAdjustment,
  areDemandAdjustmentListsEqual,
  isDemandAdjustmentAvailable,
} from "@epanet-js/hydraulic-model";
import {
  chooseUnitSystem,
  defaultAccuracy,
  type SimulationInp,
} from "src/simulation/build-inp";
import {
  defaultHydraulicsValues,
  type SimulationSettings,
} from "src/simulation/simulation-settings";
import { dialogAtom } from "src/state/dialog";
import { hasScenariosAtom, worktreeAtom } from "src/state/scenarios";
import { isPlayingAtom } from "src/state/simulation-playback";
import { cancelSimulation, runSimulation } from "src/simulation";
import { OPFSStorage } from "src/infra/storage";
import { getAppId } from "src/infra/app-instance";
import { captureError } from "src/infra/error-tracking";
import { nanoid } from "src/lib/id";
import {
  currentFileNameAtom,
  inpFileInfoAtom,
  isDemoNetworkAtom,
  projectFileInfoAtom,
} from "src/state/file-system";
import {
  demandAdjustmentsDerivedAtom,
  simulationDerivedAtom,
  simulationSettingsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import { modelFactoriesAtom } from "src/state/model-factories";
import { observeIdentifiers } from "src/lib/persistence/observe-identifiers";
import type { ProjectSettings } from "@epanet-js/project-settings";
import { projectSettingsAtom } from "src/state/project-settings";
import {
  scriptRunAtom,
  type ScriptConsoleLine,
  type ScriptDraft,
  type ScriptRunState,
} from "src/state/scripts";
import { selectionAtom } from "src/state/selection";
import {
  isScriptSimulatingAtom,
  isSimulationOutdated,
  simulationStepAtom,
  type SimulationRunLocation,
} from "src/state/simulation";
import {
  bookmarksAtom,
  selectionSetGroupsAtom,
  selectionSetsAtom,
} from "src/state/collections";
import { useShowScriptOutput } from "./show-script-output";
import { useRecordSimulationRun } from "src/hooks/use-record-simulation-run";
import { useElevations } from "src/hooks/use-elevations";
import { targetsIn } from "src/panels/scripts/parameter-assets";

const MAX_CONSOLE_LINES = 1000;
const EPANET_DEFAULT_TRIALS = 200;
const DEFAULT_UNBALANCED_EXTRA_TRIALS = 10;

export const useRunScript = () => {
  const store = useStore();
  const setRun = useSetAtom(scriptRunAtom);
  const setDialog = useSetAtom(dialogAtom);
  const setSelection = useSetAtom(selectionAtom);
  const zoomTo = useZoomTo();
  const map = useContext(MapContext);
  const { canManageCollections, canRunScripts } = usePermissions();
  const { openPaywall } = useFeatureLock("runScripts");
  const userTracking = useUserTracking();
  const isDeleteZoneOn = useFeatureFlag("FLAG_DELETE_ZONE");
  const { fetchElevations } = useElevations(
    useAtomValue(projectSettingsAtom).units.elevation,
  );
  const { features } = useScriptingDocs();
  const isInpBufferOn = useFeatureFlag("FLAG_INP_BUFFER");
  const { transact } = useModelTransaction();
  const editionBlock = useEditionBlock();
  const editionBlockRef = useRef(editionBlock);
  editionBlockRef.current = editionBlock;
  const createSelectionSet = useCreateSelectionSet();
  const { transact: saveBookmarks } = useBookmarksTransaction();
  const { transact: saveDemandAdjustments } = useDemandAdjustmentsTransaction();
  const showScriptOutput = useShowScriptOutput();
  const recordSimulationRun = useRecordSimulationRun();

  const currentViewport = useCallback((): ScriptViewport | null => {
    const bounds = map?.map.getBounds();
    if (!map || !bounds) return null;
    const [[west, south], [east, north]] = bounds.toArray();
    const { lng, lat } = map.map.getCenter();
    return {
      bounds: [west, south, east, north],
      center: [lng, lat],
      zoom: map.map.getZoom(),
    };
  }, [map]);

  const applyEdits = useCallback(
    (
      edits: Uint8Array,
      modelVersion: string,
    ): "refused" | "rejected" | "applied" => {
      const isModelUnchanged =
        store.get(stagingModelDerivedAtom).version === modelVersion;
      if (editionBlockRef.current !== null || !isModelUnchanged) {
        setDialog({ type: "changeNotApplied" });
        return "refused";
      }
      const changeSet = ChangeSet.fromBytes(edits);
      observeIdentifiers(store.get(modelFactoriesAtom), changeSet);
      const isApplied = transact(() => changeSet) !== null;
      setSelection(
        withoutDeletedZones(
          store.get(selectionAtom),
          store.get(stagingModelDerivedAtom).zones,
        ),
      );
      return isApplied ? "applied" : "rejected";
    },
    [store, setDialog, setSelection, transact],
  );

  const applyDemandAdjustments = useCallback(
    (
      changes: ScriptDemandAdjustmentChanges,
      initial: DemandAdjustments,
      branchId: string,
    ) => {
      const current = store.get(demandAdjustmentsDerivedAtom);
      const next = demandAdjustmentsAfter(current, changes);
      if (
        store.get(isPlayingAtom) ||
        store.get(worktreeAtom).activeBranchId !== branchId ||
        (changes.edited !== null &&
          (editionBlockRef.current !== null ||
            !areDemandAdjustmentListsEqual(
              current.adjustments,
              initial.adjustments,
            ))) ||
        !isDemandAdjustmentAvailable(next, next.activeId)
      ) {
        setDialog({ type: "changeNotApplied" });
        return;
      }
      saveDemandAdjustments(next);
    },
    [store, setDialog, saveDemandAdjustments],
  );

  const applyOutcome = useCallback(
    (
      outcome: ScriptRunOutcome,
      modelVersion: string,
      initialDemandAdjustments: DemandAdjustments,
      branchId: string,
    ): boolean => {
      if (outcome.status !== "success") return false;
      const editsApplied =
        outcome.edits && applyEdits(outcome.edits, modelVersion);
      if (editsApplied === "refused") return false;
      if (
        (outcome.demandAdjustments.switchedTo !== null ||
          outcome.demandAdjustments.edited !== null) &&
        editsApplied !== "rejected"
      ) {
        applyDemandAdjustments(
          outcome.demandAdjustments,
          initialDemandAdjustments,
          branchId,
        );
      }
      const { assets, customerPoints } = store.get(stagingModelDerivedAtom);
      const existing = ({ assetIds, customerPointIds }: ScriptTargets) =>
        USelection.fromIds(
          assetIds.filter((id) => assets.has(id)),
          customerPointIds.filter((id) => customerPoints.has(id)),
        );
      if (outcome.selection) {
        setSelection(existing(outcome.selection));
      }
      const maxZoom = outcome.zoomTo?.maxZoom ?? undefined;
      if (outcome.zoomTo?.type === "targets") {
        zoomTo(existing(outcome.zoomTo.targets), maxZoom);
      }
      if (outcome.zoomTo?.type === "bbox") {
        zoomTo(Just(outcome.zoomTo.bbox), maxZoom);
      }
      if (canManageCollections) {
        for (const { label, targets, commit } of outcome.selectionSets) {
          if (!commit) continue;
          createSelectionSet({
            label,
            selection: existing(targets),
            source: "script-output",
          });
        }
        const bookmarks = outcome.bookmarks.filter(({ commit }) => commit);
        if (bookmarks.length > 0) {
          saveBookmarks([
            ...store.get(bookmarksAtom),
            ...bookmarks.map(({ label, bbox }) => newBookmark(label, bbox)),
          ]);
        }
      }
      return editsApplied !== "rejected";
    },
    [
      store,
      applyEdits,
      applyDemandAdjustments,
      setSelection,
      zoomTo,
      canManageCollections,
      createSelectionSet,
      saveBookmarks,
    ],
  );

  const keepScriptRun = useCallback(
    async (
      run: ScriptSimulationRecord,
      script: {
        areEditsInModel: boolean;
        hasEdits: boolean;
        modelVersion: string;
        simulationSettings: SimulationSettings;
        demandAdjustmentVersion: string | undefined;
      },
    ): Promise<ScriptRunKept> => {
      const isCurrent =
        script.areEditsInModel &&
        (script.hasEdits ||
          store.get(stagingModelDerivedAtom).version === script.modelVersion) &&
        store.get(simulationSettingsDerivedAtom).version ===
          script.simulationSettings.version &&
        activeDemandAdjustmentVersionOf(
          store.get(demandAdjustmentsDerivedAtom),
        ) === script.demandAdjustmentVersion &&
        store.get(worktreeAtom).activeBranchId === run.location.scenarioKey &&
        store.get(simulationDerivedAtom).status !== "running";
      if (isCurrent) {
        try {
          const { isMissing } = await recordSimulationRun({
            ...run,
            modelVersion: store.get(stagingModelDerivedAtom).version,
            simulationSettings: script.simulationSettings,
            demandAdjustmentId: store.get(demandAdjustmentsDerivedAtom)
              .activeId,
            demandAdjustmentVersion: script.demandAdjustmentVersion,
          });
          return isMissing ? "missing" : "kept";
        } catch (error) {
          captureError(error as Error);
        }
      }
      clearScriptRun(run.location);
      return "changed";
    },
    [store, recordSimulationRun],
  );

  return useCallback(
    (
      {
        name,
        source,
        paywalled,
        exampleId,
        draft,
        writtenByAssistant,
        parameterValues,
      }: {
        name: string;
        source: string;
        paywalled: boolean;
        exampleId: string | null;
        draft: ScriptDraft;
        writtenByAssistant: boolean;
        parameterValues: Record<string, ScriptParameterValue>;
      },
      trigger: "editor" | "list" | "shortcut" | "parameters",
    ) => {
      const scripting = getScripting();
      if (!scripting) return;
      if (store.get(scriptRunAtom)?.status === "running") return;
      userTracking.capture({
        name: "script.runStarted",
        scriptName: name,
        source: trigger,
        canRunScripts,
        isExample: exampleId !== null,
        exampleId: exampleId ?? "",
        isDemoNetwork: store.get(isDemoNetworkAtom),
        writtenByAssistant,
      });
      if (paywalled && !canRunScripts) return openPaywall();

      const updateRun = (update: (run: ScriptRunState) => ScriptRunState) =>
        setRun((run) => run && update(run));

      const addLine = (line: ScriptConsoleLine) =>
        updateRun((run) => ({
          ...run,
          lines:
            run.lines.length >= MAX_CONSOLE_LINES
              ? [...run.lines.slice(1), line]
              : [...run.lines, line],
        }));

      let consoleLinesCount = 0;
      const onEvent = (event: ScriptEvent) => {
        if (event.type === "progress") {
          updateRun((run) => ({
            ...run,
            progress: event.fraction,
            progressMessage: event.message,
          }));
          return;
        }
        consoleLinesCount++;
        addLine(
          event.type === "console"
            ? { type: "text", level: event.level, text: event.text }
            : { type: "table", columns: event.columns, rows: event.rows },
        );
      };

      const model = store.get(stagingModelDerivedAtom);
      const branchId = store.get(worktreeAtom).activeBranchId;
      const simulationSettings = store.get(simulationSettingsDerivedAtom);
      const demandAdjustments = store.get(demandAdjustmentsDerivedAtom);
      const scriptRuns = new Map<string, ScriptSimulationRecord>();
      const handle = scripting.startScriptRun({
        source,
        model,
        factories: store.get(modelFactoriesAtom),
        units: store.get(projectSettingsAtom).units,
        selected: targetsIn(store.get(selectionAtom)),
        selectionSets: store.get(selectionSetsAtom).map((selectionSet) => ({
          label: setPath(store.get(selectionSetGroupsAtom), selectionSet),
          targets: targetsIn(selectionSet.selection),
        })),
        bookmarks: store
          .get(bookmarksAtom)
          .map(({ label, bbox: [west, south, east, north] }) => ({
            label,
            bbox: [west, south, east, north],
          })),
        viewport: currentViewport(),
        project: scriptProjectOf(store.get),
        simulation: scriptSimulationOf(simulationSettings),
        inp: {
          simulationSettings,
          projection: store.get(projectSettingsAtom).projection,
          isInpBufferOn,
          demandAdjustments,
        },
        lastResults: lastResultsOf(store.get),
        hasScenarios: store.get(hasScenariosAtom),
        isDeleteZoneOn,
        features,
        editsBlockedReason:
          editionBlockRef.current && EDITS_BLOCKED[editionBlockRef.current],
        pipeDefaults: pipeDefaultsOf(store.get(projectSettingsAtom)),
        parameterValues,
        simulate: simulateForScript(
          store,
          simulationSettings,
          scriptRuns,
          addLine,
        ),
        fetchElevations: (positions) =>
          fetchElevations(positions.map(([lng, lat]) => ({ lng, lat }))),
        onEvent,
      });
      const startedAt = performance.now();
      setRun({
        name,
        draft,
        status: "running",
        lines: [],
        progress: null,
        progressMessage: null,
        outcome: null,
        startedAt,
        finishedAt: null,
        cancel: () => {
          if (store.get(isScriptSimulatingAtom)) cancelSimulation();
          handle.cancel();
        },
      });
      setDialog({ type: "scriptRun" });
      showScriptOutput();

      void handle.finished.then((outcome) => {
        const finishedAt = performance.now();
        updateRun((run) => ({
          ...run,
          status: "finished",
          outcome,
          finishedAt,
        }));
        const areEditsInModel = applyOutcome(
          outcome,
          model.version,
          demandAdjustments,
          branchId,
        );
        const currentRun =
          outcome.status === "success" && outcome.currentRunId
            ? scriptRuns.get(outcome.currentRunId)
            : undefined;
        if (currentRun) {
          void keepScriptRun(currentRun, {
            areEditsInModel,
            hasEdits: outcome.status === "success" && outcome.edits !== null,
            modelVersion: model.version,
            simulationSettings,
            demandAdjustmentVersion: activeDemandAdjustmentVersionOf(
              outcome.status === "success"
                ? demandAdjustmentsAfter(
                    demandAdjustments,
                    outcome.demandAdjustments,
                  )
                : demandAdjustments,
            ),
          }).then((kept) => addLine(KEPT_RUN_LINES[kept]));
        }
        if (store.get(dialogAtom)?.type === "scriptRun") setDialog(null);
        showScriptOutput();
        const success = outcome.status === "success" ? outcome : null;
        userTracking.capture({
          name: "script.runFinished",
          scriptName: name,
          status: outcome.status,
          durationMs: Math.round(finishedAt - startedAt),
          isExample: exampleId !== null,
          writtenByAssistant,
          errorName: outcome.status === "error" ? outcome.error.name : "",
          consoleLinesCount,
          attachmentsCount: success?.attachments.length ?? 0,
          selectionSetsCount: success?.selectionSets.length ?? 0,
          bookmarksCount: success?.bookmarks.length ?? 0,
          appliedSelection: success?.selection != null,
          zoomed: success?.zoomTo != null,
          simulationsCount: scriptRuns.size,
          apiUsage: outcome.status === "cancelled" ? [] : outcome.usage,
        });
      });
    },
    [
      store,
      setRun,
      setDialog,
      applyOutcome,
      currentViewport,
      userTracking,
      canRunScripts,
      openPaywall,
      isDeleteZoneOn,
      features,
      fetchElevations,
      isInpBufferOn,
      showScriptOutput,
      keepScriptRun,
    ],
  );
};

type ScriptSimulationRecord = {
  status: ScriptSimulationRun["status"];
  report: string;
  metadata: ArrayBuffer;
  location: SimulationRunLocation;
};

const simulateForScript =
  (
    store: ReturnType<typeof useStore>,
    simulationSettings: SimulationSettings,
    runs: Map<string, ScriptSimulationRecord>,
    addLine: (line: ScriptConsoleLine) => void,
  ) =>
  async (inp: SimulationInp): Promise<ScriptSimulationRun> => {
    if (
      store.get(isScriptSimulatingAtom) ||
      store.get(simulationDerivedAtom).status === "running"
    ) {
      throw new Error("A simulation is already running");
    }
    store.set(isScriptSimulatingAtom, true);
    try {
      const appId = getAppId();
      const scenarioKey = store.get(worktreeAtom).activeBranchId;
      const runId = nanoid();
      const runQuality = simulationSettings.qualitySimulationType !== "none";
      const { status, report, metadata, errorKind } = await runSimulation(
        inp,
        appId,
        undefined,
        { runQuality },
        scenarioKey,
        runId,
      );
      if (errorKind === "quota" || errorKind === "storage") {
        addLine(RESULTS_NOT_SAVED_LINES[errorKind]);
      }
      const location = { appId, scenarioKey, runId };
      runs.set(runId, { status, report, metadata, location });
      const hasResults = status === "success" || status === "warning";
      if (!hasResults) {
        void new OPFSStorage(appId, scenarioKey, runId)
          .clearRun()
          .catch(() => {});
      }
      return {
        runId,
        status,
        report,
        location: hasResults ? location : null,
      };
    } finally {
      store.set(isScriptSimulatingAtom, false);
    }
  };

type ScriptRunKept = "kept" | "changed" | "missing";

const KEPT_RUN_LINES: Record<ScriptRunKept, ScriptConsoleLine> = {
  kept: {
    type: "text",
    level: "log",
    text: "The app's simulation results now show this script's last run.",
  },
  changed: {
    type: "text",
    level: "warn",
    text: "This script's last run was not kept as the app's simulation results: the network, the simulation settings or the scenario changed while the script ran.",
  },
  missing: {
    type: "text",
    level: "warn",
    text: "This script's last run was not kept as the app's simulation results: its results are no longer available in your browser's storage. Run the script again to keep them.",
  },
};

const RESULTS_NOT_SAVED_LINES: Record<"quota" | "storage", ScriptConsoleLine> =
  {
    quota: {
      type: "text",
      level: "error",
      text: "The simulation ran successfully, but its results couldn't be saved: your browser ran out of storage space. Free up disk space, then run the script again.",
    },
    storage: {
      type: "text",
      level: "error",
      text: "The simulation ran successfully, but its results couldn't be saved to your browser's storage. Run the script again.",
    },
  };

const clearScriptRun = ({
  appId,
  scenarioKey,
  runId,
}: SimulationRunLocation) => {
  void new OPFSStorage(appId, scenarioKey, runId).clearRun().catch(() => {});
};

const EDITS_BLOCKED: Record<EditionBlock, string> = {
  branchLocked:
    "This script cannot change Main while the project has scenarios. Switch to a scenario and run it again.",
  playing:
    "This script cannot change the network while the simulation is playing. Stop the playback and run it again.",
  historyPending:
    "This script cannot change the network while an undo or redo is in progress. Run it again.",
  scenarioReadOnly:
    "This script cannot change this scenario because it is read-only on your plan.",
};

const withoutDeletedZones = (selection: Sel, zones: Zones): Sel =>
  USelection.getZoneIds(selection)
    .filter((id) => !zones.has(id))
    .reduce((kept, id) => USelection.removeId(kept, "zone", id), selection);

const demandAdjustmentsAfter = (
  demandAdjustments: DemandAdjustments,
  { edited, switchedTo }: ScriptDemandAdjustmentChanges,
): DemandAdjustments => ({
  adjustments: edited ?? demandAdjustments.adjustments,
  activeId: switchedTo ?? demandAdjustments.activeId,
});

const activeDemandAdjustmentVersionOf = (
  demandAdjustments: DemandAdjustments,
): string | undefined => activeDemandAdjustment(demandAdjustments)?.version;

const lastResultsOf = (get: Getter): ScriptLastResults | null => {
  const simulation = get(simulationDerivedAtom);
  if (simulation.status === "idle" || simulation.status === "running") {
    return null;
  }
  return {
    status: simulation.status,
    report: simulation.report,
    isStale: isSimulationOutdated(simulation, {
      modelVersion: get(stagingModelDerivedAtom).version,
      settingsVersion: get(simulationSettingsDerivedAtom).version,
      demandAdjustmentVersion: activeDemandAdjustmentVersionOf(
        get(demandAdjustmentsDerivedAtom),
      ),
    }),
    currentStep: get(simulationStepAtom) ?? 0,
    location: simulation.runLocation ?? null,
  };
};

const scriptProjectOf = (get: Getter): ScriptProject => {
  const settings = get(projectSettingsAtom);
  const fileName = get(currentFileNameAtom);
  return {
    name: fileName?.replace(/\.[^.]+$/, "") || settings.name || "Untitled",
    fileName,
    source: get(projectFileInfoAtom)
      ? "project"
      : get(inpFileInfoAtom)
        ? "inp"
        : "new",
    isDemo: get(isDemoNetworkAtom),
    unitSystem: unitSystemOf(settings.units),
    headlossFormula: settings.headlossFormula,
  };
};

const scriptSimulationOf = (
  settings: SimulationSettings,
): ScriptSimulationSettings => ({
  version: settings.version,
  duration: settings.timing.duration,
  hydraulicTimestep: settings.timing.hydraulicTimestep,
  reportTimestep: settings.timing.reportTimestep,
  patternTimestep: settings.timing.patternTimestep,
  qualityTimestep: settings.timing.qualityTimestep ?? null,
  ruleTimestep: settings.timing.ruleTimestep ?? null,
  globalDemandMultiplier: 1,
  demandModel: settings.demandModel,
  minimumPressure: settings.minimumPressure,
  requiredPressure: settings.requiredPressure,
  pressureExponent: settings.pressureExponent,
  emitterExponent: settings.emitterExponent,
  backflowAllowed: settings.backflowAllowed,
  trials: settings.trials ?? EPANET_DEFAULT_TRIALS,
  accuracy: settings.accuracy ?? defaultAccuracy,
  unbalancedMode: settings.unbalancedMode ?? "CONTINUE",
  unbalancedExtraTrials:
    settings.unbalancedMode === undefined
      ? DEFAULT_UNBALANCED_EXTRA_TRIALS
      : (settings.unbalancedExtraTrials ?? 0),
  headError: settings.headError ?? defaultHydraulicsValues.headError,
  flowChange: settings.flowChange ?? defaultHydraulicsValues.flowChange,
  checkFreq: settings.checkFreq ?? defaultHydraulicsValues.checkFreq,
  maxCheck: settings.maxCheck ?? defaultHydraulicsValues.maxCheck,
  dampLimit: settings.dampLimit ?? defaultHydraulicsValues.dampLimit,
  viscosity: settings.viscosity ?? defaultHydraulicsValues.viscosity,
  specificGravity:
    settings.specificGravity ?? defaultHydraulicsValues.specificGravity,
  quality: settings.qualitySimulationType,
  qualityChemicalName: settings.qualityChemicalName,
  qualityMassUnit: settings.qualityMassUnit,
  qualityTraceNodeId: settings.qualityTraceNodeId,
  tolerance: settings.tolerance,
  diffusivity: settings.diffusivity,
  reactionBulkOrder: settings.reactionBulkOrder,
  reactionWallOrder: settings.reactionWallOrder,
  reactionTankOrder: settings.reactionTankOrder,
  reactionGlobalBulk: settings.reactionGlobalBulk,
  reactionGlobalWall: settings.reactionGlobalWall,
  reactionLimitingPotential: settings.reactionLimitingPotential,
  reactionRoughnessCorrelation: settings.reactionRoughnessCorrelation,
  reportEnergy: settings.reportEnergy,
  energyGlobalEfficiency: settings.energyGlobalEfficiency,
  energyGlobalPrice: settings.energyGlobalPrice,
  energyGlobalPatternId: settings.energyGlobalPatternId,
  energyDemandCharge: settings.energyDemandCharge,
  statusReport: settings.statusReport,
});

const pipeDefaultsOf = ({ defaults }: ProjectSettings) => ({
  diameter: defaults.pipe.diameter ?? null,
  roughness: defaults.pipe.roughness ?? null,
});

const unitSystemOf = (units: ProjectSettings["units"]): string => {
  try {
    return chooseUnitSystem(units);
  } catch {
    return "";
  }
};
