import { useCallback, useEffect, useRef } from "react";
import type { TextDraft } from "./use-text-draft";

type Options = {
  draft: TextDraft;
  enabled: boolean;
  setIsFocused: (isFocused: boolean) => void;
};

export function useFocusTextInput({ draft, enabled, setIsFocused }: Options) {
  const { inputRef, hasChange, commit, keepAsBaseline, revert } = draft;
  const hasPendingChange = enabled && hasChange;

  const commitPendingChangeRef = useRef(() => {});
  useEffect(() => {
    commitPendingChangeRef.current = hasPendingChange
      ? () => {
          commitPendingChangeRef.current = () => {};
          commit();
        }
      : () => {};
  });

  const selectOnMouseUpRef = useRef(false);
  const onMouseDown = useCallback((e: React.MouseEvent<HTMLInputElement>) => {
    selectOnMouseUpRef.current = e.currentTarget !== document.activeElement;
  }, []);
  const onMouseUp = useCallback((e: React.MouseEvent<HTMLInputElement>) => {
    if (!selectOnMouseUpRef.current) return;
    selectOnMouseUpRef.current = false;
    const input = e.currentTarget;
    if (input.selectionStart !== input.selectionEnd) return;
    e.preventDefault();
    input.select();
  }, []);

  const ref = useCallback(
    (input: HTMLInputElement | null) => {
      inputRef.current = input;
      if (input) return;
      commitPendingChangeRef.current();
      setIsFocused(false);
    },
    [inputRef, setIsFocused],
  );

  const onFocus = useCallback(() => setIsFocused(true), [setIsFocused]);

  const onBlur = useCallback(() => {
    setIsFocused(false);
    commitPendingChangeRef.current();
  }, [setIsFocused]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (hasPendingChange && commit()) keepAsBaseline();
      } else if (e.key === "Escape" && hasPendingChange) {
        e.preventDefault();
        revert();
      }
    },
    [hasPendingChange, commit, keepAsBaseline, revert],
  );

  return {
    ref,
    onFocus,
    onBlur,
    onKeyDown,
    onMouseDown,
    onMouseUp,
    "data-escape-reverts": hasPendingChange || undefined,
  };
}
