import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  baseDemandAdjustment,
  type DemandDistribution,
  type PatternAverages,
  computePatternAverages,
  demandAdjustmentKinds,
  demandDistributionSteps,
} from "src/hydraulic-model/demand-adjustments";
import { useAtomValue } from "jotai";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustmentId,
  type DemandPatternKey,
  areDemandAdjustmentListsEqual,
  isDemandAdjustmentLabelAvailable,
  newDemandAdjustmentId,
  newDemandAdjustmentVersion,
} from "@epanet-js/hydraulic-model";
import { BaseDialog } from "../../components/dialog";
import { Loading } from "src/components/elements";
import { useTranslate } from "src/hooks/use-translate";
import { useIsEditionBlocked } from "src/hooks/use-is-edition-blocked";
import { useUserTracking } from "src/infra/user-tracking";
import { runSteps } from "src/infra/yield-to-main";
import { isAbortError } from "src/infra/abort";
import { captureError } from "src/infra/error-tracking";
import {
  demandAdjustmentsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import { useSaveDemandAdjustments } from "src/commands/demand-adjustments";
import { VerticalResizer } from "../vertical-resizer";
import { DialogActions, DialogActionsHandle } from "../dialog-actions-row";
import { DemandAdjustmentSidebar } from "./demand-adjustment-sidebar";
import { DemandAdjustmentEditor } from "./demand-adjustment-editor";
import { BaseDemandTable } from "./base-demand-table";

export const DemandAdjustmentsDialog = () => {
  const translate = useTranslate();
  const demandAdjustments = useAtomValue(demandAdjustmentsDerivedAtom);
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const saveDemandAdjustments = useSaveDemandAdjustments();
  const isEditionBlocked = useIsEditionBlocked();
  const userTracking = useUserTracking();
  const dialogActions = useRef<DialogActionsHandle>(null);
  const [sidebarWidth, setSidebarWidth] = useState(224);
  const [draft, setDraft] = useState<DemandAdjustment[]>(
    demandAdjustments.adjustments,
  );
  const [selectedId, setSelectedId] = useState<DemandAdjustmentId | null>(
    demandAdjustments.activeId,
  );
  const [rowKeysById, setRowKeysById] = useState<
    Record<DemandAdjustmentId, DemandPatternKey[]>
  >({});
  const handleRowKeysChange = useCallback(
    (id: DemandAdjustmentId, keys: DemandPatternKey[]) =>
      setRowKeysById((prev) => ({ ...prev, [id]: keys })),
    [],
  );

  const [demandStats, setDemandStats] = useState<{
    distribution: DemandDistribution;
    averages: PatternAverages;
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    runSteps(demandDistributionSteps(hydraulicModel), controller.signal)
      .then((distribution) =>
        setDemandStats({
          distribution,
          averages: computePatternAverages(
            distribution,
            hydraulicModel.patterns,
          ),
        }),
      )
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        captureError(error instanceof Error ? error : new Error(String(error)));
      });
    return () => controller.abort();
  }, [hydraulicModel]);

  const hasChanges = useMemo(
    () => !areDemandAdjustmentListsEqual(demandAdjustments.adjustments, draft),
    [demandAdjustments.adjustments, draft],
  );

  const baseLabel = translate("demandAdjustments.base");
  const isLabelAvailable = useCallback(
    (label: string, excludeId?: DemandAdjustmentId) =>
      isDemandAdjustmentLabelAvailable(draft, label, [baseLabel], excludeId),
    [draft, baseLabel],
  );

  const handleAdd = useCallback(
    (label: string, source?: DemandAdjustment): DemandAdjustmentId => {
      const id = newDemandAdjustmentId();
      setDraft((prev) => [
        ...prev,
        { ...source, id, label, version: newDemandAdjustmentVersion() },
      ]);
      userTracking.capture({
        name: "demandAdjustment.added",
        source: source ? "clone" : "new",
      });
      return id;
    },
    [userTracking],
  );

  const handleRename = useCallback(
    (id: DemandAdjustmentId, label: string) => {
      setDraft((prev) =>
        prev.map((adjustment) =>
          adjustment.id === id ? { ...adjustment, label } : adjustment,
        ),
      );
      userTracking.capture({ name: "demandAdjustment.renamed" });
    },
    [userTracking],
  );

  const handleChange = useCallback((changed: DemandAdjustment) => {
    setDraft((prev) =>
      prev.map((adjustment) =>
        adjustment.id === changed.id ? changed : adjustment,
      ),
    );
  }, []);

  const handleDelete = useCallback(
    (id: DemandAdjustmentId) => {
      setDraft((prev) => prev.filter((adjustment) => adjustment.id !== id));
      userTracking.capture({
        name: "demandAdjustment.deleted",
        wasActive: id === demandAdjustments.activeId,
      });
    },
    [userTracking, demandAdjustments.activeId],
  );

  const handleSave = useCallback(() => {
    saveDemandAdjustments(draft);
    userTracking.capture({
      name: "demandAdjustments.saved",
      adjustmentsCount: draft.length,
      kinds: [
        ...new Set(
          draft.flatMap((adjustment) => demandAdjustmentKinds(adjustment)),
        ),
      ],
    });
  }, [saveDemandAdjustments, draft, userTracking]);

  const handleClose = useCallback(
    (hadChanges: boolean) => {
      userTracking.capture({ name: "demandAdjustments.closed", hadChanges });
    },
    [userTracking],
  );

  const isBaseSelected = selectedId === BASE_DEMAND_ADJUSTMENT_ID;
  const selected: DemandAdjustment | undefined = isBaseSelected
    ? baseDemandAdjustment(baseLabel)
    : draft.find((adjustment) => adjustment.id === selectedId);

  return (
    <BaseDialog
      title={translate("demandAdjustments.title")}
      size="xl"
      height="xl"
      isOpen={true}
      onClose={() => dialogActions.current?.closeDialog()}
      footer={
        <DialogActions
          ref={dialogActions}
          onSave={handleSave}
          onClose={handleClose}
          readOnly={isEditionBlocked}
          hasChanges={hasChanges}
        />
      }
    >
      <div className="flex-1 flex min-h-0">
        <div className="shrink-0 flex">
          <DemandAdjustmentSidebar
            width={sidebarWidth}
            adjustments={draft}
            selectedId={selectedId}
            isLabelAvailable={isLabelAvailable}
            onSelect={setSelectedId}
            onAdd={handleAdd}
            onRename={handleRename}
            onDelete={handleDelete}
            readOnly={isEditionBlocked}
          />
          <VerticalResizer
            width={sidebarWidth}
            onWidthChange={setSidebarWidth}
          />
        </div>
        <div className="flex-1 flex flex-col min-h-0 w-full p-4 gap-2">
          {selected ? (
            <>
              <h3 className="text-size-base font-semibold">
                {translate("demandAdjustments.scaling")}
              </h3>
              {isBaseSelected && (
                <p className="text-size-base text-subtle">
                  {translate("demandAdjustments.baseDescription")}
                </p>
              )}
              {demandStats && isBaseSelected ? (
                <BaseDemandTable
                  distribution={demandStats.distribution}
                  averages={demandStats.averages}
                />
              ) : demandStats ? (
                <DemandAdjustmentEditor
                  key={selected.id}
                  distribution={demandStats.distribution}
                  averages={demandStats.averages}
                  adjustment={selected}
                  rowKeys={rowKeysById[selected.id]}
                  onRowKeysChange={(keys) =>
                    handleRowKeysChange(selected.id, keys)
                  }
                  readOnly={isEditionBlocked}
                  onChange={handleChange}
                />
              ) : (
                <Loading />
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <p className="text-size-base text-subtle text-center max-w-64">
                {translate("demandAdjustments.noSelection")}
              </p>
            </div>
          )}
        </div>
      </div>
    </BaseDialog>
  );
};
