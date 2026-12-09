import clsx from "clsx";
import { Table } from "@tanstack/react-table";
import { DataGridVariant, ExtraRow } from "../types";
import { FIXED_COLUMN_SIZE } from "./dimensions";

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

export const isolatedFromGrid = {
  onKeyDown: stop,
  onCopy: stop,
  onCut: stop,
  onPaste: stop,
  onFocus: stop,
  onMouseDown: stop,
  onDoubleClick: stop,
  onContextMenu: stop,
};

type ExtraRowsProps<TData> = {
  table: Table<TData>;
  rows: ExtraRow[];
  variant: DataGridVariant;
  showGutterColumn: boolean;
  showActionsColumn: boolean;
  scrollbarGap?: number;
};

export function ExtraRows<TData>({
  table,
  rows,
  variant,
  showGutterColumn,
  showActionsColumn,
  scrollbarGap,
}: ExtraRowsProps<TData>) {
  const isForm = variant === "form";
  return (
    <div {...isolatedFromGrid}>
      {rows.map((row) => {
        let pinnedLeftCursor = showGutterColumn ? FIXED_COLUMN_SIZE : 0;
        return (
          <div
            key={row.id}
            role="presentation"
            className={clsx(
              "flex shrink-0 min-w-full w-max",
              isForm ? "bg-base" : "bg-panel",
              row.className,
            )}
          >
            {showGutterColumn && (
              <div
                className={clsx(
                  "shrink-0 w-8 sticky left-0 z-10 bg-inherit",
                  isForm ? "h-10" : "h-8",
                )}
              />
            )}
            {table.getVisibleLeafColumns().map((column) => {
              const content = row.cells[column.id];
              const isPinnedLeft = column.getIsPinned() === "left";
              const left = isPinnedLeft ? pinnedLeftCursor : undefined;
              if (isPinnedLeft) pinnedLeftCursor += column.getSize();
              return (
                <div
                  key={column.id}
                  role="presentation"
                  className={clsx(
                    "shrink-0 text-size-base",
                    isForm ? "h-10 p-1" : "h-8",
                    { grow: !column.getCanResize() },
                    isPinnedLeft && "sticky z-5 bg-inherit",
                  )}
                  style={{
                    width: column.getSize(),
                    minWidth: column.getSize(),
                    ...(isPinnedLeft ? { left } : undefined),
                  }}
                >
                  {typeof content === "string" ||
                  typeof content === "number" ? (
                    <div className="h-full flex items-center px-2 border border-transparent tabular-nums truncate">
                      {content}
                    </div>
                  ) : (
                    content
                  )}
                </div>
              );
            })}
            {showActionsColumn && (
              <div
                className={clsx(
                  "shrink-0 w-8 sticky right-0 z-10 bg-inherit",
                  isForm ? "h-10" : "h-8",
                )}
              />
            )}
            {!!scrollbarGap && (
              <div className="shrink-0" style={{ width: scrollbarGap }} />
            )}
          </div>
        );
      })}
    </div>
  );
}
