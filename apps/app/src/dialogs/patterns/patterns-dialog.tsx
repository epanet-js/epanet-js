import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { useAtomValue } from "jotai";
import { BaseDialog } from "../../components/dialog";
import { useTranslate } from "src/hooks/use-translate";
import { PatternSidebar } from "./pattern-sidebar";
import { PatternDetail } from "./pattern-detail";
import { useIsEditionBlocked } from "src/hooks/use-is-edition-blocked";
import {
  PatternMultipliers,
  Patterns,
  Pattern,
  PatternId,
  PatternType,
  deepClonePatterns,
  differentPatternsCount,
} from "src/hydraulic-model";
import { PatternsIcon } from "src/icons";
import {
  demandAdjustmentsDerivedAtom,
  stagingModelDerivedAtom,
  simulationSettingsDerivedAtom,
} from "src/state/derived-branch-state";
import { useModelTransaction } from "src/hooks/persistence/use-model-transaction";
import {
  type DemandAdjustment,
  type PatternUse,
  demandAdjustmentUsingPattern,
  findPatternUse,
} from "@epanet-js/hydraulic-model";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { notify } from "src/components/notifications";
import { useUserTracking } from "src/infra/user-tracking";
import { modelFactoriesAtom } from "src/state/model-factories";
import { changePatterns } from "@epanet-js/hydraulic-model-operations";
import { VerticalResizer } from "../vertical-resizer";
import { DialogActions, DialogActionsHandle } from "../dialog-actions-row";
import {
  ImportExportPatternsToolbar,
  PATTERNS_IMPORT_KEYS,
} from "./import-export-patterns-toolbar";
import type { ImportOutcome } from "src/components/import-outcome";
import { ImportOutcomeReport } from "src/components/import-outcome-report";

type PatternUpdate = Partial<Pick<Pattern, "label" | "multipliers" | "type">>;

export const PatternsDialog = ({
  initialPatternId,
  initialSection,
}: {
  initialPatternId?: PatternId;
  initialSection?: PatternType;
}) => {
  const translate = useTranslate();
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const userTracking = useUserTracking();
  const isEditionBlocked = useIsEditionBlocked();
  const { idPools } = useAtomValue(modelFactoriesAtom);
  const [selectedPatternId, setSelectedPatternId] = useState<PatternId | null>(
    initialPatternId ?? null,
  );
  const [editedPatterns, setEditedPatterns] = useState<Patterns>(() =>
    deepClonePatterns(hydraulicModel.patterns),
  );
  const [sidebarWidth, setSidebarWidth] = useState(224);
  const dialogActions = useRef<DialogActionsHandle>(null);

  const { timing, energyGlobalPatternId } = useAtomValue(
    simulationSettingsDerivedAtom,
  );
  const isDemandScalingOn = useFeatureFlag("FLAG_DEMAND_SCALING");
  const demandAdjustments = useAtomValue(demandAdjustmentsDerivedAtom);
  const hasPatterns = editedPatterns.size > 0;
  const patternTimestepSeconds = timing.patternTimestep;
  const totalDurationSeconds = timing.duration;
  const minPatternSteps =
    totalDurationSeconds > 0
      ? Math.ceil(totalDurationSeconds / patternTimestepSeconds)
      : 1;

  useEffect(
    function trackUncategorizedPatterns() {
      const uncategorizedCount = [...hydraulicModel.patterns.values()].filter(
        (p) => !p.type,
      ).length;
      if (uncategorizedCount === 0) return;
      userTracking.capture({
        name: "patterns.uncategorized",
        count: uncategorizedCount,
      });
    },
    [hydraulicModel.patterns, userTracking],
  );

  const getPatternMultipliers = useCallback(
    (patternId: PatternId): PatternMultipliers =>
      editedPatterns.get(patternId)?.multipliers ?? [],
    [editedPatterns],
  );

  const handlePatternChange = useCallback(
    (patternId: PatternId, updates: PatternUpdate) => {
      setEditedPatterns((prev) => {
        const existing = prev.get(patternId);
        if (!existing) return prev;
        const next = new Map(prev);
        next.set(patternId, { ...existing, ...updates });
        return next;
      });
      const property =
        "label" in updates
          ? "label"
          : "type" in updates
            ? "type"
            : "multipliers";
      userTracking.capture({ name: "pattern.changed", property });
    },
    [userTracking],
  );

  const handleAddPattern = useCallback(
    (
      label: string,
      multipliers: PatternMultipliers,
      source: "new" | "clone",
      type: PatternType = "demand",
    ): PatternId => {
      const id = idPools.newId("pattern");
      setEditedPatterns((prev) => {
        const patterns = new Map(prev);
        patterns.set(id, { id, label, multipliers, type });
        return patterns;
      });
      userTracking.capture({ name: "pattern.added", source });
      return id;
    },
    [userTracking, idPools],
  );

  const handleDeletePattern = useCallback(
    (patternId: PatternId) => {
      const usedBy = patternUser(
        translate,
        findPatternUse(hydraulicModel, patternId, energyGlobalPatternId),
        isDemandScalingOn
          ? demandAdjustmentUsingPattern(
              demandAdjustments.adjustments,
              patternId,
            )
          : undefined,
      );
      if (usedBy !== null) {
        notify({
          variant: "error",
          title: translate("patterns.deletePatternInUse"),
          description: usedBy,
        });
        return;
      }

      setEditedPatterns((prev) => {
        const next = new Map(prev);
        next.delete(patternId);
        return next;
      });
      if (selectedPatternId === patternId) {
        setSelectedPatternId(null);
      }
      userTracking.capture({ name: "pattern.deleted" });
    },
    [
      hydraulicModel,
      selectedPatternId,
      translate,
      userTracking,
      energyGlobalPatternId,
      isDemandScalingOn,
      demandAdjustments,
    ],
  );

  const { transact } = useModelTransaction();

  const unsavedChanges = useMemo(
    () => differentPatternsCount(hydraulicModel.patterns, editedPatterns),
    [hydraulicModel.patterns, editedPatterns],
  );

  const handleSave = useCallback(() => {
    transact(() => changePatterns(hydraulicModel, editedPatterns));
    userTracking.capture({
      name: "patterns.updated",
      count: unsavedChanges,
    });
  }, [hydraulicModel, editedPatterns, transact, userTracking, unsavedChanges]);

  const handleClose = useCallback(
    (hasUnsavedChanges: boolean) => {
      if (hasUnsavedChanges)
        userTracking.capture({ name: "patterns.discarded" });
    },
    [userTracking],
  );

  // The report takes over the empty state, so the import clears the selection
  // to make room for it, and the next selection puts the detail back.
  const [importOutcome, setImportOutcome] = useState<ImportOutcome | null>(
    null,
  );

  const handleImported = useCallback(
    (imported: Patterns | null, outcome: ImportOutcome) => {
      if (imported) setEditedPatterns(imported);
      setImportOutcome(outcome);
      setSelectedPatternId(null);
    },
    [],
  );

  const handleSelectPattern = useCallback((patternId: PatternId | null) => {
    setSelectedPatternId(patternId);
    setImportOutcome(null);
  }, []);

  // An import replaces the whole draft from a snapshot taken when it started,
  // so edits made while it runs would be silently overwritten.
  const [isImporting, setImporting] = useState(false);
  const isLocked = isEditionBlocked || isImporting;

  return (
    <BaseDialog
      title={translate("patterns.title")}
      size="xl"
      height="xxl"
      isOpen={true}
      onClose={() => dialogActions.current?.closeDialog()}
      footer={
        <DialogActions
          ref={dialogActions}
          onSave={handleSave}
          onClose={handleClose}
          readOnly={isLocked}
          hasChanges={!!unsavedChanges}
        />
      }
    >
      <div className="flex flex-col flex-1 min-h-0">
        <ImportExportPatternsToolbar
          patterns={editedPatterns}
          intervalSeconds={patternTimestepSeconds}
          onImported={handleImported}
          isImporting={isImporting}
          onImportingChange={setImporting}
          readOnly={isEditionBlocked}
        />
        <div className="flex-1 flex min-h-0">
          <div className="shrink-0 flex">
            <PatternSidebar
              width={sidebarWidth}
              patterns={editedPatterns}
              selectedPatternId={selectedPatternId}
              initialSection={initialSection}
              minPatternSteps={minPatternSteps}
              onSelectPattern={handleSelectPattern}
              onAddPattern={handleAddPattern}
              onChangePattern={handlePatternChange}
              onDeletePattern={handleDeletePattern}
              readOnly={isLocked}
            />
            <VerticalResizer
              width={sidebarWidth}
              onWidthChange={setSidebarWidth}
            />
          </div>
          <div className="flex-1 flex flex-col min-h-0 w-full ml-1">
            {importOutcome && (
              <div className="p-3 pl-0">
                <ImportOutcomeReport
                  outcome={importOutcome}
                  translationKeys={PATTERNS_IMPORT_KEYS}
                  onDismiss={() => setImportOutcome(null)}
                />
              </div>
            )}
            {selectedPatternId ? (
              <PatternDetail
                pattern={getPatternMultipliers(selectedPatternId)}
                patternType={editedPatterns.get(selectedPatternId)?.type}
                patternTimestepSeconds={patternTimestepSeconds}
                totalDurationSeconds={totalDurationSeconds}
                onChange={(multipliers) =>
                  handlePatternChange(selectedPatternId, { multipliers })
                }
                readOnly={isLocked}
              />
            ) : hasPatterns ? (
              <div className="flex-1 flex items-center justify-center p-2">
                <NoSelectionState />
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center p-2">
                <EmptyState readOnly={isLocked} />
              </div>
            )}
          </div>
        </div>
      </div>
    </BaseDialog>
  );
};

const patternUser = (
  translate: ReturnType<typeof useTranslate>,
  use: PatternUse | null,
  adjustment: DemandAdjustment | undefined,
): string | null => {
  if (use) {
    return "label" in use
      ? translate(`patterns.patternUsedBy.${use.kind}`, use.label)
      : translate(`patterns.patternUsedBy.${use.kind}`);
  }
  if (adjustment) {
    return translate(
      "patterns.patternUsedBy.demandAdjustment",
      adjustment.label,
    );
  }
  return null;
};

const NoSelectionState = () => {
  const translate = useTranslate();

  return (
    <div className="flex flex-col items-center justify-center px-4">
      <div className="text-subtle">
        <PatternsIcon size="2xl" />
      </div>
      <p className="text-size-base text-subtle text-center max-w-64 py-4">
        {translate("patterns.noSelection")}
      </p>
    </div>
  );
};

const EmptyState = ({ readOnly }: { readOnly: boolean }) => {
  const translate = useTranslate();

  return (
    <div className="flex flex-col items-center justify-center px-4">
      <div className="text-subtle">
        <PatternsIcon size="2xl" />
      </div>
      <p className="text-size-base font-semibold py-4 text-subtle">
        {translate("patterns.emptyTitle")}
      </p>
      {!readOnly && (
        <p className="text-size-base text-subtle text-center max-w-64">
          {translate("patterns.emptyDescription")}
        </p>
      )}
    </div>
  );
};
