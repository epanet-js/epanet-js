import { useCallback, useEffect, useRef } from "react";
import { CellPosition, EditMode } from "../types";

type SelectOptions = { colIndex?: number; rowIndex?: number; extend?: boolean };

type UseRowsNavigationOptions = {
  activeCell: CellPosition | null;
  rowCount: number;
  colCount: number;
  editMode: EditMode;
  selectCells: (options?: SelectOptions) => void;
  clearSelection: () => void;
  blurGrid: () => void;
  visibleRowCount: number;
  navigableCols?: (row: number) => number[];
};

const allColumns = (colCount: number) =>
  Array.from({ length: colCount }, (_, col) => col);

export function useRowsNavigation({
  activeCell,
  rowCount,
  colCount,
  editMode,
  selectCells,
  clearSelection,
  blurGrid,
  visibleRowCount,
  navigableCols,
}: UseRowsNavigationOptions) {
  // Held arrow/page keys auto-repeat faster than React can commit on a slow
  // client, storming selection updates until React throws "Maximum update depth
  // exceeded". Apply the first move of a frame immediately (single presses stay
  // instant) and coalesce any further moves in that frame into one, capping the
  // update rate to ~one per animation frame.
  const pendingSelect = useRef<SelectOptions | null>(null);
  const rafId = useRef<number | null>(null);

  const navigate = useCallback(
    (options: SelectOptions) => {
      if (rafId.current !== null) {
        pendingSelect.current = options;
        return;
      }
      selectCells(options);
      rafId.current = requestAnimationFrame(function drainNavigation() {
        rafId.current = null;
        const next = pendingSelect.current;
        pendingSelect.current = null;
        if (next) navigate(next);
      });
    },
    [selectCells],
  );

  useEffect(
    () => () => {
      if (rafId.current !== null) cancelAnimationFrame(rafId.current);
    },
    [],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // In full edit mode, skip navigation - let arrow keys move cursor in input
      if (editMode === "full") {
        return;
      }

      const isMod = e.ctrlKey || e.metaKey;
      const colsFor = (row: number) =>
        navigableCols ? navigableCols(row) : allColumns(colCount);
      const activeCols = activeCell ? colsFor(activeCell.row) : [];
      const firstCol = activeCols[0] ?? 0;
      const lastCol = activeCols[activeCols.length - 1] ?? colCount - 1;
      const colBefore = (col: number) =>
        [...activeCols].reverse().find((c) => c < col);
      const colAfter = (col: number) => activeCols.find((c) => c > col);
      const atLeftEdge =
        !!activeCell && colBefore(activeCell.col) === undefined;
      const atRightEdge =
        !!activeCell && colAfter(activeCell.col) === undefined;

      // In quick edit mode, handle arrow keys but don't preventDefault
      // This lets the event bubble to use-grid-editing for commit handling
      const shouldPreventDefault = !editMode;

      switch (e.key) {
        case "ArrowUp":
          if (activeCell) {
            if (shouldPreventDefault) e.preventDefault();
            const newRow = Math.max(0, activeCell.row - 1);
            navigate({
              colIndex: activeCell.col,
              rowIndex: newRow,
              extend: e.shiftKey,
            });
          }
          break;

        case "ArrowDown":
          if (activeCell) {
            if (shouldPreventDefault) e.preventDefault();
            const newRow = Math.min(rowCount - 1, activeCell.row + 1);
            navigate({
              colIndex: activeCell.col,
              rowIndex: newRow,
              extend: e.shiftKey,
            });
          }
          break;

        case "ArrowLeft":
          if (activeCell && activeCols.length > 0) {
            if (shouldPreventDefault) e.preventDefault();
            const newCol = colBefore(activeCell.col) ?? firstCol;
            navigate({
              colIndex: newCol,
              rowIndex: activeCell.row,
              extend: e.shiftKey,
            });
          }
          break;

        case "ArrowRight":
          if (activeCell && activeCols.length > 0) {
            if (shouldPreventDefault) e.preventDefault();
            const newCol = colAfter(activeCell.col) ?? lastCol;
            navigate({
              colIndex: newCol,
              rowIndex: activeCell.row,
              extend: e.shiftKey,
            });
          }
          break;

        case "Home":
          e.preventDefault();
          if (isMod) {
            // Move to grid start
            const firstRowCols = colsFor(0);
            if (firstRowCols.length === 0) break;
            selectCells({
              colIndex: firstRowCols[0],
              rowIndex: 0,
              extend: e.shiftKey,
            });
          } else if (activeCell && activeCols.length > 0) {
            // Move to row start
            selectCells({
              colIndex: firstCol,
              rowIndex: activeCell.row,
              extend: e.shiftKey,
            });
          }
          break;

        case "End":
          e.preventDefault();
          if (isMod) {
            // Move to grid end
            const lastRowCols = colsFor(rowCount - 1);
            if (lastRowCols.length === 0) break;
            selectCells({
              colIndex: lastRowCols[lastRowCols.length - 1],
              rowIndex: rowCount - 1,
              extend: e.shiftKey,
            });
          } else if (activeCell && activeCols.length > 0) {
            // Move to row end
            selectCells({
              colIndex: lastCol,
              rowIndex: activeCell.row,
              extend: e.shiftKey,
            });
          }
          break;

        case "PageUp":
          if (activeCell) {
            e.preventDefault();
            const newRow = Math.max(0, activeCell.row - visibleRowCount);
            navigate({
              colIndex: activeCell.col,
              rowIndex: newRow,
              extend: e.shiftKey,
            });
          }
          break;

        case "PageDown":
          if (activeCell) {
            e.preventDefault();
            const newRow = Math.min(
              rowCount - 1,
              activeCell.row + visibleRowCount,
            );
            navigate({
              colIndex: activeCell.col,
              rowIndex: newRow,
              extend: e.shiftKey,
            });
          }
          break;

        case "Tab": {
          if (!activeCell) return; // Let browser handle

          const isTabOut =
            (e.shiftKey && atLeftEdge) || (!e.shiftKey && atRightEdge);

          if (isTabOut) {
            clearSelection();
            blurGrid();
            return; // Let browser handle tab out
          }

          e.preventDefault();
          const newCol = e.shiftKey
            ? (colBefore(activeCell.col) ?? firstCol)
            : (colAfter(activeCell.col) ?? lastCol);
          selectCells({ colIndex: newCol, rowIndex: activeCell.row });
          break;
        }

        case " ": // Space
          if (e.shiftKey && activeCell) {
            e.preventDefault();
            selectCells({ rowIndex: activeCell.row });
          } else if (isMod && activeCell) {
            e.preventDefault();
            selectCells({ colIndex: activeCell.col });
          }
          break;

        case "a":
        case "A":
          if (isMod) {
            e.preventDefault();
            selectCells();
          }
          break;

        // Let other keys bubble up to parent for editing handling
      }
    },
    [
      editMode,
      activeCell,
      rowCount,
      colCount,
      visibleRowCount,
      navigableCols,
      navigate,
      selectCells,
      clearSelection,
      blurGrid,
    ],
  );

  return handleKeyDown;
}
