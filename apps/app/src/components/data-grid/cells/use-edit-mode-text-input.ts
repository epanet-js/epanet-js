import { useCallback, useLayoutEffect, useRef } from "react";
import type { EditMode } from "../types";
import type { TextDraft } from "./use-text-draft";

type Options = {
  draft: TextDraft;
  editMode: EditMode;
  stopEditing: () => void;
  quickNavKeys: readonly string[];
};

export function useEditModeTextInput({
  draft,
  editMode,
  stopEditing,
  quickNavKeys,
}: Options) {
  const { commit } = draft;
  const shouldCommitOnBlurRef = useRef(false);

  useLayoutEffect(
    function commitOnBlurOnceEditing() {
      if (editMode) shouldCommitOnBlurRef.current = true;
    },
    [editMode],
  );

  const onBlur = useCallback(() => {
    if (!shouldCommitOnBlurRef.current) return;
    shouldCommitOnBlurRef.current = false;
    commit();
  }, [commit]);

  const onPaste = useCallback(() => {
    if (!editMode) return;
    shouldCommitOnBlurRef.current = false;
  }, [editMode]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // The input keeps focus when the cell isn't in edit mode (it's just
      // readonly), so onKeyDown still fires. Bail out so keys bubble to the
      // grid for selection/navigation — otherwise commit() would run with
      // an empty editValue and wipe the cell.
      if (!editMode) return;
      if (e.key === "Enter") {
        e.preventDefault();
        shouldCommitOnBlurRef.current = false;
        commit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        shouldCommitOnBlurRef.current = false;
        stopEditing();
      } else if (editMode === "quick" && quickNavKeys.includes(e.key)) {
        commit();
      }
    },
    [editMode, commit, stopEditing, quickNavKeys],
  );

  return { ref: draft.inputRef, onBlur, onPaste, onKeyDown };
}
