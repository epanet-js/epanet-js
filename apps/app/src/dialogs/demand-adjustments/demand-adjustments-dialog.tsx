import { useCallback, useMemo, useRef, useState } from "react";
import { useAtomValue } from "jotai";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustmentId,
  areDemandAdjustmentListsEqual,
  isDemandAdjustmentLabelAvailable,
  newDemandAdjustmentId,
} from "@epanet-js/hydraulic-model";
import { BaseDialog } from "../../components/dialog";
import { useTranslate } from "src/hooks/use-translate";
import { useIsEditionBlocked } from "src/hooks/use-is-edition-blocked";
import { useUserTracking } from "src/infra/user-tracking";
import { demandAdjustmentsDerivedAtom } from "src/state/derived-branch-state";
import { useSaveDemandAdjustments } from "src/commands/demand-adjustments";
import { VerticalResizer } from "../vertical-resizer";
import { DialogActions, DialogActionsHandle } from "../dialog-actions-row";
import { DemandAdjustmentSidebar } from "./demand-adjustment-sidebar";

export const DemandAdjustmentsDialog = () => {
  const translate = useTranslate();
  const demandAdjustments = useAtomValue(demandAdjustmentsDerivedAtom);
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
      setDraft((prev) => [...prev, { ...source, id, label }]);
      userTracking.capture({
        name: "demandAdjustment.added",
        source: source ? "clone" : "new",
      });
      return id;
    },
    [userTracking],
  );

  const handleRename = useCallback((id: DemandAdjustmentId, label: string) => {
    setDraft((prev) =>
      prev.map((adjustment) =>
        adjustment.id === id ? { ...adjustment, label } : adjustment,
      ),
    );
  }, []);

  const handleDelete = useCallback((id: DemandAdjustmentId) => {
    setDraft((prev) => prev.filter((adjustment) => adjustment.id !== id));
  }, []);

  const handleSave = useCallback(() => {
    saveDemandAdjustments(draft);
    userTracking.capture({
      name: "demandAdjustments.saved",
      adjustmentsCount: draft.length,
    });
  }, [saveDemandAdjustments, draft, userTracking]);

  const handleClose = useCallback(
    (hadChanges: boolean) => {
      userTracking.capture({ name: "demandAdjustments.closed", hadChanges });
    },
    [userTracking],
  );

  const selected =
    selectedId === BASE_DEMAND_ADJUSTMENT_ID
      ? { label: baseLabel, isBase: true }
      : draft.find((adjustment) => adjustment.id === selectedId);

  return (
    <BaseDialog
      title={translate("demandAdjustments.title")}
      size="lg"
      height="xxl"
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
              <h3 className="text-size-base font-semibold">{selected.label}</h3>
              {"isBase" in selected && (
                <p className="text-size-base text-subtle">
                  {translate("demandAdjustments.baseDescription")}
                </p>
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
