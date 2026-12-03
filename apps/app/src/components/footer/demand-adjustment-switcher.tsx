import * as DD from "@radix-ui/react-dropdown-menu";
import { useAtomValue } from "jotai";
import { Tooltip } from "@epanet-js/ui-kit";
import { BASE_DEMAND_ADJUSTMENT_ID } from "@epanet-js/hydraulic-model";
import { ChevronDownIcon, SettingsIcon } from "src/icons";
import { useTranslate } from "src/hooks/use-translate";
import { useUserTracking } from "src/infra/user-tracking";
import { isPlayingAtom } from "src/state/simulation-playback";
import { demandAdjustmentsDerivedAtom } from "src/state/derived-branch-state";
import {
  useShowDemandAdjustments,
  useSwitchDemandAdjustment,
} from "src/commands/demand-adjustments";
import { Button, DDContent, DDSeparator, StyledItem } from "../elements";

export const DemandAdjustmentSwitcher = () => {
  const translate = useTranslate();
  const demandAdjustments = useAtomValue(demandAdjustmentsDerivedAtom);
  const isPlaying = useAtomValue(isPlayingAtom);
  const switchDemandAdjustment = useSwitchDemandAdjustment();
  const showDemandAdjustments = useShowDemandAdjustments();
  const userTracking = useUserTracking();

  const options = [
    {
      id: BASE_DEMAND_ADJUSTMENT_ID,
      label: translate("demandAdjustments.base"),
    },
    ...demandAdjustments.adjustments,
  ];
  const activeLabel =
    options.find((option) => option.id === demandAdjustments.activeId)?.label ??
    translate("demandAdjustments.base");

  return (
    <div className="min-w-36 max-w-64 h-10 flex items-stretch py-1">
      <DD.Root
        onOpenChange={(open) => {
          if (open)
            userTracking.capture({ name: "demandAdjustmentSwitcher.opened" });
        }}
      >
        <Tooltip
          content={translate("demandAdjustments.switcherTooltip")}
          side="top"
        >
          <DD.Trigger asChild disabled={isPlaying}>
            <Button
              variant="quiet"
              className="w-full justify-between"
              disabled={isPlaying}
            >
              <span className="truncate text-size-base" title={activeLabel}>
                {translate("demandAdjustments.switcherLabel")}: {activeLabel}
              </span>
              <ChevronDownIcon size="sm" />
            </Button>
          </DD.Trigger>
        </Tooltip>
        <DD.Portal>
          <DDContent align="start" side="top" className="min-w-56 max-w-80">
            {options.map((option) => (
              <StyledItem
                key={option.id}
                onSelect={() => switchDemandAdjustment(option.id)}
                className={
                  option.id === demandAdjustments.activeId
                    ? "bg-accent-tint!"
                    : undefined
                }
              >
                <span className="truncate" title={option.label}>
                  {option.label}
                </span>
              </StyledItem>
            ))}
            <DDSeparator />
            <StyledItem
              onSelect={() => showDemandAdjustments({ source: "footer" })}
            >
              <SettingsIcon size="sm" />
              <span>{translate("demandAdjustments.manage")}</span>
            </StyledItem>
          </DDContent>
        </DD.Portal>
      </DD.Root>
    </div>
  );
};
