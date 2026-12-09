import { RefObject, useEffect, useRef } from "react";
import { Table } from "@tanstack/react-table";
import { FIXED_COLUMN_SIZE } from "../shared/dimensions";

type Options<TData extends Record<string, unknown>> = {
  scrollRef: RefObject<HTMLDivElement | null>;
  table: Table<TData>;
  gutterColumn: boolean;
  rowHeight: number;
  bottomInset?: number;
};

export function useScrollActiveCellIntoView<
  TData extends Record<string, unknown>,
>({
  scrollRef,
  table,
  gutterColumn,
  rowHeight,
  bottomInset = 0,
}: Options<TData>) {
  const activeCell = table.getActiveCell();
  // Avoid triggering if last active cell is the same as new one.
  const activeCellKey = activeCell
    ? `${activeCell.row}:${activeCell.col}`
    : null;
  const lastScrolledKey = useRef<string | null>(null);
  const hasMounted = useRef(false);

  useEffect(
    function keepActiveCellInViewPort() {
      // On mount the cursor has not moved, so there is nothing to bring into
      // view — and scrolling here would discard a restored scroll position.
      if (!hasMounted.current) {
        hasMounted.current = true;
        lastScrolledKey.current = activeCellKey;
        return;
      }
      if (activeCellKey === lastScrolledKey.current) return;
      lastScrolledKey.current = activeCellKey;

      const container = scrollRef.current;
      if (!activeCell || !container) return;

      const rowTop = activeCell.row * rowHeight;
      const rowBottom = rowTop + rowHeight;

      const visibleTop = container.scrollTop;
      const visibleBottom =
        container.scrollTop + container.clientHeight - bottomInset;

      if (rowTop < visibleTop) {
        container.scrollTop = rowTop;
      } else if (rowBottom > visibleBottom) {
        container.scrollTop = rowBottom - container.clientHeight + bottomInset;
      }

      const gutterWidth = gutterColumn ? FIXED_COLUMN_SIZE : 0;
      const leafColumns = table.getAllLeafColumns();
      let colStart = gutterWidth;
      for (let i = 0; i < activeCell.col; i++) {
        colStart += leafColumns[i]?.getSize() ?? 100;
      }
      const colEnd = colStart + (leafColumns[activeCell.col]?.getSize() ?? 100);

      const scrollLeft = container.scrollLeft;
      const viewportWidth = container.clientWidth;

      if (colStart < scrollLeft + gutterWidth) {
        container.scrollLeft = colStart - gutterWidth;
      } else if (colEnd > scrollLeft + viewportWidth) {
        container.scrollLeft = colEnd - viewportWidth;
      }
    },
    [
      activeCellKey,
      activeCell,
      gutterColumn,
      table,
      scrollRef,
      rowHeight,
      bottomInset,
    ],
  );
}
