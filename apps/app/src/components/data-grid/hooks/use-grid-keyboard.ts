import { ForwardedRef, useCallback, useImperativeHandle } from "react";
import { Table } from "@tanstack/react-table";
import { GridRef } from "../shared/types";
import { useRowsNavigation } from "./use-rows-navigation";
import { resolveDataIndex } from "../utils/data-index";

type Options<TData extends Record<string, unknown>> = {
  ref: ForwardedRef<GridRef>;
  table: Table<TData>;
  selectCells: (options?: {
    colIndex?: number;
    rowIndex?: number;
    extend?: boolean;
  }) => void;
  clearSelection: () => void;
  blurGrid: () => void;
  visibleRowCount: number;
  skipReadOnly?: boolean;
};

export function useGridKeyboard<TData extends Record<string, unknown>>({
  ref,
  table,
  selectCells,
  clearSelection,
  blurGrid,
  visibleRowCount,
  skipReadOnly = false,
}: Options<TData>) {
  const editableCols = useCallback(
    (row: number) => {
      const dataIndex = resolveDataIndex(table, row);
      return table
        .getVisibleLeafColumns()
        .flatMap((column, col) => (column.isReadOnly(dataIndex) ? [] : [col]));
    },
    [table],
  );

  const handleKeyDown = useRowsNavigation({
    activeCell: table.getActiveCell(),
    rowCount: table.getRowModel().rows.length,
    colCount: table.getVisibleLeafColumns().length,
    editMode: table.getEditMode(),
    selectCells,
    clearSelection,
    blurGrid,
    visibleRowCount,
    navigableCols: skipReadOnly ? editableCols : undefined,
  });

  useImperativeHandle(ref, () => ({ handleKeyDown }), [handleKeyDown]);
}
