import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type ColumnDef, useReactTable } from "@tanstack/react-table";
import { getLazyCoreRowModel } from "./models/lazy-core-row-model";
import { getLazyStickySortedRowModel } from "./models/lazy-sticky-sorted-row-model";
import { GridBusyProvider } from "./shared/grid-busy";
import { RingSpinner } from "src/components/ring-spinner";
import { notify } from "src/components/notifications";
import { useTranslate } from "src/hooks/use-translate";
import { WarningIcon } from "src/icons";
import {
  DataGridVariant,
  RowAction,
  GridSelection,
  SelectedCells,
  CellContextAction,
  GutterContextAction,
  GridColumn,
} from "./types";
import { useGridBusyState, useGridEditing, useMouseSelection } from "./hooks";
import {
  CellEditingFeature,
  CellRangeSelectionFeature,
  CellRenderingFeature,
  ClipboardFeature,
  ColumnSizingFeature,
  CustomHeaderActionsFeature,
  DefaultValueFeature,
  LazyRowModelFeature,
  type ClipboardCopyInfo,
  type ClipboardPasteInfo,
  type CopySelectionOptions,
} from "./features";
import type { CellPosition } from "./types";
import { InlineGrid, GridRef, VirtualGrid, AddRowButton } from "./shared";
import { defaultPatchRow, type PatchRowFn } from "./utils/patch-row";
import { resolveDataIndex, resolveVisualIndex } from "./utils/data-index";
import type { DataGridState, ExtraRow } from "./types";
import {
  captureGridState,
  restoreGridScroll,
  toInitialTableState,
} from "./utils/grid-state";

export type DataGridRef = {
  selectCells: (options?: {
    colIndex?: number;
    rowIndex?: number;
    extend?: boolean;
  }) => void;
  clearSelection: () => void;
  focusRow: (dataIndex: number) => void;
  copySelection: (options?: CopySelectionOptions) => Promise<void>;
  captureState: () => DataGridState;
  selection: GridSelection | null;
};

type DataGridProps<TData extends Record<string, unknown>> = {
  data: TData[];
  columns: GridColumn<TData>[];
  onChange: (data: TData[]) => void | Promise<void>;
  createRow: () => TData;
  readOnly?: boolean;
  resizable?: boolean;
  minColumnSizePx?: number;
  emptyState?: React.ReactNode;
  rowActions?: RowAction[];
  cellContextActions?: CellContextAction<TData>[];
  gutterContextActions?: GutterContextAction<TData>[];
  addRowLabel?: string;
  gutterColumn?: "hidden" | "selection" | "numbered";
  onSelectionChange?: (selection: SelectedCells | null) => void;
  variant?: DataGridVariant;
  cellHasWarning?: (rowIndex: number, columnId: string) => boolean;
  autoAddNewRows?: boolean;
  sortable?: boolean;
  getRowId?: (row: TData, index: number) => string;
  onColumnSort?: (columnId: string, direction: "asc" | "desc") => void;
  includeHeadersOnCopy?: boolean;
  onCopy?: (info: ClipboardCopyInfo) => void;
  onPaste?: (info: ClipboardPasteInfo) => void;
  onDelete?: (rowsToDelete: TData[]) => void;
  pinnedColumns?: { left?: string[] };
  // Optional cap on how many rows a single copy or paste handles. Unset = no cap.
  maxClipboardRows?: number;
  patchRow?: PatchRowFn;
  initialGridState?: DataGridState;
  headerRows?: ExtraRow[];
  footerRows?: ExtraRow[];
  scrollFooter?: React.ReactNode;
};

const ignoreCellPointer = () => {};

const fieldNavigation = {
  root: { tabIndex: -1 },
  cells: {
    onCellMouseDown: ignoreCellPointer,
    onCellMouseEnter: ignoreCellPointer,
    onCellDoubleClick: ignoreCellPointer,
  },
};

const firstFieldInRow = (grid: HTMLElement | null, rowIndex: number) =>
  grid?.querySelector<HTMLElement>(
    `[role="row"][aria-rowindex="${rowIndex + 2}"] [role="gridcell"][aria-colindex] :is(input, button):not(:disabled)`,
  ) ?? null;

export const DataGrid = forwardRef(function DataGrid<
  TData extends Record<string, unknown>,
>(
  {
    data,
    columns,
    onChange,
    createRow,
    readOnly = false,
    resizable = false,
    minColumnSizePx = 50,
    emptyState,
    rowActions,
    cellContextActions,
    gutterContextActions,
    addRowLabel,
    gutterColumn = "hidden",
    onSelectionChange,
    variant = "spreadsheet",
    cellHasWarning,
    autoAddNewRows = false,
    sortable = false,
    getRowId,
    onColumnSort,
    includeHeadersOnCopy = false,
    onCopy,
    onPaste,
    onDelete,
    pinnedColumns,
    patchRow,
    maxClipboardRows,
    initialGridState,
    headerRows,
    footerRows,
    scrollFooter,
  }: DataGridProps<TData>,
  ref: React.ForwardedRef<DataGridRef>,
) {
  const gridRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<GridRef>(null);
  const focusFromPointerRef = useRef(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  const patchRowFn: PatchRowFn = patchRow ?? defaultPatchRow;

  const scrollElementRef = useRef<HTMLDivElement | null>(null);
  const scrollOffsetRef = useRef({ top: 0, left: 0 });
  const trackScrollOffset = useCallback(
    (offset: { top: number; left: number }) => {
      scrollOffsetRef.current = offset;
    },
    [],
  );

  const { isBusy, busyApi } = useGridBusyState();
  const translate = useTranslate();

  const table = useReactTable<TData>({
    data,
    columns: columns as ColumnDef<TData>[],
    getRowId,
    getCoreRowModel: getLazyCoreRowModel(),
    _features: [
      CellEditingFeature,
      CellRangeSelectionFeature,
      ClipboardFeature,
      CellRenderingFeature,
      ColumnSizingFeature,
      CustomHeaderActionsFeature,
      DefaultValueFeature,
      LazyRowModelFeature,
    ],
    // Clipboard feature options
    onDataChange: onChange,
    createRow,
    readOnly,
    onDelete,
    includeHeadersOnCopy,
    autoExtendOnPaste: autoAddNewRows,
    onClipboardCopy: onCopy,
    onClipboardPaste: onPaste,
    onCopyPermissionDenied: () =>
      notify({
        variant: "warning",
        size: "md",
        title: translate("clipboardPermissionDeniedTitle"),
        description: translate("clipboardCopyFailed"),
        Icon: WarningIcon,
      }),
    onCopyFocusLost: () =>
      notify({
        variant: "warning",
        size: "md",
        title: translate("clipboardPermissionDeniedTitle"),
        description: translate("clipboardCopyFocusLost"),
        Icon: WarningIcon,
      }),
    onPastePermissionDenied: () =>
      notify({
        variant: "warning",
        size: "md",
        title: translate("clipboardPasteDeniedTitle"),
        description: translate("clipboardPermissionDenied"),
        Icon: WarningIcon,
      }),
    onPasteUnsupported: () =>
      notify({
        variant: "warning",
        size: "md",
        title: translate("clipboardPasteDeniedTitle"),
        description: translate("clipboardPasteUnsupported"),
        Icon: WarningIcon,
      }),
    maxClipboardRows,
    patchRow: patchRowFn,
    // Column sizing options
    defaultColumn: {
      minSize: minColumnSizePx,
      size: 150,
      maxSize: Number.MAX_SAFE_INTEGER,
    },
    columnResizeMode: "onChange",
    enableColumnResizing: resizable,
    initialState: {
      columnPinning: { left: pinnedColumns?.left ?? [] },
      ...toInitialTableState(initialGridState, data.length),
    },
    // Data sorting options
    getSortedRowModel: getLazyStickySortedRowModel(),
    enableSorting: sortable,
    enableSortingRemoval: true,
    enableMultiSort: false,
  });

  useLayoutEffect(function restoreScroll() {
    restoreGridScroll(scrollElementRef.current, initialGridState);
    scrollOffsetRef.current = {
      top: scrollElementRef.current?.scrollTop ?? 0,
      left: scrollElementRef.current?.scrollLeft ?? 0,
    };
    // Restores once, from the state the panel was last closed with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeCell = table.getActiveCell();
  const selection = table.getSelection();
  const editMode = table.getEditMode();

  const isForm = variant === "form";

  const selectCells = useCallback(
    (options?: { colIndex?: number; rowIndex?: number; extend?: boolean }) => {
      if (isForm) return;
      const { colIndex, rowIndex } = options ?? {};
      const extend = options?.extend ?? false;
      const result = table.updateSelection({
        col: colIndex,
        row: rowIndex,
        extend,
      });
      if (!result) return;

      const { range, movingCorner } = result;
      const nextActiveCell: CellPosition = {
        col: colIndex !== undefined ? movingCorner.col : range.min.col,
        row: rowIndex !== undefined ? movingCorner.row : range.min.row,
      };

      const prevActive = table.getActiveCell();
      const isSingleCell =
        range.min.col === range.max.col && range.min.row === range.max.row;
      const activeMoved =
        !prevActive ||
        prevActive.col !== nextActiveCell.col ||
        prevActive.row !== nextActiveCell.row;
      if (activeMoved || !isSingleCell) {
        table.stopEditing();
      }

      table.setActiveCell(nextActiveCell);
    },
    [table, isForm],
  );

  const clearSelection = useCallback(() => {
    if (!table.getSelection() && !table.getActiveCell()) return;
    table.clearSelection();
    table.setActiveCell(null);
    table.stopEditing();
  }, [table]);

  const rowOrder = table.getLazyRowOrder();
  const lastNotifiedRef = useRef<SelectedCells | null>(null);
  useEffect(
    function notifySelectionChange() {
      if (!onSelectionChange) return;
      const next = selection
        ? toSelectedCells(selection, rowOrder.orderByDataIndex, data.length)
        : null;
      if (isSameSelectedCells(lastNotifiedRef.current, next)) return;
      lastNotifiedRef.current = next;
      onSelectionChange(next);
    },
    [selection, rowOrder, data.length, onSelectionChange],
  );

  const { handleCellMouseDown, handleCellMouseEnter } = useMouseSelection({
    editMode,
    selectCells,
  });

  const blurGrid = useCallback(() => {
    gridRef.current?.blur();
  }, []);

  const focusVisualRow = useCallback(
    (rowIndex: number) => {
      if (isForm) {
        firstFieldInRow(gridRef.current, rowIndex)?.focus();
        return;
      }
      const leafColumns = table.getVisibleLeafColumns();
      if (leafColumns.length === 0) return;
      gridRef.current?.focus();
      const dataIndex = resolveDataIndex(table, rowIndex);
      const firstEditableCol = leafColumns.findIndex(
        (col) => !col.isReadOnly(dataIndex),
      );
      const colIndex = firstEditableCol !== -1 ? firstEditableCol : 0;
      selectCells({ colIndex, rowIndex });
    },
    [table, selectCells, isForm],
  );

  const focusRow = useCallback(
    (dataIndex: number) => focusVisualRow(resolveVisualIndex(table, dataIndex)),
    [table, focusVisualRow],
  );

  const [addedFormRow, setAddedFormRow] = useState<number | null>(null);
  useEffect(
    function focusAddedFormRowOnceRendered() {
      if (addedFormRow === null) return;
      setAddedFormRow(null);
      focusRow(addedFormRow);
    },
    [addedFormRow, focusRow],
  );

  const handleAddRow = useCallback(() => {
    const currentData = dataRef.current;
    const newRow = createRow();
    void onChange([...currentData, newRow]);
    if (isForm) setAddedFormRow(currentData.length);
    else focusRow(currentData.length);
  }, [createRow, onChange, focusRow, isForm]);

  const handleEditingKeyDown = useGridEditing({
    table,
    selectCells,
    clearSelection,
    blurGrid,
    onAddRow: autoAddNewRows ? handleAddRow : undefined,
  });

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const wasPreventedBefore = e.defaultPrevented;
      rowsRef.current?.handleKeyDown(e);
      if (wasPreventedBefore || !e.defaultPrevented) {
        handleEditingKeyDown(e);
      }
    },
    [handleEditingKeyDown],
  );

  const wasEditingRef = useRef(false);
  useEffect(
    function refocusWhenEditingStops() {
      if (wasEditingRef.current && !editMode) {
        // After exiting edit mode the grid container should reclaim
        // keyboard focus so arrow navigation works. The only exception
        // is when focus currently sits on a boolean cell's checkbox —
        // checkboxes handle their own Space/Enter keys and shouldn't
        // be re-stolen. Other focusable cell elements (text inputs,
        // select buttons) don't have intrinsic grid-nav handling, so
        // the grid div takes over.
        const active = document.activeElement;
        const isCheckbox =
          active instanceof HTMLInputElement && active.type === "checkbox";
        if (!isCheckbox) {
          gridRef.current?.focus();
        }
      }
      wasEditingRef.current = !!editMode;
    },
    [editMode],
  );

  useImperativeHandle(
    ref,
    () => ({
      selectCells,
      clearSelection,
      focusRow,
      copySelection: table.copySelection,
      captureState: () => captureGridState(table, scrollOffsetRef.current),
      selection,
    }),
    [selectCells, clearSelection, focusRow, table, selection],
  );

  const handleCellDoubleClick = useCallback(
    (col: number) => {
      const column = table.getVisibleLeafColumns()[col];
      const rowIndex = table.getActiveCell()?.row ?? 0;
      if (column && !column.isReadOnly(resolveDataIndex(table, rowIndex))) {
        table.startEditing("full");
      }
    },
    [table],
  );

  const handleGutterClick = useCallback(
    (row: number, e: React.MouseEvent) => {
      selectCells({ rowIndex: row, extend: e.shiftKey });
    },
    [selectCells],
  );

  const handleCellContextMenu = useCallback(
    (col: number, row: number) => {
      if (!table.isCellSelected(col, row)) {
        selectCells({ colIndex: col, rowIndex: row });
      }
    },
    [table, selectCells],
  );

  const handleGutterContextMenu = useCallback(
    (row: number) => {
      const rowIsFullySelected =
        selection !== null &&
        selection.min.col === 0 &&
        selection.max.col === columns.length - 1 &&
        row >= selection.min.row &&
        row <= selection.max.row;
      if (!rowIsFullySelected) {
        selectCells({ rowIndex: row });
      }
    },
    [selection, selectCells, columns.length],
  );

  const handleCellChange = useCallback(
    (rowIndex: number, columnId: string, value: unknown) => {
      const newData = dataRef.current.slice();
      newData[rowIndex] = patchRowFn(newData[rowIndex], { [columnId]: value });
      dataRef.current = newData;
      void onChange(newData);
    },
    [onChange, patchRowFn],
  );

  const handleGridMouseDown = useCallback(() => {
    // The focus this pointer press triggers fires synchronously right after,
    // so handleFocus sees the flag set; the rAF resets it afterwards.
    focusFromPointerRef.current = true;
    requestAnimationFrame(() => {
      focusFromPointerRef.current = false;
    });
  }, []);

  const handleFocus = useCallback(
    (e: React.FocusEvent) => {
      if (activeCell || data.length === 0) return;
      // Only treat as a tab-into-the-grid when the grid div itself receives
      // focus. Inner-element focus (cell inputs, checkboxes) is handled by
      // the cell's own focus management; stealing it back to row 0 would
      // race with the click that just selected a cell.
      if (e.target !== gridRef.current) return;
      // A pointer press focuses the grid before its own click/mousedown
      // handler selects the target cell or column. Auto-selecting row 0 here
      // would scroll the grid, moving the target out from under the pending
      // click so it never lands. Let the pointer handlers do the selecting;
      // only keyboard Tab-in falls through to focusRow.
      if (focusFromPointerRef.current) return;
      focusVisualRow(0);
    },
    [activeCell, data.length, focusVisualRow],
  );

  const handleCopy = useCallback(
    (e: React.ClipboardEvent) => {
      if (!table.getSelection() || table.getEditMode()) return;
      e.preventDefault();
      // A big selection builds a large clipboard payload across frames, so show
      // the busy overlay through it (instant for small tables).
      busyApi.trackBusy(table.copySelection());
    },
    [table, busyApi],
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (!table.getSelection()) return;
      e.preventDefault();
      const text = e.clipboardData.getData("text/plain");
      table.stopEditing();
      busyApi.runBusyAsync(() => table.applyPaste(text));
    },
    [table, busyApi],
  );

  const handleEmptyAreaMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.target !== e.currentTarget) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const onScrollbar =
        e.clientX > rect.left + e.currentTarget.clientWidth ||
        e.clientY > rect.top + e.currentTarget.clientHeight;
      if (onScrollbar) {
        // Clicking/dragging the native scrollbar would otherwise blur the
        // grid container, which owns keyboard nav, copy/paste and Escape.
        // Prevent the default focus shift so the current cell range stays
        // usable while scrolling. preventDefault does not block the native
        // scrollbar drag itself.
        e.preventDefault();
        return;
      }
      clearSelection();
    },
    [clearSelection],
  );

  if (data.length === 0 && emptyState) {
    return emptyState as React.ReactElement;
  }

  const isScrolling = variant !== "inline";

  const cellNavigation = {
    root: {
      tabIndex: 0,
      "aria-multiselectable": true,
      onKeyDown: handleKeyDown,
      onMouseDown: handleGridMouseDown,
      onFocus: handleFocus,
      onCopy: handleCopy,
      onPaste: handlePaste,
    },
    cells: {
      onCellMouseDown: handleCellMouseDown,
      onCellMouseEnter: handleCellMouseEnter,
      onCellDoubleClick: handleCellDoubleClick,
    },
  };
  const navigation = isForm ? fieldNavigation : cellNavigation;

  const rowsProps = {
    table,
    columns,
    ...navigation.cells,
    onCellContextMenu: cellContextActions
      ? (col: number, row: number) => handleCellContextMenu(col, row)
      : undefined,
    onGutterClick: handleGutterClick,
    onGutterContextMenu: gutterContextActions
      ? (row: number) => handleGutterContextMenu(row)
      : undefined,
    onCellChange: handleCellChange,
    onEmptyAreaMouseDown: handleEmptyAreaMouseDown,
    onColumnHeaderClick: (col: number, e: React.MouseEvent) =>
      selectCells({ colIndex: col, extend: e.shiftKey }),
    onSelectAll: () => selectCells(),
    onColumnSort,
    selectCells,
    clearSelection,
    blurGrid,
    gutterColumn: gutterColumn !== "hidden",
    showRowNumbers: gutterColumn === "numbered",
    rowActions: readOnly ? undefined : rowActions,
    readOnly,
    variant,
    cellHasWarning,
    cellContextActions,
    gutterContextActions,
    headerRows,
    footerRows,
    scrollFooter,
  };

  return (
    <GridBusyProvider value={busyApi}>
      <div
        className={
          isScrolling
            ? "flex flex-col h-full text-size-base"
            : "flex flex-col text-size-base"
        }
      >
        <div
          ref={gridRef}
          role="grid"
          aria-rowcount={data.length}
          aria-colcount={columns.length}
          {...navigation.root}
          className={
            isScrolling
              ? "relative flex flex-col flex-1 min-h-0 outline-hidden"
              : "relative flex flex-col outline-hidden"
          }
          data-capture-escape-key
        >
          {isScrolling ? (
            <VirtualGrid
              ref={rowsRef}
              scrollElementRef={scrollElementRef}
              onScrollOffset={trackScrollOffset}
              {...rowsProps}
            />
          ) : (
            <InlineGrid ref={rowsRef} {...rowsProps} />
          )}
          {isBusy && (
            <div
              className="absolute inset-0 z-30 flex items-center justify-center bg-base/50"
              aria-hidden="true"
            >
              <RingSpinner size="lg" />
            </div>
          )}
        </div>

        {!readOnly && (
          <AddRowButton
            label={addRowLabel}
            onClick={handleAddRow}
            variant={variant}
          />
        )}
      </div>
    </GridBusyProvider>
  );
}) as <TData extends Record<string, unknown>>(
  props: DataGridProps<TData> & {
    ref?: React.Ref<DataGridRef>;
  },
) => React.ReactElement;

function toSelectedCells(
  selection: GridSelection,
  orderByDataIndex: Int32Array | null,
  rowCount: number,
): SelectedCells {
  const rowIndexes: number[] = [];
  const last = Math.min(selection.max.row, rowCount - 1);
  for (let visual = selection.min.row; visual <= last; visual++) {
    rowIndexes.push(orderByDataIndex ? orderByDataIndex[visual] : visual);
  }
  const columnIndexes: number[] = [];
  for (let col = selection.min.col; col <= selection.max.col; col++) {
    columnIndexes.push(col);
  }
  return { rowIndexes, columnIndexes };
}

const sameNumbers = (a: number[], b: number[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

function isSameSelectedCells(
  a: SelectedCells | null,
  b: SelectedCells | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    sameNumbers(a.rowIndexes, b.rowIndexes) &&
    sameNumbers(a.columnIndexes, b.columnIndexes)
  );
}
