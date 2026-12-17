import React, {
  useState,
  useRef,
  useCallback,
  useMemo,
  useEffect,
} from "react";
import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import { ChevronDownIcon } from "src/icons";
import type { Row, RowData } from "@tanstack/react-table";
import {
  SelectorAction,
  SelectorList,
  SelectorListOption,
  isSelectorEmpty,
  useSelectorPortalContainer,
} from "@epanet-js/ui-kit";
import { CellProps, GridColumn } from "../types";
import { type ColumnKey, resolveColumnKey } from "./column-key";

export type FilterableSelectOption<
  T extends string | number | boolean = string,
> = {
  value: T;
  label: string;
  enabled?: boolean;
};

type FilterableSelectCellProps<
  T extends string | number | boolean = string | number | boolean,
> = {
  options: FilterableSelectOption<T>[];
  placeholder: string;
  emptyOptionLabel?: string;
  minOptionsForSearch?: number;
  actions?: SelectorAction[];
  allowNew?: boolean;
  createLabel?: (query: string) => string;
  validateNew?: (query: string) => boolean;
  onHighlightChange?: (value: T | null) => void;
  isOptionDisabled?: (value: T, row: unknown) => boolean;
};

// Creatable columns hold free text, where a value differing only in case is the
// same one, so it resolves to the option that stands for it.
const findOption = <T extends string | number | boolean>(
  options: FilterableSelectOption<T>[],
  value: T | null,
  allowNew?: boolean,
): FilterableSelectOption<T> | undefined => {
  const exact = options.find((option) => option.value === value);
  if (exact || !allowNew || typeof value !== "string") return exact;

  const key = value.toLowerCase();
  return options.find(
    (option) =>
      typeof option.value === "string" && option.value.toLowerCase() === key,
  );
};

export function FilterableSelectCell({
  variant,
  value,
  onChange,
  stopEditing,
  startEditing,
  isActive,
  editMode,
  readOnly,
  row,
  options,
  placeholder,
  emptyOptionLabel,
  minOptionsForSearch,
  actions,
  allowNew,
  createLabel,
  validateNew,
  onHighlightChange,
  isOptionDisabled,
}: CellProps<string | number | boolean | null> &
  FilterableSelectCellProps<string | number | boolean>) {
  const isForm = variant === "form";
  const [isFormOpen, setFormOpen] = useState(false);
  if (readOnly && isFormOpen) setFormOpen(false);
  const isOpen = isForm ? isFormOpen : !!editMode;
  const open = useCallback(
    () => (isForm ? setFormOpen(true) : startEditing()),
    [isForm, startEditing],
  );
  const close = useCallback(
    () => (isForm ? setFormOpen(false) : stopEditing()),
    [isForm, stopEditing],
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const portalContainer = useSelectorPortalContainer();
  const [initialQuery, setInitialQuery] = useState("");

  const listOptions: SelectorListOption<string | number | boolean>[] = useMemo(
    () =>
      isOpen
        ? options.map((o) => ({
            value: o.value,
            label: o.label,
            disabled:
              o.enabled === false ||
              (isOptionDisabled?.(o.value, row) ?? false),
          }))
        : [],
    [options, isOpen, isOptionDisabled, row],
  );

  const selectedOption = useMemo(
    () => findOption(options, value, allowNew),
    [options, value, allowNew],
  );

  // A creatable column can legitimately hold a value the options do not list,
  // so it shows itself rather than reading as empty.
  const displayLabel =
    selectedOption?.label ??
    (allowNew && value != null && value !== "" ? String(value) : placeholder);
  const isEmptyValue = !selectedOption && displayLabel === placeholder;

  useEffect(
    function syncCellIsActive() {
      if (isActive) {
        buttonRef.current?.focus();
      }
    },
    [isActive],
  );

  useEffect(
    function clearInitialQueryOnClose() {
      if (!isOpen) setInitialQuery("");
    },
    [isOpen],
  );

  const handleTriggerKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const EXCLUDED_KEYS = [
        "ArrowUp",
        "ArrowLeft",
        "ArrowDown",
        "Esc",
        "Delete",
        "Backspace",
        "Tab",
      ];
      if (
        isForm &&
        !isOpen &&
        ["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)
      ) {
        e.preventDefault();
        e.stopPropagation();
        open();
        return;
      }
      if (EXCLUDED_KEYS.includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (e.key.length === 1) {
        e.preventDefault();
        e.stopPropagation();
        setInitialQuery(e.key);
        open();
      }
    },
    [isForm, isOpen, open],
  );

  const handleCommit = (v: string | number | boolean | null) => {
    onChange(v);
    close();
  };

  const hoverHandlers = onHighlightChange
    ? {
        onMouseEnter: () => onHighlightChange(value),
        onMouseLeave: () => onHighlightChange(null),
      }
    : {};

  if (readOnly) {
    return (
      <div
        className={clsx(
          "w-full h-full px-2 flex items-center text-size-base",
          variant === "form" ? "bg-transparent" : "bg-panel",
        )}
        {...hoverHandlers}
      >
        <span
          className={clsx(
            "truncate",
            isEmptyValue ? "text-subtle" : "text-default",
          )}
        >
          {displayLabel}
        </span>
      </div>
    );
  }

  return (
    <div className="w-full h-full" {...hoverHandlers}>
      <Popover.Root
        open={isOpen}
        onOpenChange={(nextOpen) => (nextOpen ? open() : close())}
      >
        <Popover.Trigger asChild>
          <button
            ref={buttonRef}
            type="button"
            tabIndex={isForm ? 0 : -1}
            onKeyDown={handleTriggerKeyDown}
            className={clsx(
              "w-full h-full pl-2 flex items-center justify-between gap-1 text-size-base text-default bg-transparent border-none outline-hidden text-left min-w-0",
              isForm && "pr-1",
            )}
          >
            <span className={clsx("truncate", isEmptyValue && "text-subtle")}>
              {displayLabel}
            </span>
            <div className="pl-1">
              <ChevronDownIcon />
            </div>
          </button>
        </Popover.Trigger>

        <Popover.Portal container={portalContainer ?? undefined}>
          <Popover.Content
            side="bottom"
            align="start"
            className="bg-popover min-w-(--radix-popover-trigger-width) max-h-(--radix-popover-content-available-height) border border-strong text-size-base rounded-base shadow-md z-50 mt-1 overflow-hidden flex flex-col"
            onOpenAutoFocus={(e) => e.preventDefault()}
            onPointerDownOutside={(e) => {
              if (buttonRef.current?.contains(e.target as Node)) {
                e.preventDefault();
              }
            }}
          >
            {isOpen && (
              <SelectorList<string | number | boolean>
                options={listOptions}
                selected={value}
                nullable
                onCommit={handleCommit}
                onClose={close}
                clearLabel={emptyOptionLabel}
                actions={actions}
                allowNew={allowNew}
                createLabel={createLabel}
                minOptionsForSearch={minOptionsForSearch}
                validateNew={validateNew}
                initialQuery={initialQuery}
                onActiveOptionChange={onHighlightChange}
              />
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

export function filterableSelectColumn<
  T extends string | number | boolean = string,
  TData extends RowData = RowData,
>(
  key: ColumnKey<TData, T | null>,
  options: {
    header: string;
    size?: number;
    options: FilterableSelectOption<T>[];
    placeholder?: string;
    emptyOptionLabel?: string;
    emptyValue?: T | null;
    minOptionsForSearch?: number;
    isReadOnly?: boolean | ((rowIndex: number) => boolean);
    actions?: SelectorAction[];
    allowNew?: boolean;
    createLabel?: (query: string) => string;
    validateNew?: (query: string) => boolean;
    validate?: (value: T) => boolean;
    onHighlightChange?: (value: T | null) => void;
    isOptionDisabled?: (value: T, row: TData) => boolean;
  },
): GridColumn<TData> {
  const isEmpty = isSelectorEmpty(options.options, {
    allowNew: options.allowNew,
    actions: options.actions,
  });
  const resolveReadOnly = (rowIndex: number) =>
    typeof options.isReadOnly === "function"
      ? options.isReadOnly(rowIndex)
      : (options.isReadOnly ?? false);

  const column = {
    ...resolveColumnKey(key),
    header: options.header,
    size: options.size,
    sortingFn: (rowA: Row<TData>, rowB: Row<TData>, columnId: string) => {
      const aVal = rowA.getValue(columnId);
      const bVal = rowB.getValue(columnId);
      const aLabel =
        options.options.find((o) => o.value === aVal)?.label ??
        String(aVal ?? "");
      const bLabel =
        options.options.find((o) => o.value === bVal)?.label ??
        String(bVal ?? "");
      return aLabel.localeCompare(bLabel);
    },
    meta: {
      autoSizeExtraWidth: 32,
      placeholder: options.placeholder,
      copyValue: (v: T | null) => {
        const match = findOption(options.options, v, options.allowNew);
        if (match) return match.label;
        return options.allowNew && v != null && v !== "" ? String(v) : "";
      },
      pasteValue: (v: string) => {
        const match = options.options.find(
          (opt) =>
            opt.enabled !== false &&
            (String(opt.value) === v ||
              opt.label.toLowerCase() === v.toLowerCase()),
        );
        if (match) return match.value;
        if (v === "") return options.emptyValue;
        return undefined;
      },
      deleteValue: options.emptyValue,
      hasWarning: (value: T | null) =>
        value != null && options.validate !== undefined
          ? !options.validate(value)
          : false,
      isReadOnly: isEmpty ? true : options.isReadOnly,
      cellComponent: (props: CellProps<T | null>) => (
        <FilterableSelectCell
          {...(props as CellProps<string | number | boolean | null>)}
          readOnly={
            isEmpty || props.readOnly || resolveReadOnly(props.rowIndex)
          }
          options={
            options.options as FilterableSelectOption<
              string | number | boolean
            >[]
          }
          placeholder={options.placeholder ?? ""}
          emptyOptionLabel={options.emptyOptionLabel}
          minOptionsForSearch={options.minOptionsForSearch}
          actions={options.actions}
          allowNew={options.allowNew}
          createLabel={options.createLabel}
          validateNew={options.validateNew}
          onHighlightChange={
            options.onHighlightChange as
              | ((value: string | number | boolean | null) => void)
              | undefined
          }
          isOptionDisabled={
            options.isOptionDisabled as
              | ((value: string | number | boolean, row: unknown) => boolean)
              | undefined
          }
        />
      ),
    },
  };
  return column as GridColumn<TData>;
}
