import { useMemo } from "react";
import { Selector } from "@epanet-js/ui-kit";
import {
  AssetId,
  buildDefaultFlowModulatingValve,
  buildValveTimedSetting,
  ValveControl,
} from "@epanet-js/hydraulic-model";
import { useTranslate } from "src/hooks/use-translate";
import { useShowControls } from "src/commands/show-controls";
import { ExternalLinkIcon } from "src/icons";
import { InlineField } from "src/components/form/fields";
import { TextField } from "src/components/form/text-field";
import {
  FlowModulatingValveControlsEditor,
  type FlowModulatingValveTargets,
} from "./flow-modulating-valve-controls-editor";
import {
  defaultLevelOpeningFor,
  ValveLevelBasedControls,
  type ValveLevelBasedTargets,
} from "./valve-level-based-controls";
import {
  ValveTimeBasedControls,
  type ValveTimeBasedConfig,
} from "./valve-time-based-controls";

type ControlType = "none" | "flowModulated" | "levelBased" | "timeBased";

const selectorStyleOptions = {
  border: true,
  textSize: "text-size-base",
  paddingY: 2,
} as const;

export const ValveControlsEditor = ({
  valveId,
  setting,
  control,
  flowModulating,
  levelBased,
  timeBased,
  onControlChange,
  hasRawControls = false,
  readOnly = false,
}: {
  valveId: AssetId;
  setting: number;
  control: ValveControl | null;
  flowModulating?: FlowModulatingValveTargets;
  levelBased?: ValveLevelBasedTargets;
  timeBased?: ValveTimeBasedConfig;
  onControlChange: (control: ValveControl | null) => void;
  hasRawControls?: boolean;
  readOnly?: boolean;
}) => {
  const translate = useTranslate();
  const showControls = useShowControls();

  const flowModulatingControl =
    flowModulating && control?.type === "flow-modulating-valve"
      ? control
      : null;
  const levelOpeningControl =
    levelBased && control?.type === "level-opening" ? control : null;
  const timedControl =
    timeBased && control?.type === "valve-timed-setting" ? control : null;

  const controlType: ControlType = flowModulatingControl
    ? "flowModulated"
    : levelOpeningControl
      ? "levelBased"
      : timedControl
        ? "timeBased"
        : "none";

  const flowModulatingOutletId = flowModulating?.outletNodeId ?? null;
  const offersFlowModulated = flowModulating !== undefined;
  const offersLevelBased = levelBased !== undefined;
  const offersTimeBased = timeBased !== undefined;
  const hasTanks = (levelBased?.tanks.length ?? 0) > 0;

  const typeOptions = useMemo(
    () => [
      { value: "none" as const, label: translate("none") },
      ...(offersFlowModulated
        ? [
            {
              value: "flowModulated" as const,
              label: translate("controls.flowModulating.type"),
              disabled: flowModulatingOutletId === null,
            },
          ]
        : []),
      ...(offersLevelBased
        ? [
            {
              value: "levelBased" as const,
              label: translate("controls.levelBased"),
              disabled: !hasTanks,
            },
          ]
        : []),
      ...(offersTimeBased
        ? [
            {
              value: "timeBased" as const,
              label: translate("controls.timeBased"),
            },
          ]
        : []),
    ],
    [
      translate,
      offersFlowModulated,
      flowModulatingOutletId,
      offersLevelBased,
      hasTanks,
      offersTimeBased,
    ],
  );

  const handleTypeChange = (newValue: ControlType) => {
    if (newValue === controlType) return;
    onControlChange(defaultControlFor(newValue));
  };

  const defaultControlFor = (type: ControlType): ValveControl | null => {
    switch (type) {
      case "flowModulated":
        return flowModulatingOutletId === null
          ? null
          : buildDefaultFlowModulatingValve(
              valveId,
              flowModulatingOutletId,
              setting,
            );
      case "levelBased":
        return levelBased ? defaultLevelOpeningFor(valveId, levelBased) : null;
      case "timeBased":
        return buildValveTimedSetting(valveId, []);
      case "none":
        return null;
    }
  };

  const selectedOption = typeOptions.find((o) => o.value === controlType);

  return (
    <>
      <InlineField name={translate("type")} labelSize="md">
        {readOnly ? (
          <TextField padding="md">{selectedOption?.label ?? ""}</TextField>
        ) : (
          <div className="w-full">
            <Selector
              ariaLabel={translate("type")}
              options={typeOptions}
              selected={controlType}
              onChange={handleTypeChange}
              styleOptions={selectorStyleOptions}
            />
          </div>
        )}
      </InlineField>
      {flowModulating && flowModulatingControl && (
        <FlowModulatingValveControlsEditor
          control={flowModulatingControl}
          targets={flowModulating}
          onControlChange={onControlChange}
          readOnly={readOnly}
        />
      )}
      {levelBased && levelOpeningControl && (
        <ValveLevelBasedControls
          control={levelOpeningControl}
          targets={levelBased}
          onControlChange={onControlChange}
          readOnly={readOnly}
        />
      )}
      {timeBased && timedControl && (
        <ValveTimeBasedControls
          valveId={valveId}
          control={timedControl}
          timeBased={timeBased}
          onControlChange={onControlChange}
          readOnly={readOnly}
        />
      )}
      {hasRawControls && (
        <button
          type="button"
          onClick={() => showControls({ source: "assetPanel" })}
          className="flex items-center gap-x-1.5 py-1 text-size-base font-semibold text-orange-800 cursor-pointer"
        >
          <ExternalLinkIcon size="md" />
          <span>{translate("controls.rawControlsDetected")}</span>
        </button>
      )}
    </>
  );
};
