import { useState } from "react";
import clsx from "clsx";
import type { DataGridVariant, EditMode } from "../types";
import { useTextDraft } from "./use-text-draft";
import { useEditModeTextInput } from "./use-edit-mode-text-input";
import { useFocusTextInput } from "./use-focus-text-input";

type UseEditableTextInputOptions<T> = {
  value: T;
  variant?: DataGridVariant;
  editMode: EditMode;
  onChange: (value: T) => void;
  stopEditing: () => void;
  /**
   * Convert the raw input string back into a typed value to commit.
   * Return `undefined` to skip the commit (e.g. invalid input).
   */
  parse: (raw: string) => T | undefined;
  /** Convert a committed value into its display string. */
  format: (value: T) => string;
  /**
   * Convert a value into the string shown in the input when edit mode begins.
   * Defaults to `format`. Useful when the editing representation differs from
   * the display representation (e.g. full-precision number while editing).
   */
  formatForEdit?: (value: T) => string;
  /** Keys that commit and let navigation through in `quick` edit mode. */
  quickNavKeys?: readonly string[];
};

const DEFAULT_QUICK_NAV_KEYS = ["ArrowUp", "ArrowDown", "Tab"] as const;

export function useEditableTextInput<T>({
  value,
  variant,
  editMode: gridEditMode,
  onChange,
  stopEditing,
  parse,
  format,
  formatForEdit,
  quickNavKeys = DEFAULT_QUICK_NAV_KEYS,
}: UseEditableTextInputOptions<T>) {
  const editsOnFocus = variant === "form";
  const [isFocused, setIsFocused] = useState(false);
  const editMode: EditMode = editsOnFocus ? isFocused && "full" : gridEditMode;

  const draft = useTextDraft({
    value,
    editMode,
    editsOnFocus,
    onChange,
    parse,
    format,
    formatForEdit,
  });

  const editModeInput = useEditModeTextInput({
    draft,
    editMode,
    stopEditing,
    quickNavKeys,
  });
  const focusInput = useFocusTextInput({
    draft,
    enabled: editsOnFocus,
    setIsFocused,
  });

  return {
    editMode,
    editValue: draft.editValue,
    setEditValue: draft.setEditValue,
    hasError: draft.hasError,
    setHasError: draft.setHasError,
    committedDisplay: draft.committedDisplay,
    inputProps: {
      ...(editsOnFocus ? focusInput : editModeInput),
      readOnly: !editMode && !editsOnFocus,
      tabIndex: editsOnFocus ? undefined : -1,
    },
    inputClassName: clsx(
      // Mousetrap forces availability of global hot keys when not editing
      // pointer-events-none prevents text selection highlight when not editing
      !editMode && "mousetrap",
      !editMode && !editsOnFocus && "pointer-events-none",
    ),
  };
}
