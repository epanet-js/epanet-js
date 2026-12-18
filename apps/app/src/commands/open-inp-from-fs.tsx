import { useUnsavedChangesCheck } from "./check-unsaved-changes";
import { useEpanetFileTypes, useImportInp } from "./import-inp";
import { useCallback } from "react";
import { captureError } from "src/infra/error-tracking";
import { OpenInpStarted, useUserTracking } from "src/infra/user-tracking";
import { useFileOpen } from "src/hooks/use-file-open";
import { describeFileTypes } from "src/lib/describe-file-types";

export const openInpFromFsShortcut = "ctrl+o";

export const useOpenInpFromFs = () => {
  const checkUnsavedChanges = useUnsavedChangesCheck();
  const importInp = useImportInp();
  const epanetFileTypes = useEpanetFileTypes();
  const userTracking = useUserTracking();
  const { openFile, isReady } = useFileOpen();

  const openInpFromFs = useCallback(
    async ({ source }: { source: string }) => {
      userTracking.capture({
        name: "openInp.started",
        source,
      });

      if (!isReady) throw new Error("FS not ready");
      try {
        const extensions = epanetFileTypes.map(({ extension }) => extension);
        const file = await openFile({
          multiple: false,
          extensions,
          description: describeFileTypes(
            extensions.map((extension) => extension.toUpperCase()),
          ),
        });

        if (!file) {
          return;
        }

        void importInp([file], source);
      } catch (error) {
        captureError(error as Error);
      }
    },
    [openFile, isReady, importInp, epanetFileTypes, userTracking],
  );

  return useCallback(
    ({ source }: { source: OpenInpStarted["source"] }) => {
      checkUnsavedChanges(() => openInpFromFs({ source }));
    },
    [openInpFromFs, checkUnsavedChanges],
  );
};
