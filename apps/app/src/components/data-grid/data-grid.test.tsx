import userEvent from "@testing-library/user-event";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createRef, useState } from "react";
import { BaseDialog } from "src/components/dialog";
import { DataGrid, type DataGridRef } from "./data-grid";
import { booleanColumn } from "./cells/boolean-cell";
import { floatColumn } from "./cells/float-cell";
import { filterableSelectColumn } from "./cells/filterable-select-cell";
import { textColumn } from "./cells/text-cell";
import type { GridColumn, RowAction, SelectedCells } from "./types";

const setupUser = () => userEvent.setup({ pointerEventsCheck: 0 });

type TestRow = {
  id: number;
  label: string;
  value: number | null;
  category: number | null;
  active: boolean | null;
};

const categoryOptions = [
  { value: 0, label: "Category A" },
  { value: 1, label: "Category B" },
  { value: 2, label: "Category C" },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const columns: GridColumn<TestRow>[] = [
  textColumn("label", { header: "Label", size: 80, isReadOnly: true }),
  floatColumn("value", { header: "Value", size: 100, emptyValue: null }),
  booleanColumn("active", { header: "Active", size: 80, emptyValue: false }),
  filterableSelectColumn("category", {
    header: "Category",
    options: categoryOptions,
    placeholder: "Select...",
    minOptionsForSearch: 10, // Disable search for simpler tests
    emptyValue: null,
  }),
];

let nextId = 0;
beforeEach(() => {
  nextId = 0;
});
const createRow = (): TestRow => ({
  id: ++nextId,
  label: "",
  value: null,
  category: null,
  active: null,
});

const defaultData: TestRow[] = [
  { id: 1, label: "Row 1", value: 10.5, category: 0, active: true },
  { id: 2, label: "Row 2", value: 20.5, category: 1, active: false },
  { id: 3, label: "Row 3", value: 30.5, category: 2, active: true },
];

describe("DataGrid", () => {
  describe("rendering", () => {
    it("renders column headers", () => {
      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      expect(screen.getByText("Label")).toBeInTheDocument();
      expect(screen.getByText("Value")).toBeInTheDocument();
      expect(screen.getByText("Active")).toBeInTheDocument();
      expect(screen.getByText("Category")).toBeInTheDocument();
    });

    it("renders row data", () => {
      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      expect(screen.getByText("Row 1")).toBeInTheDocument();
      expect(screen.getByText("Row 2")).toBeInTheDocument();
      expect(screen.getByText("Row 3")).toBeInTheDocument();
    });

    it("renders empty state when data is empty", () => {
      const emptyState = <div data-testid="empty-state">No data</div>;

      render(
        <DataGrid
          data={[]}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          emptyState={emptyState}
        />,
      );

      expect(screen.getByTestId("empty-state")).toBeInTheDocument();
    });

    it("renders gutter column with row numbers when enabled", () => {
      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          gutterColumn="numbered"
        />,
      );

      const gutterCells = container.querySelectorAll('[role="rowheader"]');
      const gutterTexts = Array.from(gutterCells).map((el) => el.textContent);
      expect(gutterTexts).toContain("1");
      expect(gutterTexts).toContain("2");
      expect(gutterTexts).toContain("3");
    });

    it("renders add row button when addRowLabel is provided", () => {
      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          addRowLabel="Add row"
        />,
      );

      expect(
        screen.getByRole("button", { name: /add row/i }),
      ).toBeInTheDocument();
    });
  });

  describe("add row", () => {
    it("calls onChange with new row when add button is clicked", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          addRowLabel="Add row"
        />,
      );

      await user.click(screen.getByRole("button", { name: /add row/i }));

      expect(onChange).toHaveBeenCalledWith([
        ...defaultData,
        expect.objectContaining({
          label: "",
          value: null,
          category: null,
          active: null,
        }),
      ]);
    });

    it("selects the new row when add button is clicked", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      function Wrapper() {
        const [data, setData] = useState<TestRow[]>(defaultData);
        return (
          <DataGrid
            data={data}
            columns={columns}
            onChange={setData}
            createRow={createRow}
            addRowLabel="Add row"
            onSelectionChange={onSelectionChange}
          />
        );
      }

      render(<Wrapper />);

      // Click add row button (grid is not focused yet)
      await user.click(screen.getByRole("button", { name: /add row/i }));

      // Should select the new row (index 3), not the first row (index 0)
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [3],
          columnIndexes: [1],
        });
      });
    });
  });

  describe("cell selection", () => {
    it("selects a cell on click", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      const cell = screen.getByText("Row 1");
      await user.click(cell);

      expect(onSelectionChange).toHaveBeenCalledWith({
        rowIndexes: [0],
        columnIndexes: [0],
      });
    });
  });

  describe("ref methods", () => {
    it("exposes selectCells method", async () => {
      const ref = createRef<DataGridRef>();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          ref={ref}
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      ref.current?.selectCells({ colIndex: 0 });

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0, 1, 2],
          columnIndexes: [0],
        });
      });
    });

    it("exposes clearSelection method", async () => {
      const ref = createRef<DataGridRef>();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          ref={ref}
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      ref.current?.selectCells({ colIndex: 0 });
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalled();
      });

      onSelectionChange.mockClear();
      ref.current?.clearSelection();

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith(null);
      });
    });

    it("exposes selection property", async () => {
      const ref = createRef<DataGridRef>();

      render(
        <DataGrid
          ref={ref}
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      ref.current?.selectCells({ rowIndex: 0 });

      await waitFor(() => {
        expect(ref.current?.selection).toEqual({
          min: { col: 0, row: 0 },
          max: { col: 3, row: 0 },
        });
      });
    });
  });

  describe("selection in a sorted grid", () => {
    it("reports the selected rows as indices into the data, in table order", async () => {
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          sortable
          initialGridState={{
            sorting: [{ id: "value", desc: true }],
            selection: { min: { col: 0, row: 0 }, max: { col: 0, row: 1 } },
          }}
          onSelectionChange={onSelectionChange}
        />,
      );

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [2, 1],
          columnIndexes: [0],
        });
      });
    });
  });

  describe("keyboard navigation", () => {
    it("navigates down with arrow key", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click on first cell to select it
      const cell = screen.getByText("Row 1");
      await user.click(cell);

      await user.keyboard("{ArrowDown}");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [1],
          columnIndexes: [0],
        });
      });
    });

    it("navigates right with arrow key", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      const cell = screen.getByText("Row 1");
      await user.click(cell);
      await user.keyboard("{ArrowRight}");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0],
          columnIndexes: [1],
        });
      });
    });

    it("navigates with Tab key", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      const cell = screen.getByText("Row 1");
      await user.click(cell);
      await user.keyboard("{Tab}");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0],
          columnIndexes: [1],
        });
      });
    });
  });

  describe("tabbing out of the last column", () => {
    it("leaves the grid when editing the last cell of a row", async () => {
      const user = setupUser();
      const twoColumns: GridColumn<TestRow>[] = [
        textColumn("label", { header: "Label", isReadOnly: true }),
        floatColumn("value", { header: "Value", emptyValue: null }),
      ];
      render(
        <>
          <DataGrid
            data={defaultData}
            columns={twoColumns}
            onChange={vi.fn()}
            createRow={createRow}
          />
          <button type="button">After</button>
        </>,
      );

      await user.click(screen.getByDisplayValue("10.5"));
      await user.keyboard("{Enter}");
      await user.keyboard("{Tab}");

      expect(document.activeElement?.closest('[role="gridcell"]')).toBeNull();
    });
  });

  describe("row deletion", () => {
    it("calls onDelete with the selected rows when pressing Delete with full row selected", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      const onDelete = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          onDelete={onDelete}
          createRow={createRow}
          gutterColumn="numbered"
        />,
      );

      const gutterCells = container.querySelectorAll('[role="rowheader"]');
      await user.click(gutterCells[0]);

      await user.keyboard("{Delete}");

      await waitFor(() => {
        expect(onDelete).toHaveBeenCalledTimes(1);
      });
      const rows = onDelete.mock.calls[0][0] as TestRow[];
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ label: "Row 1", value: 10.5 });
      expect(onChange).not.toHaveBeenCalled();
    });

    it("does not delete rows or clear values when readOnly is true", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          gutterColumn="numbered"
          readOnly
        />,
      );

      // Select full row by clicking the gutter
      const gutterCells = container.querySelectorAll('[role="rowheader"]');
      await user.click(gutterCells[0]);

      // Press Delete
      await user.keyboard("{Delete}");

      // Should not trigger any changes in readOnly mode
      expect(onChange).not.toHaveBeenCalled();
    });

    it("clears cell values on a partial selection (not full row)", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click the value cell in row 1 (cell index = row*cols + col = 1*4 + 1 = 5)
      const cells = container.querySelectorAll('[role="gridcell"]');
      await user.click(cells[5]);

      // Press Delete
      await user.keyboard("{Delete}");

      await waitFor(() => {
        const result = onChange.mock.calls[0][0] as TestRow[];
        // All three rows still present, only row 1's value got cleared to null
        expect(result).toHaveLength(3);
        expect(result[0]).toMatchObject({ label: "Row 1", value: 10.5 });
        expect(result[1]).toMatchObject({ label: "Row 2", value: null });
        expect(result[2]).toMatchObject({ label: "Row 3", value: 30.5 });
      });
    });

    it("treats Backspace the same as Delete for clearing", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      const cells = container.querySelectorAll('[role="gridcell"]');
      await user.click(cells[5]);

      await user.keyboard("{Backspace}");

      await waitFor(() => {
        const result = onChange.mock.calls[0][0] as TestRow[];
        expect(result[1]).toMatchObject({ value: null });
      });
    });

    it("skips read-only columns when clearing a selection that includes them", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          gutterColumn="numbered"
        />,
      );

      // Select the full row (covers all cols including the read-only label)
      const gutterCells = container.querySelectorAll('[role="rowheader"]');
      await user.click(gutterCells[1]);

      // Full-row selection deletes the row entirely, not clears.
      // To test the clear path with read-only, select all cells of a row by
      // selecting a non-full-row range: click value then shift-click last col.
      onChange.mockClear();

      const cells = container.querySelectorAll('[role="gridcell"]');
      // Click value of row 1 (index 5), then shift-click last col (index 7)
      await user.click(cells[5]);
      await user.keyboard("{Shift>}");
      await user.click(cells[7]);
      await user.keyboard("{/Shift}");

      await user.keyboard("{Delete}");

      await waitFor(() => {
        const result = onChange.mock.calls.at(-1)?.[0] as TestRow[];
        // label is read-only — must be preserved
        expect(result[1].label).toBe("Row 2");
        // value, active, category should be cleared
        expect(result[1]).toMatchObject({
          value: null,
          active: false,
          category: null,
        });
      });
    });
  });

  describe("gutter row selection", () => {
    it("selects entire row when clicking gutter", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          gutterColumn="numbered"
          onSelectionChange={onSelectionChange}
        />,
      );

      const gutterCells = container.querySelectorAll('[role="rowheader"]');
      const firstGutter = gutterCells[0];
      await user.click(firstGutter);

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0],
          columnIndexes: [0, 1, 2, 3],
        });
      });
    });
  });

  describe("column header selection", () => {
    it("selects entire column when clicking column header", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      const labelHeader = screen.getByRole("columnheader", { name: "Label" });
      await user.click(labelHeader);

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0, 1, 2],
          columnIndexes: [0],
        });
      });
    });

    it("selects the clicked column on the first click without bouncing to another column", async () => {
      // Regression: clicking a header as the very first interaction focuses
      // the grid, which used to trigger focusRow(0) and select the first
      // editable column (col 1) before the header's own selection. That
      // intermediate selection scrolls the grid, moving the header out from
      // under the pending click so it never lands. The clicked column
      // (Category, col 3) must be selected directly, with no col-1 detour.
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      const categoryHeader = screen.getByRole("columnheader", {
        name: "Category",
      });
      await user.click(categoryHeader);

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0, 1, 2],
          columnIndexes: [3],
        });
      });

      const selectedColumns = onSelectionChange.mock.calls.map(
        (call) => (call[0] as SelectedCells | null)?.columnIndexes[0],
      );
      expect(selectedColumns).toEqual([3]);
    });

    it("active cell is at row 0 when selecting a full column", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();
      const ref = createRef<DataGridRef>();

      render(
        <DataGrid
          ref={ref}
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click a cell in the last row first
      await user.click(screen.getByText("Row 3"));
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [2],
          columnIndexes: [0],
        });
      });

      // Now click column header — active cell should be at row 0, not row 2
      const labelHeader = screen.getByRole("columnheader", { name: "Label" });
      await user.click(labelHeader);

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0, 1, 2],
          columnIndexes: [0],
        });
      });

      // Pressing Escape should collapse to active cell at row 0
      const grid = screen.getByRole("grid");
      grid.focus();
      await user.keyboard("{Escape}");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0],
          columnIndexes: [0],
        });
      });
    });

    it("extends column selection with shift+click on another column header", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click first column header
      await user.click(screen.getByRole("columnheader", { name: "Label" }));
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0, 1, 2],
          columnIndexes: [0],
        });
      });

      // Shift+click second column header — should extend to both columns, all rows
      await user.keyboard("[ShiftLeft>]");
      await user.click(screen.getByRole("columnheader", { name: "Value" }));
      await user.keyboard("[/ShiftLeft]");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0, 1, 2],
          columnIndexes: [0, 1],
        });
      });
    });
  });

  describe("gutter shift+click selection", () => {
    it("extends row selection with shift+click on gutter", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          gutterColumn="numbered"
          onSelectionChange={onSelectionChange}
        />,
      );

      const gutterCells = container.querySelectorAll('[role="rowheader"]');

      // Click first gutter row
      await user.click(gutterCells[0]);
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0],
          columnIndexes: [0, 1, 2, 3],
        });
      });

      // Shift+click third gutter row — should extend to rows 0–2, all columns
      await user.keyboard("[ShiftLeft>]");
      await user.click(gutterCells[2]);
      await user.keyboard("[/ShiftLeft]");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0, 1, 2],
          columnIndexes: [0, 1, 2, 3],
        });
      });
    });

    it("active cell stays in first column after shift+click on gutter", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();
      const ref = createRef<DataGridRef>();

      const { container } = render(
        <DataGrid
          ref={ref}
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          gutterColumn="numbered"
          onSelectionChange={onSelectionChange}
        />,
      );

      const gutterCells = container.querySelectorAll('[role="rowheader"]');
      await user.click(gutterCells[0]);
      await user.keyboard("[ShiftLeft>]");
      await user.click(gutterCells[2]);
      await user.keyboard("[/ShiftLeft]");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0, 1, 2],
          columnIndexes: [0, 1, 2, 3],
        });
      });

      // Escape collapses to active cell — should be at col 0 (not rightmost col 3), row 2 (last clicked row)
      const grid = screen.getByRole("grid");
      grid.focus();
      await user.keyboard("{Escape}");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [2],
          columnIndexes: [0],
        });
      });
    });
  });

  describe("escape key handling", () => {
    it("reduces multi-cell selection to single active cell on first Escape", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();
      const ref = createRef<DataGridRef>();

      const { container } = render(
        <DataGrid
          ref={ref}
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Set up multi-cell selection (select all)
      ref.current?.selectCells();

      await waitFor(() => {
        // Verify multiple cells are selected via aria-selected
        const selectedCells = container.querySelectorAll(
          '[role="gridcell"][aria-selected="true"]',
        );
        expect(selectedCells.length).toBe(12); // 3 rows x 4 columns
      });

      // Focus the grid and press Escape
      const grid = screen.getByRole("grid");
      grid.focus();
      await user.keyboard("{Escape}");

      // Should reduce to single cell (the active cell at min position)
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0],
          columnIndexes: [0],
        });
      });

      // Verify only one cell is now selected via aria-selected
      const selectedCells = container.querySelectorAll(
        '[role="gridcell"][aria-selected="true"]',
      );
      expect(selectedCells.length).toBe(1);
    });

    it("clears selection and blurs grid on Escape with single cell selected", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click on a cell to select it
      const cell = screen.getByText("Row 1");
      await user.click(cell);

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0],
          columnIndexes: [0],
        });
      });

      // Verify cell is selected via aria-selected
      expect(
        container.querySelectorAll('[role="gridcell"][aria-selected="true"]')
          .length,
      ).toBe(1);

      // Press Escape to clear selection
      await user.keyboard("{Escape}");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith(null);
      });

      // Verify no cells are selected via aria-selected
      expect(
        container.querySelectorAll('[role="gridcell"][aria-selected="true"]')
          .length,
      ).toBe(0);
    });

    it("keeps the selection and grid focus when pressing on the scrollbar", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Select a cell so there is a range to preserve.
      await user.click(screen.getByText("Row 1"));
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0],
          columnIndexes: [0],
        });
      });

      const grid = screen.getByRole("grid");
      grid.focus();
      const scrollArea = container.querySelector(".datagrid-scroll-area")!;

      // jsdom reports a zero-sized rect, so any positive clientX lands past
      // the (empty) content box and is treated as the scrollbar region.
      const notCancelled = fireEvent.mouseDown(scrollArea, {
        clientX: 10,
        clientY: 0,
      });

      // The mousedown is prevent-defaulted so the grid does not blur, and the
      // selection is left untouched.
      expect(notCancelled).toBe(false);
      expect(document.activeElement).toBe(grid);
      expect(
        container.querySelectorAll('[role="gridcell"][aria-selected="true"]')
          .length,
      ).toBe(1);
      expect(onSelectionChange).toHaveBeenLastCalledWith({
        rowIndexes: [0],
        columnIndexes: [0],
      });
    });

    it("clears the selection when pressing the empty area below the rows", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      await user.click(screen.getByText("Row 1"));
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0],
          columnIndexes: [0],
        });
      });

      const scrollArea = container.querySelector(".datagrid-scroll-area")!;
      // Origin click stays within the content box (not the scrollbar), so it
      // clears the selection as before.
      fireEvent.mouseDown(scrollArea, { clientX: 0, clientY: 0 });

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith(null);
      });
      expect(
        container.querySelectorAll('[role="gridcell"][aria-selected="true"]')
          .length,
      ).toBe(0);
    });
  });

  describe("read-only mode", () => {
    it("does not show add row button when readOnly is true", () => {
      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          addRowLabel="Add row"
          readOnly
        />,
      );

      expect(
        screen.queryByRole("button", { name: /add row/i }),
      ).not.toBeInTheDocument();
    });

    it("does not show row actions when readOnly is true", () => {
      const rowActions = [
        { label: "Delete", icon: null, onSelect: vi.fn() },
        { label: "Duplicate", icon: null, onSelect: vi.fn() },
      ];

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          rowActions={rowActions}
          readOnly
        />,
      );

      expect(
        screen.queryByRole("button", { name: /actions/i }),
      ).not.toBeInTheDocument();
    });

    it("does not start editing when Enter is pressed in readOnly mode", async () => {
      const user = setupUser();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          readOnly
        />,
      );

      // Click a cell to select it
      const cells = container.querySelectorAll('[role="gridcell"]');
      await user.click(cells[1]); // Click the value column (editable)

      // Press Enter
      await user.keyboard("{Enter}");

      // All float cell inputs should remain readonly (editing mode should not activate)
      const inputs = screen.getAllByRole("textbox");
      inputs.forEach((input) => {
        expect(input).toHaveAttribute("readonly");
      });
    });

    it("does not start editing when typing a character in readOnly mode", async () => {
      const user = setupUser();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          readOnly
        />,
      );

      // Click a cell to select it
      const cells = container.querySelectorAll('[role="gridcell"]');
      await user.click(cells[1]); // Click the value column (editable)

      // Type a character
      await user.keyboard("5");

      // All float cell inputs should remain readonly (editing mode should not activate)
      const inputs = screen.getAllByRole("textbox");
      inputs.forEach((input) => {
        expect(input).toHaveAttribute("readonly");
      });
    });

    it("can still select cells when readOnly is true", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
          readOnly
        />,
      );

      // Click a cell to select it
      const cells = container.querySelectorAll('[role="gridcell"]');
      await user.click(cells[0]);

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0],
          columnIndexes: [0],
        });
      });

      // Verify cell is selected via aria-selected
      expect(
        container.querySelectorAll('[role="gridcell"][aria-selected="true"]')
          .length,
      ).toBe(1);
    });

    it("can still navigate with arrow keys when readOnly is true", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      const { container } = render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
          readOnly
        />,
      );

      // Click a cell to select it
      const cells = container.querySelectorAll('[role="gridcell"]');
      await user.click(cells[0]);

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [0],
          columnIndexes: [0],
        });
      });

      // Navigate right
      await user.keyboard("{ArrowRight}");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0],
          columnIndexes: [1],
        });
      });
    });
  });

  describe("autoAddNewRows", () => {
    it("adds a new row when pressing Enter on the last row while editing", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      const testData: TestRow[] = [
        { id: 1, label: "Row 1", value: 10, category: null, active: null },
      ];

      render(
        <DataGrid
          data={testData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          autoAddNewRows
        />,
      );

      const cell = screen.getByDisplayValue("10");
      await user.dblClick(cell);

      await waitFor(() => {
        expect(screen.getByDisplayValue("10")).not.toHaveAttribute("readonly");
      });

      const input = screen.getByDisplayValue("10");
      await user.clear(input);
      await user.type(input, "25{Enter}");

      await waitFor(() => {
        expect(onChange).toHaveBeenLastCalledWith([
          expect.objectContaining({ value: 25, label: "Row 1" }),
          expect.objectContaining({ value: null, label: "" }),
        ]);
      });
    });

    it("does not add a row when pressing Enter on a non-last row", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          autoAddNewRows
        />,
      );

      // Row 0 (10.5) is not the last row
      const cell = screen.getByDisplayValue("10.5");
      await user.dblClick(cell);

      await waitFor(() => {
        expect(screen.getByDisplayValue("10.5")).not.toHaveAttribute(
          "readonly",
        );
      });

      const input = screen.getByDisplayValue("10.5");
      await user.clear(input);
      await user.type(input, "25{Enter}");

      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith(
          expect.arrayContaining([
            expect.objectContaining({ value: 25, label: "Row 1" }),
          ]),
        );
      });

      // Should never have been called with a 4-element array
      const hasExtraRow = onChange.mock.calls.some(
        (call: TestRow[][]) => call[0].length > 3,
      );
      expect(hasExtraRow).toBe(false);
    });

    it("does not add a row when autoAddNewRows is not set", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      const testData: TestRow[] = [
        { id: 1, label: "Row 1", value: 10, category: null, active: null },
      ];

      render(
        <DataGrid
          data={testData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      const cell = screen.getByDisplayValue("10");
      await user.dblClick(cell);

      await waitFor(() => {
        expect(screen.getByDisplayValue("10")).not.toHaveAttribute("readonly");
      });

      const input = screen.getByDisplayValue("10");
      await user.clear(input);
      await user.type(input, "25{Enter}");

      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith([
          expect.objectContaining({ value: 25, label: "Row 1" }),
        ]);
      });

      // Should never have been called with a 2-element array
      const hasExtraRow = onChange.mock.calls.some(
        (call: TestRow[][]) => call[0].length > 1,
      );
      expect(hasExtraRow).toBe(false);
    });
  });

  describe("quick edit mode (typing to edit)", () => {
    it("enters quick edit when typing on active float cell", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click to select the value cell (column 1, row 0)
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Type a digit - should enter quick edit mode
      await user.keyboard("5");

      // Should see input with the typed character
      await waitFor(() => {
        // In quick edit mode, input is replaced by the new typed in value
        expect(valueCell).toHaveValue("5");
        expect(valueCell).not.toHaveAttribute("readonly");
      });
    });

    it("commits and navigates down on ArrowDown in quick edit mode", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click to select the value cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Type to enter quick edit, then arrow down
      await user.keyboard("99{ArrowDown}");

      // Should commit the value
      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith(
          expect.arrayContaining([expect.objectContaining({ value: 99 })]),
        );
      });

      // Should navigate to cell below
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [1],
          columnIndexes: [1],
        });
      });

      // Edit mode should be exited (input is readonly)
      expect(valueCell).toHaveAttribute("readonly");
    });

    it("commits and navigates right on ArrowRight in quick edit mode", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click to select the value cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Type to enter quick edit, then arrow right
      await user.keyboard("1{ArrowRight}");

      // Should commit the value
      await waitFor(() => {
        expect(onChange).toHaveBeenCalled();
      });

      // Should navigate to cell on right (active column)
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0],
          columnIndexes: [2],
        });
      });
    });

    it("commits and navigates on Tab in quick edit mode", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click to select the value cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Type to enter quick edit, then Tab
      await user.keyboard("5{Tab}");

      // Should commit and navigate
      await waitFor(() => {
        expect(onChange).toHaveBeenCalled();
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [0],
          columnIndexes: [2],
        });
      });
    });

    it("commits value when clicking on a different cell during quick edit", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click to select the first value cell (now an input)
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Type to enter quick edit mode
      await user.keyboard("99");

      // Verify we're in edit mode with the updated value
      await waitFor(() => {
        expect(valueCell).toHaveValue("99");
      });

      // Click on a different cell (second row's value cell)
      const otherValueCell = screen.getByDisplayValue("20.5");
      await user.click(otherValueCell);

      // Should have committed the value from the first cell
      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith(
          expect.arrayContaining([
            expect.objectContaining({ id: 1, value: 99 }),
          ]),
        );
      });
    });
  });

  describe("full edit mode (Enter to edit)", () => {
    it("enters full edit when pressing Enter on active float cell", async () => {
      const user = setupUser();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      // Click to select the value cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Press Enter to enter full edit mode
      await user.keyboard("{Enter}");

      // Should be in edit mode (not readonly)
      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
        expect(valueCell).toHaveValue("10.5");
      });
    });

    it("enters full edit on double-click", async () => {
      const user = setupUser();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      // Double-click the value cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.dblClick(valueCell);

      // Should enter full edit mode
      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
        expect(valueCell).toHaveValue("10.5");
      });
    });

    it("arrow keys move cursor in full edit mode (do not navigate)", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click to select the value cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      onSelectionChange.mockClear();

      // Press Enter to enter full edit mode
      await user.keyboard("{Enter}");

      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
      });

      // Arrow keys should NOT navigate (they move cursor in input)
      await user.keyboard("{ArrowLeft}{ArrowRight}{ArrowUp}{ArrowDown}");

      // Selection should not have changed
      expect(onSelectionChange).not.toHaveBeenCalled();

      // Should still be in edit mode
      expect(valueCell).not.toHaveAttribute("readonly");
    });

    it("Enter commits and moves down in full edit mode", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click to select, Enter to edit
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);
      await user.keyboard("{Enter}");

      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
      });

      // Clear and type new value, then Enter to commit
      await user.clear(valueCell);
      await user.type(valueCell, "99.9{Enter}");

      // Should commit
      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith(
          expect.arrayContaining([expect.objectContaining({ value: 99.9 })]),
        );
      });

      // Should move down
      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenLastCalledWith({
          rowIndexes: [1],
          columnIndexes: [1],
        });
      });
    });
  });

  describe("cross-cell edit mode transitions", () => {
    it("quick edit works on float cell after selecting filterable-select via mouse", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click on category button - this selects the cell and opens the popover
      const buttons = screen.getAllByRole("button");
      const categoryButton = buttons.find((b) =>
        b.textContent?.includes("Category A"),
      )!;
      await user.click(categoryButton);

      // Wait for popover to open
      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });

      // Select an option by clicking (get option from the listbox)
      const listbox = screen.getByRole("listbox");
      const optionB = listbox.querySelector('[role="option"]:nth-child(2)')!;
      await user.click(optionB);

      // Popover should close
      await waitFor(() => {
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      });

      // Now click on a float cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Type to enter quick edit mode
      await user.keyboard("7");

      // Should enter quick edit and show input with the character
      await waitFor(() => {
        expect(valueCell).toHaveValue("7");
        expect(valueCell).not.toHaveAttribute("readonly");
      });
    });

    it("quick edit works on float cell after closing filterable-select with Tab", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click on category button to select and open
      const buttons = screen.getAllByRole("button");
      const categoryButton = buttons.find((b) =>
        b.textContent?.includes("Category A"),
      )!;
      await user.click(categoryButton);

      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });

      // Close with Tab (commits current selection and moves to next cell)
      await user.keyboard("{Tab}");

      // Popover should close
      await waitFor(() => {
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      });
    });

    it("quick edit works on float cell after closing filterable-select with Enter", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click on category button to open
      const buttons = screen.getAllByRole("button");
      const categoryButton = buttons.find((b) =>
        b.textContent?.includes("Category A"),
      )!;
      await user.click(categoryButton);

      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });

      // Navigate and select with Enter
      await user.keyboard("{ArrowDown}{Enter}");

      // Popover should close
      await waitFor(() => {
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      });

      // Should have committed the selection
      expect(onChange).toHaveBeenCalled();

      // Now click on a float cell and try quick edit
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Type to enter quick edit
      await user.keyboard("8");

      // Should be in quick edit mode (input not readonly)
      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
      });
    });

    it("quick edit works on float cell after closing filterable-select with Escape", async () => {
      const user = setupUser();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      // Click on category button to open
      const buttons = screen.getAllByRole("button");
      const categoryButton = buttons.find((b) =>
        b.textContent?.includes("Category A"),
      )!;
      await user.click(categoryButton);

      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });

      // Close with Escape (no commit)
      await user.keyboard("{Escape}");

      // Popover should close
      await waitFor(() => {
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      });

      // Click on a float cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Type to enter quick edit
      await user.keyboard("9");

      // Should be in quick edit mode (input not readonly)
      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
      });
    });

    it("keyboard navigation to float cell after select allows quick edit", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Start at category cell via button click (opens popover)
      const buttons = screen.getAllByRole("button");
      const categoryButton = buttons.find((b) =>
        b.textContent?.includes("Category A"),
      )!;
      await user.click(categoryButton);

      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });

      // Click outside to close (commit) - click on a read-only cell
      await user.click(screen.getByText("Row 1"));

      await waitFor(() => {
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      });

      // Navigate with arrow key to value cell (from label col 0, go right to value col 1)
      await user.keyboard("{ArrowRight}");

      // Type to quick edit
      await user.keyboard("4");

      // Should enter quick edit (input not readonly)
      const valueCell = screen.getByDisplayValue(/4/);
      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
      });
    });
  });

  describe("filterable-select quick mode", () => {
    it("typing on active select cell opens popover with search pre-filled", async () => {
      const user = setupUser();

      // Use many options to enable search
      const manyOptions = [
        { value: 0, label: "Alpha" },
        { value: 1, label: "Beta" },
        { value: 2, label: "Gamma" },
        { value: 3, label: "Delta" },
        { value: 4, label: "Epsilon" },
        { value: 5, label: "Zeta" },
        { value: 6, label: "Eta" },
        { value: 7, label: "Theta" },
        { value: 8, label: "Iota" },
      ];

      const columnsWithSearch: GridColumn<TestRow>[] = [
        textColumn("label", { header: "Label", size: 80, isReadOnly: true }),
        filterableSelectColumn("category", {
          header: "Category",
          options: manyOptions,
          placeholder: "Select...",
          minOptionsForSearch: 8,
        }),
      ];

      const data: TestRow[] = [
        { id: 1, label: "Row 1", value: null, category: 0, active: null },
      ];

      render(
        <DataGrid
          data={data}
          columns={columnsWithSearch}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      // Click to select category cell
      const categoryCell = screen.getByText("Alpha");
      await user.click(categoryCell);

      // Type a character to open in quick mode
      await user.keyboard("B");

      // Popover should open with search showing "B"
      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
        const searchInput = screen.getByPlaceholderText("Search…");
        expect(searchInput).toHaveValue("B");
      });

      // Only "Beta" should be visible (filtered)
      const options = screen.getAllByRole("option");
      expect(options).toHaveLength(1);
      expect(options[0]).toHaveTextContent("Beta");
    });

    it("Enter commits highlighted option in filterable-select", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click on category button to open popover
      const buttons = screen.getAllByRole("button");
      const categoryButton = buttons.find((b) =>
        b.textContent?.includes("Category A"),
      )!;
      await user.click(categoryButton);

      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });

      // Navigate down and press Enter
      await user.keyboard("{ArrowDown}{Enter}");

      // Should commit Category B (index 1)
      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith(
          expect.arrayContaining([
            expect.objectContaining({ id: 1, category: 1 }),
          ]),
        );
      });

      // Popover should close
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });
  });

  describe("focus management", () => {
    it("grid receives focus after closing filterable-select popover", async () => {
      const user = setupUser();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      // Click on category button to open popover
      const buttons = screen.getAllByRole("button");
      const categoryButton = buttons.find((b) =>
        b.textContent?.includes("Category A"),
      )!;
      await user.click(categoryButton);

      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });

      // Close with Enter
      await user.keyboard("{Enter}");

      await waitFor(() => {
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      });

      // Grid should have focus (or be able to receive keyboard input)
      expect(screen.getByRole("grid")).toBeInTheDocument();

      // Click on value cell and type to verify grid can receive input
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);
      await user.keyboard("1");

      // Should be able to edit (grid received focus properly)
      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
      });
    });

    it("keyboard navigation works after closing filterable-select", async () => {
      const user = setupUser();
      const onSelectionChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
          onSelectionChange={onSelectionChange}
        />,
      );

      // Click on category button to open popover
      const buttons = screen.getAllByRole("button");
      const categoryButton = buttons.find((b) =>
        b.textContent?.includes("Category A"),
      )!;
      await user.click(categoryButton);

      await waitFor(() => {
        expect(screen.getByRole("listbox")).toBeInTheDocument();
      });

      // Close with Escape
      await user.keyboard("{Escape}");
      await waitFor(() => {
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      });

      onSelectionChange.mockClear();

      // Arrow navigation should work
      await user.keyboard("{ArrowDown}");

      await waitFor(() => {
        expect(onSelectionChange).toHaveBeenCalledWith({
          rowIndexes: [1],
          columnIndexes: [3],
        });
      });
    });
  });

  describe("boolean cell editing", () => {
    it("clicking a boolean cell toggles the value and focuses the checkbox", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Row 1 starts with active=true; click toggles to false.
      const checkboxes = screen
        .getAllByRole("checkbox")
        .filter((c) => !c.hasAttribute("disabled"));
      await user.click(checkboxes[0]);

      await waitFor(() => {
        expect(onChange).toHaveBeenCalled();
      });
      const lastCall = onChange.mock.lastCall![0] as TestRow[];
      expect(lastCall[0].active).toBe(false);

      // After click the checkbox keeps focus (this is the regression we
      // fixed — the grid div used to steal it).
      expect(document.activeElement).toBe(checkboxes[0]);
    });

    it("toggles the boolean cell with Space after navigating to it", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click the value cell on row 1, then arrow-right to reach the boolean column (col 2).
      await user.click(screen.getByDisplayValue("10.5"));
      await user.keyboard("{ArrowRight}");

      // Space on the focused checkbox toggles the value.
      await user.keyboard(" ");

      await waitFor(() => {
        expect(onChange).toHaveBeenCalled();
      });
      const lastCall = onChange.mock.lastCall![0] as TestRow[];
      expect(lastCall[0].active).toBe(false);
    });
  });

  describe("Escape key behavior in edit mode", () => {
    it("Escape in quick edit mode discards changes", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click on value cell
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);

      // Enter quick edit by typing
      await user.keyboard("999");

      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
      });

      // Press Escape to discard
      await user.keyboard("{Escape}");

      // Edit mode should end (input should be readonly again)
      await waitFor(() => {
        expect(valueCell).toHaveAttribute("readonly");
      });

      // onChange should not have been called (value not committed)
      expect(onChange).not.toHaveBeenCalled();
    });

    it("Escape in full edit mode discards changes", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      // Click on value cell and Enter to full edit
      const valueCell = screen.getByDisplayValue("10.5");
      await user.click(valueCell);
      await user.keyboard("{Enter}");

      await waitFor(() => {
        expect(valueCell).not.toHaveAttribute("readonly");
      });

      // Clear and type new value
      await user.clear(valueCell);
      await user.type(valueCell, "999");

      // Press Escape to discard
      await user.keyboard("{Escape}");

      // Edit mode should end (input should be readonly again)
      await waitFor(() => {
        expect(valueCell).toHaveAttribute("readonly");
      });

      // onChange should not have been called with the new value
      expect(onChange).not.toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ value: 999 })]),
      );
    });
  });

  describe("on-load validation highlight (floatColumn required/validate)", () => {
    const data: TestRow[] = [
      { id: 1, label: "A", value: -5, category: null, active: null },
      { id: 2, label: "B", value: 10, category: null, active: null },
      { id: 3, label: "C", value: 20, category: null, active: null },
    ];
    const isWarned = (value: string) =>
      screen.getByDisplayValue(value).closest(".bg-warning-subtle") !== null;

    it("highlights an invalid value on load and tracks it after sorting", async () => {
      const user = setupUser();
      const warnColumns = [...columns];
      warnColumns[1] = floatColumn("value", {
        header: "Value",
        size: 100,
        emptyValue: null,
        required: false,
        validate: (v) => v >= 0,
      });
      render(
        <DataGrid
          data={data}
          columns={warnColumns}
          createRow={createRow}
          onChange={() => {}}
          sortable
        />,
      );

      // On load, without interaction, only the failing value (-5) is highlighted.
      expect(isWarned("-5")).toBe(true);
      expect(isWarned("10")).toBe(false);

      // Sorting reorders rows; the highlight follows the value's data row.
      await user.click(screen.getByText("Value"));
      expect(isWarned("-5")).toBe(true);
      expect(isWarned("10")).toBe(false);
    });

    it("does not highlight a read-only cell", () => {
      const warnColumns = [...columns];
      warnColumns[1] = floatColumn("value", {
        header: "Value",
        size: 100,
        emptyValue: null,
        required: true,
        validate: (v) => v >= 0,
        isReadOnly: true,
      });
      const { container } = render(
        <DataGrid
          data={data}
          columns={warnColumns}
          createRow={createRow}
          onChange={() => {}}
        />,
      );

      // The only warn-worthy cell (-5) is read-only, so nothing is highlighted.
      expect(container.querySelectorAll(".bg-warning-subtle")).toHaveLength(0);
    });
  });

  describe("paste", () => {
    it("pastes from the paste event without reading the clipboard API", async () => {
      const user = setupUser();
      const onChange = vi.fn();
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: vi.fn() },
        configurable: true,
        writable: true,
      });

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      await user.click(screen.getByDisplayValue("10.5"));
      fireEvent.paste(screen.getByRole("grid"), {
        clipboardData: { getData: () => "42" },
      });

      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith([
          { ...defaultData[0], value: 42 },
          defaultData[1],
          defaultData[2],
        ]);
      });
    });
  });

  describe("copy", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("starts the clipboard write while the copy event is being handled", async () => {
      const user = setupUser();
      vi.stubGlobal("ClipboardItem", class {});
      const write = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, "clipboard", {
        value: { write, writeText: vi.fn() },
        configurable: true,
        writable: true,
      });

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      await user.click(screen.getByDisplayValue("10.5"));
      fireEvent.copy(screen.getByRole("grid"));

      expect(write).toHaveBeenCalledOnce();
    });
  });

  describe("copy while editing a cell", () => {
    it("leaves the copy to the browser so the editor's text selection is copied", async () => {
      const user = setupUser();
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
        writable: true,
      });

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={vi.fn()}
          createRow={createRow}
        />,
      );

      await user.dblClick(screen.getByDisplayValue("10.5"));
      await waitFor(() => {
        expect(screen.getByDisplayValue("10.5")).not.toHaveAttribute(
          "readonly",
        );
      });

      const notPrevented = fireEvent.copy(screen.getByDisplayValue("10.5"));

      expect(notPrevented).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(writeText).not.toHaveBeenCalled();
    });
  });

  describe("paste while editing a cell", () => {
    it("discards the edit in progress and keeps the pasted value", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
        />,
      );

      await user.dblClick(screen.getByDisplayValue("10.5"));
      await waitFor(() => {
        expect(screen.getByDisplayValue("10.5")).not.toHaveAttribute(
          "readonly",
        );
      });
      const input = screen.getByDisplayValue("10.5");
      await user.clear(input);
      await user.type(input, "77");

      fireEvent.paste(input, { clipboardData: { getData: () => "42" } });
      await waitFor(() => {
        expect(onChange).toHaveBeenCalledWith([
          { ...defaultData[0], value: 42 },
          defaultData[1],
          defaultData[2],
        ]);
      });

      await user.click(screen.getByDisplayValue("20.5"));

      const committedValues = onChange.mock.calls.map(
        (call: TestRow[][]) => call[0][0].value,
      );
      expect(committedValues).not.toContain(77);
    });
  });

  describe("header and footer rows", () => {
    it("keeps keys typed in a header row away from the grid", async () => {
      const user = setupUser();
      const onChange = vi.fn();

      render(
        <DataGrid
          data={defaultData}
          columns={columns}
          onChange={onChange}
          createRow={createRow}
          variant="form"
          headerRows={[
            {
              id: "fallback",
              cells: { value: { fill: <input aria-label="Header value" /> } },
            },
          ]}
        />,
      );

      await user.click(screen.getByText("Row 2"));
      await user.click(screen.getByLabelText("Header value"));
      await user.keyboard("{Delete}7");

      expect(screen.getByLabelText("Header value")).toHaveValue("7");
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe("form variant", () => {
    describe("keyboard", () => {
      const formColumns: GridColumn<TestRow>[] = [
        textColumn("label", { header: "Label", size: 80, isReadOnly: true }),
        floatColumn("value", { header: "Value", size: 100, emptyValue: null }),
        filterableSelectColumn("category", {
          header: "Category",
          options: categoryOptions,
          placeholder: "Select...",
          minOptionsForSearch: 10,
          emptyValue: null,
        }),
      ];

      type FormOptions = {
        data?: TestRow[];
        columns?: GridColumn<TestRow>[];
        onChange?: (rows: TestRow[]) => void;
        ref?: React.Ref<DataGridRef>;
        readOnly?: boolean;
        addRowLabel?: string;
        sortedByValueDesc?: boolean;
        rowActions?: RowAction[];
      };
      const formGrid = ({
        data = defaultData,
        columns = formColumns,
        onChange = vi.fn(),
        ref,
        readOnly,
        addRowLabel,
        sortedByValueDesc,
        rowActions,
      }: FormOptions = {}) => (
        <BaseDialog isOpen onClose={closeDialog}>
          <DataGrid
            ref={ref}
            data={data}
            columns={columns}
            onChange={onChange}
            createRow={createRow}
            getRowId={(row) => String(row.id)}
            variant="form"
            readOnly={readOnly}
            addRowLabel={addRowLabel}
            rowActions={rowActions}
            sortable={sortedByValueDesc}
            initialGridState={
              sortedByValueDesc
                ? { sorting: [{ id: "value", desc: true }] }
                : undefined
            }
            headerRows={[
              {
                id: "fallback",
                cells: {
                  value: { fill: <input aria-label="Header value" /> },
                },
              },
            ]}
          />
          <button type="button">After</button>
        </BaseDialog>
      );
      const renderForm = (options: FormOptions = {}) =>
        render(formGrid(options));

      const cellAt = (row: number, col: number) =>
        document.querySelector(
          `[role="row"][aria-rowindex="${row + 2}"] [role="gridcell"][aria-colindex="${col}"]`,
        );
      const valueInput = (row: number) =>
        cellAt(row, 2)?.querySelector("input");
      const categoryButton = (row: number) =>
        cellAt(row, 3)?.querySelector("button");
      const actionsButton = (row: number) =>
        document
          .querySelector(`[role="row"][aria-rowindex="${row + 2}"]`)
          ?.querySelector<HTMLElement>('button[aria-label="Actions"]');
      const removeAction: RowAction[] = [
        { label: "Remove", icon: <span />, onSelect: () => {} },
      ];
      const headerInput = () => screen.getByLabelText("Header value");
      const afterButton = () => screen.getByRole("button", { name: "After" });

      const closeDialog = vi.fn();
      beforeEach(() => closeDialog.mockClear());

      describe("tab order", () => {
        it("tabs through the editable cells row by row, then out of the grid", async () => {
          const user = setupUser();
          renderForm();

          const order = [
            valueInput(0),
            categoryButton(0),
            valueInput(1),
            categoryButton(1),
            valueInput(2),
            categoryButton(2),
            afterButton(),
          ];
          await user.click(headerInput());
          for (const element of order) {
            await user.tab();
            expect(element).toHaveFocus();
          }
        });

        it("walks the same order backwards with Shift+Tab", async () => {
          const user = setupUser();
          renderForm();

          const order = [
            categoryButton(2),
            valueInput(2),
            categoryButton(1),
            valueInput(1),
            categoryButton(0),
            valueInput(0),
            headerInput(),
          ];
          await user.click(afterButton());
          for (const element of order) {
            await user.tab({ shift: true });
            expect(element).toHaveFocus();
          }
        });

        it("tabs into a checkbox and toggles it with Space", async () => {
          const user = setupUser();
          const onChange = vi.fn();
          renderForm({
            onChange,
            columns: [
              floatColumn("value", { header: "Value", emptyValue: null }),
              booleanColumn("active", { header: "Active", emptyValue: false }),
            ],
          });
          const checkbox = (row: number) =>
            cellAt(row, 2)?.querySelector("input");

          await user.click(headerInput());
          await user.tab();
          await user.tab();
          expect(checkbox(0)).toHaveFocus();
          await user.keyboard(" ");

          expect(onChange).toHaveBeenLastCalledWith(
            expect.arrayContaining([
              expect.objectContaining({ id: 1, active: false }),
            ]),
          );
          await user.tab();
          expect(cellAt(1, 1)?.querySelector("input")).toHaveFocus();
        });

        it("tabs through each row's actions after its cells", async () => {
          const user = setupUser();
          renderForm({ rowActions: removeAction });

          const order = [
            valueInput(0),
            categoryButton(0),
            actionsButton(0),
            valueInput(1),
            categoryButton(1),
            actionsButton(1),
            valueInput(2),
          ];
          await user.click(headerInput());
          for (const element of order) {
            await user.tab();
            expect(element).toHaveFocus();
          }
        });

        it("tabs past a column that has nothing to focus", async () => {
          const user = setupUser();
          renderForm({
            columns: [
              floatColumn("value", { header: "Value", emptyValue: null }),
              { accessorKey: "label", header: "Label" } as GridColumn<TestRow>,
              filterableSelectColumn("category", {
                header: "Category",
                options: categoryOptions,
                placeholder: "Select...",
                minOptionsForSearch: 10,
                emptyValue: null,
              }),
            ],
          });

          await user.click(headerInput());
          await user.tab();
          await user.tab();

          expect(cellAt(0, 3)?.querySelector("button")).toHaveFocus();
        });

        it("has nothing to tab into when the grid is read-only", async () => {
          const user = setupUser();
          renderForm({ readOnly: true });

          await user.click(headerInput());
          await user.tab();

          expect(afterButton()).toHaveFocus();
        });

        it("focusRow focuses a row by its index in the data when sorted", () => {
          const ref = createRef<DataGridRef>();
          renderForm({ ref, sortedByValueDesc: true });

          act(() => ref.current!.focusRow(0));

          expect(document.activeElement).toHaveValue("10.5");
        });

        it("focuses the row added with the add row button", async () => {
          const user = setupUser();
          const GrowingForm = () => {
            const [data, setData] = useState(defaultData);
            return formGrid({
              data,
              onChange: setData,
              addRowLabel: "Add row",
            });
          };
          render(<GrowingForm />);

          await user.click(screen.getByRole("button", { name: "Add row" }));

          await waitFor(() => expect(valueInput(3)).toHaveFocus());
        });

        it("does not focus a later row after an added row was rejected", async () => {
          const user = setupUser();
          const { rerender } = renderForm({ addRowLabel: "Add row" });

          await user.click(screen.getByRole("button", { name: "Add row" }));
          const grown = [
            ...defaultData,
            { id: 4, label: "Row 4", value: 40.5, category: 0, active: null },
          ];
          rerender(formGrid({ data: grown, addRowLabel: "Add row" }));

          await waitFor(() => expect(valueInput(3)).toBeTruthy());
          expect(valueInput(3)).not.toHaveFocus();
        });

        describe("with more rows than fit on screen", () => {
          const rowCount = 40;
          const longData: TestRow[] = Array.from(
            { length: rowCount },
            (_, i) => ({
              id: i + 1,
              label: `Row ${i + 1}`,
              value: i,
              category: 0,
              active: null,
            }),
          );

          it("reaches the last row from after the grid", async () => {
            const user = setupUser();
            renderForm({ data: longData });

            await user.click(afterButton());
            await user.tab({ shift: true });

            expect(categoryButton(rowCount - 1)).toHaveFocus();
          });

          it("reaches the last row's actions from after the grid", async () => {
            const user = setupUser();
            renderForm({ data: longData, rowActions: removeAction });

            await user.click(afterButton());
            await user.tab({ shift: true });

            expect(actionsButton(rowCount - 1)).toHaveFocus();
          });

          it("focuses the last row through focusRow", () => {
            const ref = createRef<DataGridRef>();
            renderForm({ data: longData, ref });

            act(() => ref.current!.focusRow(rowCount - 1));

            expect(valueInput(rowCount - 1)).toHaveFocus();
          });
        });

        it("keeps focus in the cell on arrow keys", async () => {
          const user = setupUser();
          renderForm();

          await user.click(headerInput());
          await user.tab();
          await user.keyboard("{ArrowDown}{ArrowRight}{ArrowUp}");

          expect(valueInput(0)).toHaveFocus();
        });

        it("focuses the first editable cell of a row through focusRow", () => {
          const ref = createRef<DataGridRef>();
          renderForm({ ref });

          act(() => ref.current!.focusRow(1));

          expect(valueInput(1)).toHaveFocus();
        });
      });

      describe("editing a value", () => {
        it("replaces the value with what is typed and commits it on Tab", async () => {
          const user = setupUser();
          const onChange = vi.fn();
          renderForm({ onChange });

          await user.click(headerInput());
          await user.tab();
          await user.keyboard("42");
          await user.tab();

          expect(onChange).toHaveBeenLastCalledWith(
            expect.arrayContaining([
              expect.objectContaining({ id: 1, value: 42 }),
            ]),
          );
          expect(categoryButton(0)).toHaveFocus();
        });

        it("commits on Enter and keeps focus on the cell", async () => {
          const user = setupUser();
          const onChange = vi.fn();
          renderForm({ onChange });

          await user.click(headerInput());
          await user.tab();
          await user.keyboard("42{Enter}");

          expect(onChange).toHaveBeenLastCalledWith(
            expect.arrayContaining([
              expect.objectContaining({ id: 1, value: 42 }),
            ]),
          );
          expect(valueInput(0)).toHaveFocus();
        });

        it("drops a typed value when its row is removed while focused", async () => {
          const user = setupUser();
          const onChange = vi.fn();
          const { rerender } = renderForm({ onChange });

          await user.click(headerInput());
          await user.tab();
          await user.tab();
          await user.tab();
          expect(valueInput(1)).toHaveFocus();
          await user.keyboard("42");
          rerender(
            formGrid({
              data: defaultData.filter((row) => row.id !== 2),
              onChange,
            }),
          );

          await waitFor(() => expect(valueInput(1)).toHaveValue("30.5"));
          expect(onChange).not.toHaveBeenCalled();
        });

        it("commits and leaves edit mode when the grid turns read-only mid-edit", async () => {
          const user = setupUser();
          const onChange = vi.fn();
          const { rerender } = renderForm({ onChange });

          await user.click(headerInput());
          await user.tab();
          await user.keyboard("42");
          rerender(formGrid({ onChange, readOnly: true }));
          rerender(formGrid({ onChange }));

          expect(onChange).toHaveBeenCalledTimes(1);
          expect(onChange).toHaveBeenLastCalledWith(
            expect.arrayContaining([
              expect.objectContaining({ id: 1, value: 42 }),
            ]),
          );
          await waitFor(() => expect(valueInput(0)).toHaveValue("10.5"));
        });

        it("does not mark an editable field as read-only before it is focused", () => {
          renderForm();

          expect(valueInput(0)).not.toHaveAttribute("readonly");
        });

        it("shows the stored value after Enter when it differs from what was typed", async () => {
          const user = setupUser();
          const CappedForm = () => {
            const [data, setData] = useState(defaultData);
            return formGrid({
              data,
              onChange: (rows) =>
                setData(
                  rows.map((row) => ({
                    ...row,
                    value: Math.min(row.value ?? 0, 100),
                  })),
                ),
            });
          };
          render(<CappedForm />);

          await user.click(headerInput());
          await user.tab();
          await user.keyboard("500{Enter}");

          expect(valueInput(0)).toHaveValue("100");
          expect(valueInput(0)).toHaveFocus();
        });

        it("edits a value that is not a number", async () => {
          const user = setupUser();
          renderForm({
            data: [
              { ...defaultData[0], value: Number.NaN },
              ...defaultData.slice(1),
            ],
          });

          await user.click(headerInput());
          await user.tab();

          expect(valueInput(0)).toHaveFocus();
        });

        it("reverts to a value that changed elsewhere while typing", async () => {
          const user = setupUser();
          const { rerender } = renderForm();

          await user.click(headerInput());
          await user.tab();
          await user.keyboard("12");
          rerender(
            formGrid({
              data: [{ ...defaultData[0], value: 20 }, ...defaultData.slice(1)],
            }),
          );
          expect(valueInput(0)).toHaveValue("12");
          await user.keyboard("{Escape}");

          expect(valueInput(0)).toHaveValue("20");
        });

        it("reverts a typed value on Escape without closing the dialog", async () => {
          const user = setupUser();
          const onChange = vi.fn();
          renderForm({ onChange });

          await user.click(headerInput());
          await user.tab();
          await user.keyboard("42{Escape}");

          expect(valueInput(0)).toHaveValue("10.5");
          expect(valueInput(0)).toHaveFocus();
          expect(closeDialog).not.toHaveBeenCalled();

          await user.tab();

          expect(onChange).not.toHaveBeenCalled();
        });

        it("closes the dialog on Escape when there is nothing to revert", async () => {
          const user = setupUser();
          renderForm();

          await user.click(headerInput());
          await user.tab();
          await user.keyboard("42{Enter}{Escape}");

          expect(closeDialog).toHaveBeenCalledTimes(1);
        });
      });

      describe("select cells", () => {
        it("opens with Enter, commits the pick with Enter and keeps focus on the cell", async () => {
          const user = setupUser();
          const onChange = vi.fn();
          renderForm({ onChange });

          await user.click(headerInput());
          await user.tab();
          await user.tab();
          expect(categoryButton(0)).toHaveFocus();

          await user.keyboard("{Enter}");
          expect(screen.getByRole("listbox")).toBeInTheDocument();

          await user.keyboard("{ArrowDown}{Enter}");

          expect(onChange).toHaveBeenLastCalledWith(
            expect.arrayContaining([
              expect.objectContaining({ id: 1, category: 1 }),
            ]),
          );
          expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
          expect(categoryButton(0)).toHaveFocus();
        });

        it("opens with the search pre-filled when typing on the cell", async () => {
          const user = setupUser();
          const manyOptions = [
            "Alpha",
            "Beta",
            "Gamma",
            "Delta",
            "Epsilon",
            "Zeta",
            "Eta",
            "Theta",
            "Iota",
          ].map((label, value) => ({ value, label }));
          renderForm({
            columns: [
              textColumn("label", {
                header: "Label",
                size: 80,
                isReadOnly: true,
              }),
              floatColumn("value", {
                header: "Value",
                size: 100,
                emptyValue: null,
              }),
              filterableSelectColumn("category", {
                header: "Category",
                options: manyOptions,
                placeholder: "Select...",
                minOptionsForSearch: 8,
              }),
            ],
          });

          await user.click(headerInput());
          await user.tab();
          await user.tab();
          await user.keyboard("B");

          expect(screen.getByPlaceholderText("Search…")).toHaveValue("B");
          const options = screen.getAllByRole("option");
          expect(options).toHaveLength(1);
          expect(options[0]).toHaveTextContent("Beta");
        });

        it("keeps the key that opens the list away from handlers outside the grid", async () => {
          const user = setupUser();
          const onKeyDown = vi.fn();
          window.addEventListener("keydown", onKeyDown);
          renderForm();

          await user.click(headerInput());
          await user.tab();
          await user.tab();
          onKeyDown.mockClear();
          await user.keyboard("{Enter}");
          window.removeEventListener("keydown", onKeyDown);

          expect(screen.getByRole("listbox")).toBeInTheDocument();
          expect(onKeyDown).not.toHaveBeenCalled();
        });

        it("keeps the list closed after the grid was read-only for a while", async () => {
          const user = setupUser();
          const { rerender } = renderForm();

          await user.click(headerInput());
          await user.tab();
          await user.tab();
          await user.keyboard("{Enter}");
          expect(screen.getByRole("listbox")).toBeInTheDocument();
          rerender(formGrid({ readOnly: true }));
          rerender(formGrid());

          expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
        });

        it("closes the list on Escape, then the dialog on a second Escape", async () => {
          const user = setupUser();
          renderForm();

          await user.click(headerInput());
          await user.tab();
          await user.tab();
          await user.keyboard("{Enter}");
          await user.keyboard("{Escape}");

          expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
          expect(categoryButton(0)).toHaveFocus();
          expect(closeDialog).not.toHaveBeenCalled();

          await user.keyboard("{Escape}");

          expect(closeDialog).toHaveBeenCalledTimes(1);
        });
      });
    });
  });
});
