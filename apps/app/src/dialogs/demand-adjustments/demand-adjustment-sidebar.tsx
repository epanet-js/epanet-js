import { useState, useRef, useMemo, useCallback } from "react";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type DemandAdjustmentId,
} from "@epanet-js/hydraulic-model";
import { useTranslate } from "src/hooks/use-translate";
import { AddIcon, CloseIcon, DuplicateIcon, RenameIcon } from "src/icons";
import {
  CollapsibleListSection,
  EditableListItem,
  ItemInput,
  NavigableList,
} from "src/components/list";
import type {
  ItemAction,
  NavItem,
  NavigableListHandle,
} from "src/components/list";

const SECTION = "demandAdjustments";

type ActionState =
  | { action: "creating" }
  | { action: "renaming"; id: DemandAdjustmentId }
  | { action: "cloning"; source: DemandAdjustment };

type DemandAdjustmentSidebarProps = {
  width: number;
  adjustments: DemandAdjustment[];
  selectedId: DemandAdjustmentId | null;
  isLabelAvailable: (label: string, excludeId?: DemandAdjustmentId) => boolean;
  onSelect: (id: DemandAdjustmentId | null) => void;
  onAdd: (label: string, source?: DemandAdjustment) => DemandAdjustmentId;
  onRename: (id: DemandAdjustmentId, label: string) => void;
  onDelete: (id: DemandAdjustmentId) => void;
  readOnly?: boolean;
};

export const DemandAdjustmentSidebar = ({
  width,
  adjustments,
  selectedId,
  isLabelAvailable,
  onSelect,
  onAdd,
  onRename,
  onDelete,
  readOnly = false,
}: DemandAdjustmentSidebarProps) => {
  const translate = useTranslate();
  const moreActionsLabel = translate("moreActions");
  const listRef = useRef<NavigableListHandle>(null);
  const [actionState, setActionState] = useState<ActionState | undefined>();

  const baseAdjustment = useMemo(
    (): DemandAdjustment => ({
      id: BASE_DEMAND_ADJUSTMENT_ID,
      label: translate("demandAdjustments.base"),
    }),
    [translate],
  );
  const listed = useMemo(
    () => [baseAdjustment, ...adjustments],
    [baseAdjustment, adjustments],
  );

  const navItems = useMemo(
    (): NavItem<string, DemandAdjustmentId>[] =>
      listed.map((adjustment) => ({ id: adjustment.id, section: SECTION })),
    [listed],
  );

  const focusedItem = useMemo(
    (): NavItem<string, DemandAdjustmentId> | undefined =>
      selectedId !== null ? { id: selectedId, section: SECTION } : undefined,
    [selectedId],
  );

  const clearActionState = () => {
    setActionState(undefined);
    requestAnimationFrame(() => listRef.current?.focus());
  };

  const handleSelectItem = useCallback(
    (item: NavItem<string, DemandAdjustmentId>) => onSelect(item.id ?? null),
    [onSelect],
  );

  const handleLabelCommit = (raw: string): boolean => {
    if (!actionState) return true;
    const label = raw.trim();
    const excludeId =
      actionState.action === "renaming" ? actionState.id : undefined;
    if (!isLabelAvailable(label, excludeId)) return true;

    if (actionState.action === "renaming") {
      onRename(actionState.id, label);
    } else {
      const source =
        actionState.action === "cloning" ? actionState.source : undefined;
      onSelect(onAdd(label, source));
    }

    clearActionState();
    return false;
  };

  const handleAction = (action: string, adjustment: DemandAdjustment) => {
    switch (action) {
      case "rename":
        return setActionState({ action: "renaming", id: adjustment.id });
      case "duplicate":
        return setActionState({ action: "cloning", source: adjustment });
      case "delete":
        clearActionState();
        onSelect(BASE_DEMAND_ADJUSTMENT_ID);
        onDelete(adjustment.id);
        return;
    }
  };

  const duplicateAction: ItemAction = {
    action: "duplicate",
    label: translate("duplicate"),
    icon: <DuplicateIcon size="sm" />,
  };

  const itemActions: ItemAction[] = [
    {
      action: "rename",
      label: translate("rename"),
      icon: <RenameIcon size="sm" />,
    },
    duplicateAction,
    {
      action: "delete",
      label: translate("delete"),
      icon: <CloseIcon size="sm" />,
      variant: "destructive",
    },
  ];

  return (
    <div className="shrink-0 flex flex-col gap-2" style={{ width }}>
      <NavigableList
        ref={listRef}
        navItems={navItems}
        focusedItem={focusedItem}
        onSelectItem={handleSelectItem}
        isNavBlocked={!!actionState}
      >
        <CollapsibleListSection
          sectionType={SECTION}
          title={translate("demandAdjustments.title")}
          count={listed.length}
          isFocused={false}
          action={{
            icon: <AddIcon />,
            label: translate("demandAdjustments.addDemandAdjustment"),
          }}
          onAction={() => setActionState({ action: "creating" })}
          readOnly={readOnly}
        >
          {listed.map((adjustment) => {
            const isBase = adjustment.id === BASE_DEMAND_ADJUSTMENT_ID;
            return (
              <EditableListItem
                key={adjustment.id}
                item={adjustment}
                isSelected={adjustment.id === selectedId}
                onSelect={() =>
                  handleSelectItem({ id: adjustment.id, section: SECTION })
                }
                actions={isBase ? [duplicateAction] : itemActions}
                onAction={handleAction}
                actionsLabel={moreActionsLabel}
                editLabelMode={getEditMode(actionState, adjustment.id)}
                onLabelChange={handleLabelCommit}
                placeholder={translate(
                  "demandAdjustments.demandAdjustmentName",
                )}
                onCancel={clearActionState}
                readOnly={readOnly}
              />
            );
          })}
          {actionState?.action === "creating" && (
            <ItemInput
              label={translate("demandAdjustments.demandAdjustmentName")}
              value=""
              placeholder={translate("demandAdjustments.demandAdjustmentName")}
              onCommit={handleLabelCommit}
              onCancel={clearActionState}
            />
          )}
        </CollapsibleListSection>
      </NavigableList>
    </div>
  );
};

const getEditMode = (
  actionState: ActionState | undefined,
  id: DemandAdjustmentId,
) => {
  if (actionState?.action === "renaming" && actionState.id === id)
    return "inline";
  if (actionState?.action === "cloning" && actionState.source.id === id)
    return "below";
  return null;
};
