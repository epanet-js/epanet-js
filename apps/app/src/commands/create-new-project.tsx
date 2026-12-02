import { useCallback } from "react";
import { useSetAtom } from "jotai";
import { dialogAtom } from "src/state/dialog";
import { useUnsavedChangesCheck } from "./check-unsaved-changes";
import { useUserTracking, type NewModelSource } from "src/infra/user-tracking";

export const createNewShortcut = "alt+n";

export const useNewProject = () => {
  const checkUnsavedChanges = useUnsavedChangesCheck();
  const setDialogState = useSetAtom(dialogAtom);
  const userTracking = useUserTracking();

  const createNew = useCallback(
    ({ source }: { source: NewModelSource }) => {
      userTracking.capture({
        name: "newModel.started",
        source,
      });
      setDialogState({ type: "createNew", source });
    },
    [setDialogState, userTracking],
  );

  return useCallback(
    ({ source }: { source: NewModelSource }) => {
      checkUnsavedChanges(() => createNew({ source }));
    },
    [checkUnsavedChanges, createNew],
  );
};
