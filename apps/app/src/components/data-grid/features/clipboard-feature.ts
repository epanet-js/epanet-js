import type {
  Column,
  RowData,
  Table,
  TableFeature,
} from "@tanstack/react-table";
import { defaultPatchRow, type PatchRowFn } from "../utils/patch-row";
import type { GridSelection } from "../types";
import { createTimeSlicer, waitForPaint } from "src/infra/yield-to-main";
import { enrichError, errorName } from "src/infra/errors";
import { captureError, captureWarning } from "src/infra/error-tracking";

export type CopySelectionOptions = {
  includeHeaders?: boolean;
};

export type ClipboardCopyInfo = {
  requestedRows: number;
  rows: number;
  cols: number;
  allRows: boolean;
  allCols: boolean;
  columnIds: string[];
  includeHeaders: boolean;
};

export type ClipboardPasteInfo = {
  requestedRows: number;
  rows: number;
  cols: number;
  allRows: boolean;
  allCols: boolean;
  columnIds: string[];
};

declare module "@tanstack/react-table" {
  interface TableOptionsResolved<TData extends RowData> {
    includeHeadersOnCopy?: boolean;
    autoExtendOnPaste?: boolean; // pasting extra content appends fresh rows
    maxClipboardRows?: number; // optional cap on rows a single copy/paste handles
    createRow?: () => TData;
    onClipboardCopy?: (info: ClipboardCopyInfo) => void;
    onClipboardPaste?: (info: ClipboardPasteInfo) => void;
    onCopyPermissionDenied?: () => void;
    onCopyFocusLost?: () => void;
    onPastePermissionDenied?: () => void;
    onPasteUnsupported?: () => void;
    onDataChange?: (data: TData[]) => void | Promise<void>;
    patchRow?: PatchRowFn;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    copyValue?: (value: TValue) => string;
    // Returns undefined to signal "skip this cell"
    pasteValue?: (
      text: string,
      row: TData,
      rowIndex?: number,
    ) => TValue | undefined;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface Table<TData extends RowData> {
    copySelection: (options?: CopySelectionOptions) => Promise<void>;
    pasteSelection: () => Promise<void>;
    applyPaste: (text: string) => Promise<void>;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface Column<TData extends RowData, TValue> {
    getCopyValue: (value: unknown) => string;
    getPasteValue: (text: string, row: TData, rowIndex?: number) => unknown;
  }
}

const headerText = <TData extends RowData>(
  column: Column<TData, unknown> | undefined,
): string => {
  const header = column?.columnDef.header;
  return typeof header === "string" ? header : "";
};

const collectColumnIds = <TData extends RowData>(
  columns: Column<TData, unknown>[],
  fromCol: number,
  toColExclusive: number,
): string[] => {
  const ids: string[] = [];
  for (let c = fromCol; c < toColExclusive; c++) {
    const id = columns[c]?.id;
    if (id) ids.push(id);
  }
  return ids;
};

const buildHeaderLine = <TData extends RowData>(
  columns: Column<TData, unknown>[],
  fromCol: number,
  toColInclusive: number,
): string => {
  const headers: string[] = [];
  for (let c = fromCol; c <= toColInclusive; c++) {
    headers.push(headerText(columns[c]));
  }
  return headers.join("\t");
};

const capRows = (requested: number, max: number | undefined): number =>
  max != null ? Math.min(requested, max) : requested;

const selectionsEqual = (a: GridSelection, b: GridSelection): boolean =>
  a.min.col === b.min.col &&
  a.min.row === b.min.row &&
  a.max.col === b.max.col &&
  a.max.row === b.max.row;

const isClipboardReadGranted = async (): Promise<boolean> => {
  try {
    const status = await navigator.permissions.query({
      name: "clipboard-read" as PermissionName,
    });
    return status.state === "granted";
  } catch {
    // Not queryable (Safari/Firefox) — don't risk a prompt; rebuild instead.
    return false;
  }
};

type PasteBounds = {
  targetRows: number;
  targetCols: number;
  writtenCols: number;
  requestedRows: number;
};

const resolvePasteBounds = (
  selection: GridSelection,
  clipboard: { rows: number; cols: number },
  columnCount: number,
  visualRowCount: number,
  options: { autoExtendOnPaste?: boolean; maxClipboardRows?: number },
): PasteBounds => {
  const selRows = selection.max.row - selection.min.row + 1;
  const selCols = selection.max.col - selection.min.col + 1;

  const targetCols = Math.max(selCols, clipboard.cols);
  const writtenCols = Math.min(targetCols, columnCount - selection.min.col);

  const tiledRows = Math.max(selRows, clipboard.rows);
  const remainingVisualRows = visualRowCount - selection.min.row;
  const requestedRows = options.autoExtendOnPaste
    ? tiledRows
    : Math.min(tiledRows, Math.max(0, remainingVisualRows));

  const targetRows = capRows(requestedRows, options.maxClipboardRows);

  return { targetRows, targetCols, writtenCols, requestedRows };
};

const createDataIndexResolver = <TData extends RowData>(
  table: Table<TData>,
): ((visualRow: number) => number) => {
  const { orderByDataIndex } = table.getLazyRowOrder();
  return (visualRow) =>
    orderByDataIndex ? orderByDataIndex[visualRow] : visualRow;
};

const collectRowPatches = <TData extends RowData>(
  clipboardRow: string[],
  columns: Column<TData, unknown>[],
  startCol: number,
  targetCols: number,
  dataIdx: number,
  existing: TData,
): Record<string, unknown> => {
  const patches: Record<string, unknown> = {};
  for (let j = 0; j < targetCols; j++) {
    const colIndex = startCol + j;
    if (colIndex >= columns.length) break;

    const column = columns[colIndex];
    if (!column || column.isReadOnly(dataIdx)) continue;

    const cellText = clipboardRow[j % clipboardRow.length] ?? "";
    const pasted = column.getPasteValue(cellText, existing, dataIdx);
    if (pasted === undefined) continue;
    patches[column.id] = pasted;
  }
  return patches;
};

const canWriteDeferredClipboard = (): boolean =>
  typeof ClipboardItem === "function" &&
  typeof navigator.clipboard?.write === "function";

const writeTextToClipboard = (text: Promise<string>): Promise<void> => {
  if (!canWriteDeferredClipboard()) {
    return text.then((value) => navigator.clipboard.writeText(value));
  }
  const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
  return navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
};

const settledError = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => undefined,
    (error: unknown) => error,
  );

export const ClipboardFeature: TableFeature = {
  createTable: <TData extends RowData>(table: Table<TData>): void => {
    const getData = (): TData[] => table.options.data;

    let lastHeaderlessCopy: {
      selection: GridSelection;
      headerLine: string;
      bodyLength: number;
    } | null = null;

    const buildSelectionText = async (
      selection: GridSelection,
      includeHeaders: boolean,
    ): Promise<string> => {
      await waitForPaint();

      // When re-copying the same selection with headers and clipboard read is
      // already granted, prepend headers to the clipboard body instead of
      // rebuilding. Falls back to a rebuild if read is unavailable or the
      // clipboard no longer holds what we copied.
      const cached = lastHeaderlessCopy;
      if (
        includeHeaders &&
        cached &&
        selectionsEqual(cached.selection, selection) &&
        (await isClipboardReadGranted())
      ) {
        try {
          const body = await navigator.clipboard.readText();
          if (body.length === cached.bodyLength) {
            return `${cached.headerLine}\n${body}`;
          }
        } catch {
          // Read failed unexpectedly — fall through to rebuild.
        }
      }

      const columns = table.getVisibleLeafColumns();
      const data = getData();
      const dataIndexAt = createDataIndexResolver(table);

      const selRows = selection.max.row - selection.min.row + 1;
      const rowCount = capRows(selRows, table.options.maxClipboardRows);
      const lastRow = selection.min.row + rowCount - 1;
      const dataLines: string[] = [];
      const yieldIfSliceElapsed = createTimeSlicer();
      for (
        let visualRow = selection.min.row;
        visualRow <= lastRow;
        visualRow++
      ) {
        await yieldIfSliceElapsed();
        const dataIdx = dataIndexAt(visualRow);
        const original = data[dataIdx];
        const cells: string[] = [];
        for (let c = selection.min.col; c <= selection.max.col; c++) {
          const column = columns[c];
          if (!column || !original) {
            cells.push("");
            continue;
          }
          const raw = column.accessorFn
            ? column.accessorFn(original, dataIdx)
            : undefined;
          cells.push(
            column.getCopyValue(column.getEffectiveValue(raw, dataIdx)),
          );
        }
        dataLines.push(cells.join("\t"));
      }

      const dataText = dataLines.join("\n");
      const headerLine = buildHeaderLine(
        columns,
        selection.min.col,
        selection.max.col,
      );
      lastHeaderlessCopy = includeHeaders
        ? null
        : { selection, headerLine, bodyLength: dataText.length };
      return includeHeaders ? `${headerLine}\n${dataText}` : dataText;
    };

    const resolveIncludeHeaders = (explicit: boolean | undefined): boolean => {
      if (explicit !== undefined) return explicit;
      return table.options.includeHeadersOnCopy ?? false;
    };

    const buildCopyInfo = (
      includeHeaders: boolean,
    ): ClipboardCopyInfo | null => {
      const selection = table.getSelection?.();
      if (!selection) return null;
      const columns = table.getVisibleLeafColumns();
      const data = getData();
      const selRows = selection.max.row - selection.min.row + 1;
      const selCols = selection.max.col - selection.min.col + 1;
      return {
        requestedRows: selRows,
        rows: capRows(selRows, table.options.maxClipboardRows),
        cols: selCols,
        allRows: selRows === data.length,
        allCols: selCols === columns.length,
        columnIds: collectColumnIds(
          columns,
          selection.min.col,
          selection.max.col + 1,
        ),
        includeHeaders,
      };
    };

    table.copySelection = async (options?: CopySelectionOptions) => {
      const selection = table.getSelection?.();
      if (!selection) return;
      const includeHeaders = resolveIncludeHeaders(options?.includeHeaders);
      const text = buildSelectionText(selection, includeHeaders);

      try {
        await writeTextToClipboard(text);
      } catch (error) {
        const buildError = await settledError(text);
        if (buildError !== undefined) {
          captureError(
            enrichError("Data grid: clipboard write failed", buildError),
          );
          return;
        }
        if (errorName(error) === "NotAllowedError" && !document.hasFocus()) {
          captureWarning("Data grid: clipboard write after focus lost", error);
          table.options.onCopyFocusLost?.();
          return;
        }
        if (errorName(error) === "NotAllowedError") {
          captureWarning("Data grid: clipboard write denied", error);
          table.options.onCopyPermissionDenied?.();
          return;
        }
        captureError(enrichError("Data grid: clipboard write failed", error));
        return;
      }

      const info = buildCopyInfo(includeHeaders);
      if (info) table.options.onClipboardCopy?.(info);
    };

    const pasteText = async (text: string) => {
      const selection = table.getSelection?.();
      if (!selection) return;
      if (table.options.readOnly) return;
      if (!text) return;

      const columns = table.getVisibleLeafColumns();
      const data = getData();
      const createRow = table.options.createRow;
      const onDataChange = table.options.onDataChange;
      if (!createRow || !onDataChange) return;

      const clipboardRows = text.split("\n").map((row) => row.split("\t"));
      const pasteRows = clipboardRows.length;
      const pasteCols = Math.max(...clipboardRows.map((r) => r.length));

      const sortedRows = table.getRowModel().rows;
      const { targetRows, targetCols, writtenCols, requestedRows } =
        resolvePasteBounds(
          selection,
          { rows: pasteRows, cols: pasteCols },
          columns.length,
          sortedRows.length,
          table.options,
        );
      if (targetRows === 0) return;

      const dataIndexAt = createDataIndexResolver(table);
      const patchRow: PatchRowFn = table.options.patchRow ?? defaultPatchRow;
      const newData = [...data];

      const yieldIfSliceElapsed = createTimeSlicer();
      for (let i = 0; i < targetRows; i++) {
        await yieldIfSliceElapsed();

        const visualRow = selection.min.row + i;
        let dataIdx: number;
        if (visualRow < sortedRows.length) {
          dataIdx = dataIndexAt(visualRow);
        } else {
          newData.push(createRow());
          dataIdx = newData.length - 1;
        }

        const clipboardRow = clipboardRows[i % pasteRows] ?? [];
        const existing = newData[dataIdx] ?? createRow();
        newData[dataIdx] = patchRow(
          existing,
          collectRowPatches(
            clipboardRow,
            columns,
            selection.min.col,
            targetCols,
            dataIdx,
            existing,
          ),
        );
      }

      await onDataChange(newData);

      table.options.onClipboardPaste?.({
        requestedRows,
        rows: targetRows,
        cols: writtenCols,
        allRows:
          selection.min.row === 0 &&
          selection.min.row + targetRows >= newData.length,
        allCols: selection.min.col === 0 && writtenCols === columns.length,
        columnIds: collectColumnIds(
          columns,
          selection.min.col,
          selection.min.col + writtenCols,
        ),
      });
    };

    table.applyPaste = async (text: string) => {
      try {
        await pasteText(text);
      } catch (error) {
        captureError(enrichError("Data grid: paste failed", error));
      }
    };

    table.pasteSelection = async () => {
      const selection = table.getSelection?.();
      if (!selection || table.options.readOnly) return;
      if (typeof navigator.clipboard?.readText !== "function") {
        table.options.onPasteUnsupported?.();
        return;
      }
      let text: string;
      try {
        text = await navigator.clipboard.readText();
      } catch (error) {
        if (errorName(error) === "NotAllowedError") {
          captureWarning("Data grid: clipboard read denied", error);
          table.options.onPastePermissionDenied?.();
          return;
        }
        captureError(enrichError("Data grid: clipboard read failed", error));
        return;
      }
      await table.applyPaste(text);
    };
  },

  createColumn: <TData extends RowData>(
    column: Column<TData, unknown>,
    _table: Table<TData>,
  ): void => {
    column.getCopyValue = (value: unknown) => {
      const fn = column.columnDef.meta?.copyValue;
      return fn ? fn(value) : String(value ?? "");
    };

    column.getPasteValue = (text: string, row: TData, rowIndex?: number) => {
      const fn = column.columnDef.meta?.pasteValue;
      return fn ? fn(text, row, rowIndex) : text;
    };
  },
};
