import clsx from "clsx";
import { forwardRef, useCallback, useRef, useState } from "react";
import { Table } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  CellContextAction,
  DataGridVariant,
  GutterContextAction,
  ExtraRow,
  RowAction,
} from "../types";
import {
  useContainerHeight,
  useElementHeight,
  useContextMenuTarget,
  useGridKeyboard,
  useHeaderScrollSync,
  useScrollActiveCellIntoView,
  useScrollState,
} from "../hooks";
import { FIXED_COLUMN_SIZE, FORM_ROW_HEIGHT, ROW_HEIGHT } from "./dimensions";
import { GridHeader } from "./grid-header";
import { GridRef } from "./types";
import { GridContextMenuWrapper } from "./grid-context-menu-shell";
import { ScrollShadows } from "./scroll-shadows";
import { ExtraRows, isolatedFromGrid } from "./extra-rows";
import { VirtualRows } from "./virtual-rows";

export type VirtualGridProps<TData extends Record<string, unknown>> = {
  scrollElementRef?: React.MutableRefObject<HTMLDivElement | null>;
  onScrollOffset?: (offset: { top: number; left: number }) => void;
  table: Table<TData>;
  onCellMouseDown: (col: number, row: number, e: React.MouseEvent) => void;
  onCellMouseEnter: (col: number, row: number) => void;
  onCellDoubleClick: (col: number) => void;
  onCellContextMenu?: (col: number, row: number, e: React.MouseEvent) => void;
  onGutterClick: (row: number, e: React.MouseEvent) => void;
  onGutterContextMenu?: (row: number, e: React.MouseEvent) => void;
  onCellChange: (rowIndex: number, columnId: string, value: unknown) => void;
  onEmptyAreaMouseDown: (e: React.MouseEvent) => void;
  selectCells: (options?: {
    colIndex?: number;
    rowIndex?: number;
    extend?: boolean;
  }) => void;
  clearSelection: () => void;
  blurGrid: () => void;
  gutterColumn: boolean;
  showRowNumbers: boolean;
  rowActions?: RowAction[];
  readOnly: boolean;
  variant: DataGridVariant;
  cellHasWarning?: (rowIndex: number, columnId: string) => boolean;
  onColumnHeaderClick: (colIndex: number, e: React.MouseEvent) => void;
  onSelectAll: () => void;
  onColumnSort?: (columnId: string, direction: "asc" | "desc") => void;
  cellContextActions?: CellContextAction<TData>[];
  gutterContextActions?: GutterContextAction<TData>[];
  headerRows?: ExtraRow[];
  footerRows?: ExtraRow[];
  scrollFooter?: React.ReactNode;
};

export const VirtualGrid = forwardRef(function VirtualGrid<
  TData extends Record<string, unknown>,
>(
  {
    table,
    onCellMouseDown,
    onCellMouseEnter,
    onCellDoubleClick,
    onCellContextMenu,
    onGutterClick,
    onGutterContextMenu,
    onEmptyAreaMouseDown,
    onCellChange,
    selectCells,
    clearSelection,
    blurGrid,
    gutterColumn,
    showRowNumbers,
    rowActions,
    readOnly,
    variant,
    cellHasWarning,
    onColumnHeaderClick,
    onSelectAll,
    onColumnSort,
    cellContextActions,
    gutterContextActions,
    scrollElementRef,
    onScrollOffset,
    headerRows = [],
    footerRows = [],
    scrollFooter,
  }: VirtualGridProps<TData>,
  ref: React.ForwardedRef<GridRef>,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const headerScrollRef = useRef<HTMLDivElement | null>(null);
  const footerScrollRef = useRef<HTMLDivElement | null>(null);
  const [headerElement, setHeaderElement] = useState<HTMLDivElement | null>(
    null,
  );
  const [belowElement, setBelowElement] = useState<HTMLDivElement | null>(null);
  const headerHeight = useElementHeight(headerElement, "border");
  const belowHeight = useElementHeight(belowElement, "border") ?? 0;
  const attachHeader = useCallback((element: HTMLDivElement | null) => {
    headerScrollRef.current = element;
    setHeaderElement(element);
  }, []);

  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(
    null,
  );
  const viewportHeight = useElementHeight(scrollElement);

  const attachScrollElement = useCallback(
    (element: HTMLDivElement | null) => {
      scrollRef.current = element;
      if (scrollElementRef) scrollElementRef.current = element;
      setScrollElement(element);
    },
    [scrollElementRef],
  );

  const rowsHeight = useContainerHeight(containerRef);
  const scrollState = useScrollState(scrollRef);
  const syncHeaderScroll = useHeaderScrollSync(scrollRef, headerScrollRef);
  const syncFooterScroll = useHeaderScrollSync(scrollRef, footerScrollRef);
  const onScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      syncHeaderScroll();
      syncFooterScroll();
      const { scrollTop, scrollLeft } = event.currentTarget;
      onScrollOffset?.({ top: scrollTop, left: scrollLeft });
    },
    [syncHeaderScroll, syncFooterScroll, onScrollOffset],
  );

  const isForm = variant === "form";
  const rowHeight = isForm ? FORM_ROW_HEIGHT : ROW_HEIGHT;

  useScrollActiveCellIntoView({
    scrollRef,
    table,
    gutterColumn,
    rowHeight,
  });

  const visibleRowCount = viewportHeight
    ? Math.max(1, Math.floor(viewportHeight / rowHeight))
    : 10;

  useGridKeyboard({
    ref,
    table,
    selectCells,
    clearSelection,
    blurGrid,
    visibleRowCount,
    skipReadOnly: isForm,
  });

  const {
    menuTarget,
    clearMenuTarget,
    wrappedCellContextMenu,
    wrappedGutterContextMenu,
  } = useContextMenuTarget({ onCellContextMenu, onGutterContextMenu });

  const rowVirtualizer = useVirtualizer({
    count: table.getRowModel().rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 5,
  });

  const gutterWidth = gutterColumn ? FIXED_COLUMN_SIZE : 0;
  const actionsWidth = rowActions ? FIXED_COLUMN_SIZE : 0;
  // Sum widths of all left-pinned columns so the left scroll shadow lands
  // at the pinned block's right edge.
  const pinnedLeftWidth = table
    .getLeftLeafColumns()
    .reduce((sum, col) => sum + col.getSize(), 0);
  const isReady = rowsHeight !== undefined;

  return (
    <div
      ref={containerRef}
      className="flex-1 min-h-0 flex flex-col datagrid-scroll-container"
      style={{ visibility: isReady ? "visible" : "hidden" }}
    >
      <div
        ref={attachHeader}
        className={clsx(
          "shrink-0 overflow-hidden",
          !isForm && "border-t border-x border-base",
        )}
      >
        <GridHeader
          table={table}
          showGutterColumn={gutterColumn}
          showActionsColumn={!readOnly && !!rowActions}
          onColumnHeaderClick={onColumnHeaderClick}
          onSelectAll={onSelectAll}
          variant={variant}
          scrollbarGap={scrollState.scrollbarWidth}
          onColumnSort={onColumnSort}
        />
        {headerRows.length > 0 && (
          <ExtraRows
            table={table}
            rows={headerRows}
            variant={variant}
            showGutterColumn={gutterColumn}
            showActionsColumn={!readOnly && !!rowActions}
            scrollbarGap={scrollState.scrollbarWidth}
          />
        )}
      </div>

      <GridContextMenuWrapper
        table={table}
        cellContextActions={cellContextActions}
        gutterContextActions={gutterContextActions}
        readOnly={readOnly}
        menuTarget={menuTarget}
        onClose={clearMenuTarget}
      >
        <div
          ref={attachScrollElement}
          onMouseDown={onEmptyAreaMouseDown}
          onContextMenu={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
          onScroll={onScroll}
          className={clsx(
            "outline-hidden overflow-auto overscroll-none datagrid-scroll-area",
            isForm ? "flex-initial min-h-0" : "flex-1 border border-base",
          )}
        >
          <VirtualRows
            rowVirtualizer={rowVirtualizer}
            table={table}
            hasVerticalScroll={scrollState.hasVerticalScroll}
            onCellMouseDown={onCellMouseDown}
            onCellMouseEnter={onCellMouseEnter}
            onCellDoubleClick={onCellDoubleClick}
            onCellContextMenu={wrappedCellContextMenu}
            onGutterClick={onGutterClick}
            onGutterContextMenu={wrappedGutterContextMenu}
            onCellChange={onCellChange}
            gutterColumn={gutterColumn}
            showRowNumbers={showRowNumbers}
            rowActions={rowActions}
            readOnly={readOnly}
            variant={variant}
            cellHasWarning={cellHasWarning}
          />
        </div>
      </GridContextMenuWrapper>

      {(scrollFooter || footerRows.length > 0) && (
        <div
          ref={setBelowElement}
          className={clsx("flex flex-col", isForm ? "flex-1" : "shrink-0")}
        >
          {scrollFooter && (
            <div
              {...isolatedFromGrid}
              className={clsx("shrink-0", isForm && "border-t border-base")}
            >
              {scrollFooter}
            </div>
          )}
          {footerRows.length > 0 && (
            <div
              ref={footerScrollRef}
              className={clsx(
                "shrink-0 overflow-hidden mt-auto",
                !isForm && "border-x border-b border-base",
              )}
            >
              <ExtraRows
                table={table}
                rows={footerRows}
                variant={variant}
                showGutterColumn={gutterColumn}
                showActionsColumn={!readOnly && !!rowActions}
                scrollbarGap={scrollState.scrollbarWidth}
              />
            </div>
          )}
        </div>
      )}

      <ScrollShadows
        scrollState={scrollState}
        gutterWidth={gutterWidth}
        actionsWidth={actionsWidth}
        topInset={headerHeight ?? ROW_HEIGHT + headerRows.length * rowHeight}
        bottomInset={belowHeight}
        pinnedLeftWidth={pinnedLeftWidth}
      />
    </div>
  );
}) as <TData extends Record<string, unknown>>(
  props: VirtualGridProps<TData> & { ref?: React.Ref<GridRef> },
) => React.ReactElement;
