import { useCallback, useRef } from "react";
import { useUserTracking } from "src/infra/user-tracking";
import { useSetAtom } from "jotai";
import { dialogAtom } from "src/state/dialog";
import { useEarlyAccess } from "src/hooks/use-early-access";
import { useStartBlankProject } from "src/hooks/persistence/use-start-new-project";
import { useUnsavedChangesCheck } from "./check-unsaved-changes";
import { contentViewAtom, type ModelBuildStart } from "src/state/content-view";

const buildModelBuildViewUrl = (): string => {
  const url = new URL(window.location.href);
  url.searchParams.set("view", "modelBuild");
  return url.toString();
};

export const useOpenModelBuilder = () => {
  const userTracking = useUserTracking();
  const setDialogState = useSetAtom(dialogAtom);
  const onlyEarlyAccess = useEarlyAccess();
  const checkUnsavedChanges = useUnsavedChangesCheck();
  const startBlankProject = useStartBlankProject();
  const setContentView = useSetAtom(contentViewAtom);
  const isOpeningRef = useRef(false);

  const openModelBuilder = useCallback(
    ({ source, start }: { source: string | null; start?: ModelBuildStart }) => {
      onlyEarlyAccess(() => {
        checkUnsavedChanges(async () => {
          if (isOpeningRef.current) return;
          isOpeningRef.current = true;
          try {
            if (source) {
              userTracking.capture({ name: "modelBuilder.opened", source });
            }

            const started = await startBlankProject();
            if (!started) return;

            setDialogState(null);
            setContentView({
              type: "modelBuild",
              step: null,
              start,
              openId: Date.now(),
            });
          } finally {
            isOpeningRef.current = false;
          }
        });
      }, buildModelBuildViewUrl());
    },
    [
      userTracking,
      setDialogState,
      onlyEarlyAccess,
      checkUnsavedChanges,
      startBlankProject,
      setContentView,
    ],
  );

  return openModelBuilder;
};
