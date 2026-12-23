import { memo, useCallback, useRef } from "react";
import { useAtom, useAtomValue } from "jotai";
import { dialogAtom } from "src/state/dialog";
import { recoverableSessionsAtom } from "src/state/session-recovery";
import { match } from "ts-pattern";
import * as dialogState from "src/state/dialog";
import { useUserTracking } from "src/infra/user-tracking";
import { LoadingDialog } from "../components/dialog";
import { WelcomeDialog } from "./welcome";
import { SessionRecoveryDialog } from "./session-recovery";
import { AppLoadFailedDialog } from "./app-load-failed";
import { DbUnavailableDialog } from "./db-unavailable";
import { RebuildStorageProgressDialog } from "./rebuild-storage-progress";
import { SimulationSettingsDialog } from "src/dialogs/simulation-settings";
import { UpgradeDialog } from "src/dialogs/upgrade";
import { InvalidFilesErrorDialog } from "src/dialogs/invalid-files-error";
import { FileReadErrorDialog } from "src/dialogs/file-read-error";
import {
  InpIssuesDialog,
  MissingCoordinatesDialog,
  MalformedCoordinatesDialog,
} from "src/dialogs/inp-issues";
import {
  ConvertModelFailedDialog,
  ConvertModelIssuesDialog,
} from "src/dialogs/convert-model-issues";
import { ConvertModelWizardDialog } from "src/dialogs/convert-model";
import { NetworkProjectionDialog } from "src/dialogs/network-projection";
import { CreateNew as CreateNewDialog } from "src/dialogs/create-new";
import { SimulationReportDialog } from "src/dialogs/simulation-report";
import { SimulationSummaryDialog } from "src/dialogs/simulation-summary";
import { SimulationOutOfMemoryDialog } from "src/dialogs/simulation-out-of-memory";
import { SimulationStorageErrorDialog } from "src/dialogs/simulation-storage-error";
import { SimulationStorageFullDialog } from "src/dialogs/simulation-storage-full";
import { UnsavedChangesDialog } from "src/dialogs/unsaved-changes";
import { AlertInpOutputDialog } from "src/dialogs/alert-inp-output";
import { AlertExportInpDialog } from "src/dialogs/alert-export-inp";
import { ProjectSavedInfoDialog } from "src/dialogs/project-saved-info";
import { FileFormatUpdatedDialog } from "src/dialogs/file-format-updated";
import { AlertNetworkRequiredDialog } from "src/dialogs/alert-network-required";
import { CheatsheetDialog } from "src/dialogs/cheatsheet";
import { ScriptRunDialog } from "src/dialogs/script-run";
import { UnexpectedErrorDialog } from "src/dialogs/unexpected-error";
import { ChangeNotAppliedDialog } from "src/dialogs/change-not-applied";
import { ImportCustomerPointsWizard } from "src/dialogs/import-customer-points-wizard";
import { ImportSensorDataDialog } from "src/dialogs/import-sensor-data";
import { ImportSensorDataWarningDialog } from "src/dialogs/import-sensor-data-warning";
import { EarlyAccessDialog } from "src/dialogs/early-access";
import { ImportCustomerPointsWarningDialog } from "src/dialogs/import-customer-points-warning";
import { ImportZonesWarningDialog } from "src/dialogs/import-zones-warning";
import { SimulationProgressDialog } from "src/dialogs/simulation-progress";
import { OpenProjectProgressDialog } from "src/dialogs/open-project-progress";
import { LoadingScenarioDialog } from "src/dialogs/loading-scenario";
import { ControlsDialog } from "src/dialogs/controls-dialog";
import { PatternsDialog } from "src/dialogs/patterns";
import { PipeLibraryDialog } from "src/dialogs/pipe-library";
import { DemandAdjustmentsDialog } from "src/dialogs/demand-adjustments";
import { PumpLibraryDialog } from "src/dialogs/pump-library";
import { CurveLibraryDialog } from "src/dialogs/curves";
import { CustomAttributesDialog } from "src/dialogs/custom-attributes";
import { DeleteScenarioConfirmationDialog } from "src/dialogs/delete-scenario-confirmation";
import { DeleteScriptConfirmationDialog } from "src/dialogs/delete-script-confirmation";
import { DeleteSelectionSetGroupConfirmationDialog } from "src/dialogs/delete-selection-set-group-confirmation";
import {
  DeleteMapThemeConfirmationDialog,
  RenameMapThemeDialog,
  SaveMapThemeAsNewDialog,
} from "src/dialogs/map-themes";
import { RenameScenarioDialog } from "src/dialogs/rename-scenario";
import { ScenarioSignInDialog } from "src/dialogs/scenario-sign-in";
import { ScenariosPaywallConnector } from "src/dialogs/paywall/scenarios-connector";
import { ElevationsPaywallConnector } from "src/dialogs/paywall/elevations-connector";
import { CustomLayersPaywallConnector } from "src/dialogs/paywall/custom-layers-connector";
import { PipeLibraryPaywallConnector } from "src/dialogs/paywall/pipe-library-connector";
import { CustomAttributesPaywallConnector } from "src/dialogs/paywall/custom-attributes-connector";
import { ConvertModelPaywallConnector } from "src/dialogs/paywall/convert-model-connector";
import { ModelBuilderPaywallConnector } from "src/dialogs/paywall/model-builder-connector";
import { ScriptingPaywallConnector } from "src/dialogs/paywall/scripting-connector";
import { SensorDataPaywallConnector } from "src/dialogs/paywall/sensor-data-connector";
import { ElevationTileErrorsDialog } from "src/dialogs/elevation-tile-errors";
import { GisImportErrorsDialog } from "src/dialogs/gis-import-errors";
import { ActivatingTrialDialog } from "src/dialogs/activating-trial";
import { WaitingForPaymentDialog } from "src/dialogs/waiting-for-payment";
import { ExportAssetDataDialog } from "src/dialogs/export-asset-data";
import { OpenDataTablesDialog } from "src/dialogs/open-data-tables";
import { ExportSimulationResultsDialog as ExportTimeSeriesDialog } from "src/dialogs/export-simulation-results";
import { FirstScenarioDialog } from "src/dialogs/first-scenario";
import { CustomGraphDialog } from "src/dialogs/custom-graph-dialog";
import { PriorityAccessDialog } from "src/dialogs/priority-access";
import { AllocateCustomerPointsDialog } from "src/dialogs/allocate-customer-points";
import { RecalculateAllElevationsConfirmDialog } from "src/dialogs/recalculate-all-elevations-confirm-dialog";
import { RecomputeElevationsProgressDialog } from "src/dialogs/recompute-elevations-progress-dialog";
import { AllocateCustomerPointsWarningDialog } from "src/dialogs/allocate-customer-points-warning";
import { PreSimulationChecksDialog } from "src/dialogs/pre-simulation-checks";
import { ImportZonesDialog } from "src/dialogs/import-zones-wizard";

export const Dialogs = memo(function Dialogs() {
  const [dialog, setDialogState] = useAtom(dialogAtom);
  const recoverableSessions = useAtomValue(recoverableSessionsAtom);
  const hasRecoverableSession = recoverableSessions.length > 0;
  const userTracking = useUserTracking();
  const onClose = useCallback(() => {
    setDialogState(null);
  }, [setDialogState]);

  const previousDialog = useRef<dialogState.DialogState>(null);

  if (dialog === null) return null;

  if (dialog.type === "appLoadFailed") {
    return <AppLoadFailedDialog modal={dialog} />;
  }

  if (dialog.type === "dbUnavailable") {
    return <DbUnavailableDialog />;
  }

  if (previousDialog.current !== dialog && !!dialog) {
    if (previousDialog.current?.type !== dialog.type) {
      if (dialog.type === "welcome" && !hasRecoverableSession) {
        userTracking.capture({ name: "welcome.seen" });
      }
      if (dialog.type === "unsavedChanges") {
        userTracking.capture({ name: "unsavedChanges.seen" });
      }
      if (dialog.type === "inpMissingCoordinates") {
        userTracking.capture({ name: "missingCoordinates.seen" });
      }
      if (dialog.type === "inpMalformedCoordinates") {
        userTracking.capture({ name: "malformedCoordinates.seen" });
      }
      if (dialog.type === "networkProjection") {
        userTracking.capture({
          name: "networkProjection.seen",
          source: dialog.source,
        });
      }
      if (dialog.type === "inpIssues") {
        userTracking.capture({ name: "inpIssues.seen" });
      }
      if (dialog.type === "convertModelFailed") {
        userTracking.capture({ name: "convertModelFailed.seen" });
      }
      if (dialog.type === "convertModelIssues") {
        userTracking.capture({ name: "convertModelIssues.seen" });
      }
      if (dialog.type === "simulationSummary") {
        userTracking.capture({
          name: "simulationSummary.seen",
          status: dialog.status,
          duration: dialog.duration,
          qualityType: dialog.qualityType,
        });
      }
      if (dialog.type === "simulationOutOfMemory") {
        userTracking.capture({ name: "simulationOutOfMemory.seen" });
      }
      if (dialog.type === "simulationStorageError") {
        userTracking.capture({
          name: "simulationStorageError.seen",
          kind: dialog.kind,
        });
      }
      if (dialog.type === "simulationStorageFull") {
        userTracking.capture({
          name: "simulationStorageError.seen",
          kind: "quota",
        });
      }
      if (dialog.type === "unexpectedError") {
        userTracking.capture({ name: "unexpectedError.seen" });
      }
      if (dialog.type === "featurePaywall") {
        userTracking.capture({
          name: "paywall.seen",
          feature: dialog.feature,
          type: "paywall",
        });
      }
      if (dialog.type === "upgrade") {
        userTracking.capture({
          name: "upgradeDialog.seen",
          source: dialog.source ?? "upgrade",
          sourceFeature: dialog.feature ?? "upgradeMenu",
        });
      }
      if (dialog.type === "priorityAccess") {
        userTracking.capture({
          name: "priorityAccess.seen",
          featureName: dialog.featureName,
        });
      }
    }
    previousDialog.current = dialog;
  }

  if (dialog.type === "createNew") {
    return <CreateNewDialog source={dialog.source} />;
  }
  if (dialog.type === "simulationReport") {
    return <SimulationReportDialog />;
  }
  if (dialog.type === "simulationSettings") {
    return <SimulationSettingsDialog />;
  }
  if (dialog.type === "simulationSummary") {
    return <SimulationSummaryDialog modal={dialog} onClose={onClose} />;
  }
  if (dialog.type === "simulationOutOfMemory") {
    return <SimulationOutOfMemoryDialog onClose={onClose} />;
  }
  if (dialog.type === "simulationStorageError") {
    return <SimulationStorageErrorDialog onClose={onClose} />;
  }
  if (dialog.type === "simulationStorageFull") {
    return <SimulationStorageFullDialog modal={dialog} onClose={onClose} />;
  }
  if (dialog.type === "importCustomerPointsWizard") {
    return <ImportCustomerPointsWizard isOpen={true} onClose={onClose} />;
  }
  if (dialog.type === "importSensorData") {
    return <ImportSensorDataDialog onClose={onClose} />;
  }
  if (dialog.type === "importSensorDataWarning") {
    return (
      <ImportSensorDataWarningDialog
        onContinue={dialog.onContinue}
        onClose={onClose}
      />
    );
  }
  if (dialog.type === "allocateCustomerPoints") {
    return <AllocateCustomerPointsDialog isOpen={true} onClose={onClose} />;
  }
  if (dialog.type === "recalculateAllElevationsConfirm") {
    return (
      <RecalculateAllElevationsConfirmDialog
        onConfirm={dialog.onConfirm}
        onClose={onClose}
      />
    );
  }
  if (dialog.type === "recomputeElevationsProgress") {
    return (
      <RecomputeElevationsProgressDialog modal={dialog} onClose={onClose} />
    );
  }
  if (dialog.type === "allocateCustomerPointsWarning") {
    return (
      <AllocateCustomerPointsWarningDialog
        onImport={dialog.onImport}
        onClose={onClose}
      />
    );
  }
  if (dialog.type === "preSimulationChecks") {
    return <PreSimulationChecksDialog modal={dialog} onClose={onClose} />;
  }
  if (dialog.type === "unexpectedError") {
    return <UnexpectedErrorDialog modal={dialog} onClose={onClose} />;
  }
  if (dialog.type === "changeNotApplied") {
    return <ChangeNotAppliedDialog onClose={onClose} />;
  }
  if (dialog.type === "welcome") {
    if (!hasRecoverableSession) return <WelcomeDialog />;

    return <SessionRecoveryDialog />;
  }
  if (dialog.type === "loading") {
    return <LoadingDialog />;
  }
  if (dialog.type === "simulationProgress") {
    return <SimulationProgressDialog modal={dialog} />;
  }
  if (dialog.type === "openProjectProgress") {
    return <OpenProjectProgressDialog modal={dialog} />;
  }
  if (dialog.type === "loadingScenario") {
    return <LoadingScenarioDialog modal={dialog} />;
  }
  if (dialog.type === "rebuildStorageProgress") {
    return <RebuildStorageProgressDialog modal={dialog} onClose={onClose} />;
  }
  if (dialog.type === "scriptRun") {
    return <ScriptRunDialog onClose={onClose} />;
  }
  if (dialog.type === "controls") {
    return <ControlsDialog />;
  }
  if (dialog.type === "patternsLibrary") {
    return (
      <PatternsDialog
        initialPatternId={dialog.initialPatternId}
        initialSection={dialog.initialSection}
      />
    );
  }
  if (dialog.type === "demandAdjustments") {
    return <DemandAdjustmentsDialog />;
  }
  if (dialog.type === "pipeLibrary") {
    return <PipeLibraryDialog />;
  }
  if (dialog.type === "pumpLibrary") {
    return (
      <PumpLibraryDialog
        initialCurveId={dialog.initialCurveId}
        initialSection={dialog.initialSection}
      />
    );
  }
  if (dialog.type === "curveLibrary") {
    return (
      <CurveLibraryDialog
        initialCurveId={dialog.initialCurveId}
        initialSection={dialog.initialSection}
      />
    );
  }
  if (dialog.type === "customAttributes") {
    return (
      <CustomAttributesDialog initialAssetType={dialog.initialAssetType} />
    );
  }

  if (dialog.type === "upgrade") {
    return <UpgradeDialog feature={dialog.feature} source={dialog.source} />;
  }

  if (dialog.type === "featurePaywall") {
    if (dialog.feature === "scenarios") {
      return <ScenariosPaywallConnector onClose={onClose} />;
    }
    if (dialog.feature === "manageScenarios") {
      return (
        <ScenariosPaywallConnector
          feature="manageScenarios"
          onClose={onClose}
        />
      );
    }
    if (dialog.feature === "customLayers") {
      return <CustomLayersPaywallConnector onClose={onClose} />;
    }
    if (dialog.feature === "pipeLibrary") {
      return <PipeLibraryPaywallConnector onClose={onClose} />;
    }
    if (dialog.feature === "customAttributes") {
      return <CustomAttributesPaywallConnector onClose={onClose} />;
    }
    if (dialog.feature === "convertModel") {
      return <ConvertModelPaywallConnector onClose={onClose} />;
    }
    if (dialog.feature === "modelBuilder") {
      return <ModelBuilderPaywallConnector onClose={onClose} />;
    }
    if (dialog.feature === "runScripts" || dialog.feature === "editScripts") {
      return (
        <ScriptingPaywallConnector feature={dialog.feature} onClose={onClose} />
      );
    }
    if (dialog.feature === "sensorData") {
      return <SensorDataPaywallConnector onClose={onClose} />;
    }
    return <ElevationsPaywallConnector onClose={onClose} />;
  }

  if (dialog.type === "elevationTileErrors") {
    return (
      <ElevationTileErrorsDialog
        totalCount={dialog.totalCount}
        errors={dialog.errors}
        onClose={onClose}
      />
    );
  }

  if (dialog.type === "gisImportErrors") {
    return (
      <GisImportErrorsDialog
        totalCount={dialog.totalCount}
        errors={dialog.errors}
        onClose={onClose}
      />
    );
  }

  if (dialog.type === "activatingTrial") {
    return <ActivatingTrialDialog />;
  }

  if (dialog.type === "waitingForPayment") {
    return <WaitingForPaymentDialog />;
  }

  if (dialog.type === "firstScenario") {
    return (
      <FirstScenarioDialog onConfirm={dialog.onConfirm} onClose={onClose} />
    );
  }

  if (dialog.type === "exportAssetData") {
    return <ExportAssetDataDialog onClose={onClose} />;
  }

  if (dialog.type === "openDataTables") {
    return <OpenDataTablesDialog onClose={onClose} />;
  }

  if (dialog.type === "exportTimeSeries") {
    return <ExportTimeSeriesDialog onClose={onClose} />;
  }

  if (dialog.type === "customGraph") {
    return <CustomGraphDialog onClose={onClose} />;
  }

  if (dialog.type === "priorityAccess") {
    return (
      <PriorityAccessDialog
        featureName={dialog.featureName}
        onClose={onClose}
      />
    );
  }

  if (dialog.type === "importZones") {
    return <ImportZonesDialog onClose={onClose} />;
  }

  if (dialog.type === "importZonesWarning") {
    return (
      <ImportZonesWarningDialog
        onContinue={dialog.onContinue}
        onClose={onClose}
      />
    );
  }

  if (dialog.type === "networkProjection") {
    return (
      <NetworkProjectionDialog
        source={dialog.source}
        previewGeoJson={dialog.previewGeoJson}
        onImportWithProjection={dialog.onImportWithProjection}
        filename={dialog.filename}
        flowUnits={dialog.flowUnits}
        initialProjection={dialog.initialProjection}
        suggestedXyScale={dialog.suggestedXyScale}
      />
    );
  }

  const content = match(dialog)
    .with({ type: "unsavedChanges" }, ({ onContinue }) => (
      <UnsavedChangesDialog onContinue={onContinue} onClose={onClose} />
    ))
    .with({ type: "alertInpOutput" }, ({ onContinue }) => (
      <AlertInpOutputDialog onContinue={onContinue} onClose={onClose} />
    ))
    .with({ type: "alertExportInp" }, ({ onSaveProject, onExportAnyway }) => (
      <AlertExportInpDialog
        onSaveProject={onSaveProject}
        onExportAnyway={onExportAnyway}
        onClose={onClose}
      />
    ))
    .with({ type: "projectSavedInfo" }, ({ onConfirm, onCancel }) => (
      <ProjectSavedInfoDialog
        onConfirm={onConfirm}
        onCancel={onCancel}
        onClose={onClose}
      />
    ))
    .with({ type: "fileFormatUpdated" }, () => (
      <FileFormatUpdatedDialog onClose={onClose} />
    ))
    .with({ type: "alertNetworkRequired" }, () => (
      <AlertNetworkRequiredDialog onClose={onClose} />
    ))
    .with({ type: "earlyAccess" }, ({ onContinue, afterSignupUrl }) => (
      <EarlyAccessDialog
        onContinue={onContinue}
        afterSignupUrl={afterSignupUrl}
      />
    ))
    .with({ type: "importCustomerPointsWarning" }, ({ onContinue }) => (
      <ImportCustomerPointsWarningDialog
        onContinue={onContinue}
        onClose={onClose}
      />
    ))
    .with({ type: "invalidFilesError" }, () => (
      <InvalidFilesErrorDialog onClose={onClose} />
    ))
    .with({ type: "fileReadError" }, ({ fileName }) => (
      <FileReadErrorDialog fileName={fileName} onClose={onClose} />
    ))
    .with({ type: "cheatsheet" }, () => <CheatsheetDialog />)
    .with({ type: "inpIssues" }, ({ issues, onAfterClose }) => (
      <InpIssuesDialog
        issues={issues}
        onClose={() => {
          onClose();
          onAfterClose?.();
        }}
      />
    ))
    .with({ type: "inpMissingCoordinates" }, ({ issues }) => (
      <MissingCoordinatesDialog issues={issues} onClose={onClose} />
    ))
    .with({ type: "inpMalformedCoordinates" }, ({ issues }) => (
      <MalformedCoordinatesDialog issues={issues} onClose={onClose} />
    ))
    .with({ type: "convertModelFailed" }, ({ issues }) => (
      <ConvertModelFailedDialog issues={issues} onClose={onClose} />
    ))
    .with({ type: "convertModelWizard" }, ({ picked }) => (
      <ConvertModelWizardDialog picked={picked} onClose={onClose} />
    ))
    .with({ type: "convertModelIssues" }, ({ issues }) => (
      <ConvertModelIssuesDialog issues={issues} onClose={onClose} />
    ))
    .with(
      { type: "deleteScenarioConfirmation" },
      ({ scenarioId, scenarioName, onConfirm }) => (
        <DeleteScenarioConfirmationDialog
          scenarioId={scenarioId}
          scenarioName={scenarioName}
          onConfirm={onConfirm}
          onClose={onClose}
        />
      ),
    )
    .with({ type: "deleteScriptConfirmation" }, ({ scriptId, scriptName }) => (
      <DeleteScriptConfirmationDialog
        scriptId={scriptId}
        scriptName={scriptName}
        onClose={onClose}
      />
    ))
    .with({ type: "deleteSelectionSetGroupConfirmation" }, ({ groupId }) => (
      <DeleteSelectionSetGroupConfirmationDialog
        groupId={groupId}
        onClose={onClose}
      />
    ))
    .with(
      { type: "renameScenario" },
      ({ scenarioId, currentName, onConfirm }) => (
        <RenameScenarioDialog
          scenarioId={scenarioId}
          currentName={currentName}
          onConfirm={onConfirm}
          onClose={onClose}
        />
      ),
    )
    .with({ type: "saveMapThemeAsNew" }, () => (
      <SaveMapThemeAsNewDialog onClose={onClose} />
    ))
    .with({ type: "renameMapTheme" }, ({ themeId }) => (
      <RenameMapThemeDialog themeId={themeId} onClose={onClose} />
    ))
    .with({ type: "deleteMapThemeConfirmation" }, ({ themeId }) => (
      <DeleteMapThemeConfirmationDialog themeId={themeId} onClose={onClose} />
    ))
    .with({ type: "scenarioSignIn" }, ({ source }) => (
      <ScenarioSignInDialog source={source} onClose={onClose} />
    ))
    .exhaustive();

  return content;
});
