import clsx from "clsx";
import { DataGridVariant, RowAction } from "../types";
import { ActionsCell } from "../cells/actions-cell";

type RowActionsCellProps = {
  rowIndex: number;
  dataIndex: number;
  rowActions?: RowAction[];
  variant: DataGridVariant;
  isLastRow: boolean;
  disabled?: boolean;
};

export function RowActionsCell({
  rowIndex,
  dataIndex,
  rowActions,
  variant,
  isLastRow,
  disabled = false,
}: RowActionsCellProps) {
  if (!rowActions) return null;

  const visibleActions = rowActions.filter(
    (action) => !action.hidden?.(dataIndex),
  );

  return (
    <div
      role="gridcell"
      onFocus={(e) => e.stopPropagation()}
      className={clsx(
        "sticky right-0 shrink-0 w-8 bg-base z-10",
        "border-r-0",
        variant === "form" ? "h-10 py-1 flex items-center" : "h-8",
        variant === "spreadsheet" ? "border-l" : "border-l-0",
        (variant === "inline" && rowIndex === 0) || variant === "form"
          ? "border-t"
          : "border-t-0",
        variant === "inline" || (variant === "spreadsheet" && !isLastRow)
          ? "border-b"
          : "border-b-0",
      )}
    >
      {visibleActions.length > 0 && (
        <ActionsCell
          rowIndex={dataIndex}
          actions={visibleActions}
          disabled={disabled}
          tabbable={variant === "form"}
        />
      )}
    </div>
  );
}
