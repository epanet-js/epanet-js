import type { ColumnDef, RowData } from "@tanstack/react-table";

export type GridColumn<TData extends RowData = RowData> = ColumnDef<
  TData,
  unknown
>;

import type { ColumnSizingState, SortingState } from "@tanstack/react-table";

export type CellPosition = { col: number; row: number };

export type GridSelection = {
  min: CellPosition;
  max: CellPosition;
};

export type SelectedCells = {
  rowIndexes: number[];
  columnIndexes: number[];
};

export type EditMode = false | "quick" | "full";

export type RowAction = {
  label: string;
  icon: React.ReactNode;
  onSelect: (rowIndex: number) => void;
  disabled?: (rowIndex: number) => boolean;
  hidden?: (rowIndex: number) => boolean;
  variant?: ContextActionVariant;
  showAsButton?: boolean;
};

export type ContextActionVariant = "default" | "destructive";

export type CellContextAction<TData = unknown> = {
  label: string;
  icon: React.ReactNode;
  onSelect: (
    selection: GridSelection,
    sortedRows: TData[],
    originCell: CellPosition,
  ) => void;
  disabled?: (selection: GridSelection) => boolean;
  variant?: ContextActionVariant;
};

export type GutterContextAction<TData = unknown> = {
  label: string;
  icon: React.ReactNode;
  onSelect: (
    selection: GridSelection,
    sortedRows: TData[],
    originRowIndex: number,
  ) => void;
  disabled?: (rowIndex: number) => boolean;
  variant?: ContextActionVariant;
};

export type CellProps<TValue = unknown> = {
  value: TValue;
  row: unknown;
  rowIndex: number;
  columnIndex: number;
  isActive: boolean;
  editMode: EditMode;
  readOnly: boolean;
  onChange: (newValue: TValue) => void;
  stopEditing: () => void;
  startEditing: (mode?: "quick" | "full") => void;
  variant?: DataGridVariant;
};

export type DataGridVariant = "spreadsheet" | "inline" | "form";

export type ExtraRowCell = React.ReactNode | { fill: React.ReactNode };

export type ExtraRow = {
  id: string;
  cells: Partial<Record<string, ExtraRowCell>>;
  className?: string;
};

export type DataGridState = {
  sorting?: SortingState;
  columnSizing?: ColumnSizingState;
  selection?: GridSelection | null;
  activeCell?: CellPosition | null;
  scrollTop?: number;
  scrollLeft?: number;
};
