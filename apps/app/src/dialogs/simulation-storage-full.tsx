import { useState } from "react";
import { localizeDecimal } from "@epanet-js/i18n";
import { Callout } from "@epanet-js/ui-kit";
import { BaseDialog, SimpleDialogActions } from "../components/dialog";
import { Checkbox } from "../components/form/Checkbox";
import { useTranslate } from "src/hooks/use-translate";
import { ErrorIcon } from "src/icons";
import { useFreeSimulationSpace } from "src/commands/free-simulation-space";
import type { SimulationStorageFullDialogState } from "src/state/dialog";

export const SimulationStorageFullDialog = ({
  modal: { savedRunsBytes, otherTabsBytes, closingOtherTabsBytes },
  onClose,
}: {
  modal: SimulationStorageFullDialogState;
  onClose: () => void;
}) => {
  const translate = useTranslate();
  const freeSimulationSpace = useFreeSimulationSpace();
  const canFreeSavedRuns = savedRunsBytes > 0;
  const canFreeOtherTabs = otherTabsBytes > 0;
  const canCloseOtherTabs = closingOtherTabsBytes > 0;
  const [savedRuns, setSavedRuns] = useState(canFreeSavedRuns);
  const [otherTabs, setOtherTabs] = useState(false);
  const [isFreeing, setIsFreeing] = useState(false);

  const freeSpace = async () => {
    setIsFreeing(true);
    try {
      await freeSimulationSpace({ savedRuns, otherTabs });
    } finally {
      setIsFreeing(false);
    }
    onClose();
  };

  if (!canFreeSavedRuns && !canFreeOtherTabs && !canCloseOtherTabs) {
    return (
      <BaseDialog
        title={translate("simulationStorageFull")}
        size="sm"
        isOpen={true}
        onClose={onClose}
        footer={
          <SimpleDialogActions
            action={translate("understood")}
            onAction={onClose}
          />
        }
      >
        <div className="p-4 text-size-base text-default flex flex-col gap-4">
          <Callout
            variant="error"
            Icon={ErrorIcon}
            description={translate("simulationStorageFullCallout")}
          />
          <p>{translate("simulationStorageFullNothingToFree")}</p>
        </div>
      </BaseDialog>
    );
  }

  return (
    <BaseDialog
      title={translate("simulationStorageFull")}
      size="sm"
      isOpen={true}
      onClose={onClose}
      footer={
        <SimpleDialogActions
          action={translate("simulationStorageFullAction")}
          onAction={() => void freeSpace()}
          isSubmitting={isFreeing}
          isDisabled={!savedRuns && !otherTabs}
          secondary={{ action: translate("cancel"), onClick: onClose }}
        />
      }
    >
      <div className="p-4 text-size-base text-default flex flex-col gap-4">
        <Callout
          variant="error"
          Icon={ErrorIcon}
          description={translate("simulationStorageFullCallout")}
        />
        <p>{translate("simulationStorageFullExplain")}</p>
        <div className="flex flex-col gap-2 pl-6">
          {canFreeSavedRuns && (
            <label className="flex items-start gap-2 cursor-pointer">
              <span className="mt-1 flex">
                <Checkbox
                  checked={savedRuns}
                  onChange={() => setSavedRuns(!savedRuns)}
                />
              </span>
              <span>
                {translate(
                  "simulationStorageFullSavedRuns",
                  formatSize(savedRunsBytes),
                )}
                <span className="block text-subtle">
                  {translate("simulationStorageFullSavedRunsHint")}
                </span>
              </span>
            </label>
          )}
          {canFreeOtherTabs && (
            <label className="flex items-start gap-2 cursor-pointer">
              <span className="mt-1 flex">
                <Checkbox
                  checked={otherTabs}
                  onChange={() => setOtherTabs(!otherTabs)}
                />
              </span>
              <span>
                {translate(
                  "simulationStorageFullOtherTabs",
                  formatSize(otherTabsBytes),
                )}
                <span className="block text-subtle">
                  {translate("simulationStorageFullOtherTabsHint")}
                </span>
              </span>
            </label>
          )}

          {canCloseOtherTabs && (
            <p className="text-subtle">
              {translate(
                "simulationStorageFullCloseTabs",
                formatSize(closingOtherTabsBytes),
              )}
            </p>
          )}
        </div>
      </div>
    </BaseDialog>
  );
};

const formatSize = (bytes: number): string => {
  const megabytes = bytes / 1024 ** 2;
  if (megabytes >= 1024) {
    return `${localizeDecimal(megabytes / 1024, { decimals: 1 })} GB`;
  }
  if (megabytes >= 1)
    return `${localizeDecimal(megabytes, { decimals: 1 })} MB`;
  return `${localizeDecimal(bytes / 1024, { decimals: 0 })} KB`;
};
