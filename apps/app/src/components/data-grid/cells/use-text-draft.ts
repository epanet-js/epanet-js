import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { EditMode } from "../types";

type UseTextDraftOptions<T> = {
  value: T;
  editMode: EditMode;
  editsOnFocus: boolean;
  onChange: (value: T) => void;
  parse: (raw: string) => T | undefined;
  format: (value: T) => string;
  formatForEdit?: (value: T) => string;
};

export type TextDraft = {
  inputRef: React.MutableRefObject<HTMLInputElement | null>;
  editValue: string;
  setEditValue: (value: string) => void;
  hasError: boolean;
  setHasError: (hasError: boolean) => void;
  hasChange: boolean;
  commit: () => boolean;
  keepAsBaseline: () => void;
  revert: () => void;
  committedDisplay: string | null;
};

export function useTextDraft<T>({
  value,
  editMode,
  editsOnFocus,
  onChange,
  parse,
  format,
  formatForEdit,
}: UseTextDraftOptions<T>): TextDraft {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [editValue, setEditValue] = useState("");
  const [hasError, setHasError] = useState(false);
  const [prevEditMode, setPrevEditMode] = useState<EditMode>(false);
  const [baseline, setBaseline] = useState("");
  const [shownValue, setShownValue] = useState(value);

  const initFormatter = formatForEdit ?? format;

  if (editMode && editMode !== prevEditMode) {
    const initial = initFormatter(value);
    setPrevEditMode(editMode);
    setEditValue(initial);
    setBaseline(initial);
    setShownValue(value);
    setHasError(false);
  } else if (editsOnFocus && editMode && !Object.is(value, shownValue)) {
    setShownValue(value);
    const current = initFormatter(value);
    if (editValue === baseline) setEditValue(current);
    setBaseline(current);
  }
  if (!editMode && prevEditMode) {
    setPrevEditMode(false);
    setHasError(false);
  }

  useLayoutEffect(
    function syncInputFocusAndSelection() {
      const input = inputRef.current;
      if (!input) return;
      if (editMode) {
        input.focus();
        input.select();
      } else if (!editsOnFocus) {
        // Collapse any leftover text selection when exiting edit mode.
        input.setSelectionRange(0, 0);
      }
    },
    [editMode, editsOnFocus],
  );

  // Bridges the gap between an in-cell commit and the parent re-rendering
  // with the new prop value. Without this, the cell flickers back to the
  // previous value when edit mode exits but `value` hasn't propagated yet
  // (e.g. async row derivation upstream).
  const [committedDisplay, setCommittedDisplay] = useState<string | null>(null);
  const committedValueRef = useRef<T | undefined>(undefined);

  useEffect(
    function preventOldValueFlickerOnCommit() {
      if (committedDisplay === null) return;
      if (value === committedValueRef.current) {
        setCommittedDisplay(null);
        return;
      }
      // Failsafe: if the change is rejected upstream and `value` never
      // catches up, clear after a short delay so the cell doesn't get
      // stuck showing the committed string.
      const id = setTimeout(() => setCommittedDisplay(null), 100);
      return () => clearTimeout(id);
    },
    [value, committedDisplay],
  );

  if (editMode && committedDisplay !== null) {
    setCommittedDisplay(null);
  }

  const commit = useCallback(() => {
    const newValue = parse(editValue);
    if (newValue === undefined) return false;
    committedValueRef.current = newValue;
    setCommittedDisplay(format(newValue));
    onChange(newValue);
    return true;
  }, [editValue, parse, format, onChange]);

  const keepAsBaseline = useCallback(() => setBaseline(editValue), [editValue]);

  const revert = useCallback(() => {
    setEditValue(baseline);
    setHasError(false);
  }, [baseline]);

  return {
    inputRef,
    editValue,
    setEditValue,
    hasError,
    setHasError,
    hasChange: !!editMode && editValue !== baseline,
    commit,
    keepAsBaseline,
    revert,
    committedDisplay,
  };
}
