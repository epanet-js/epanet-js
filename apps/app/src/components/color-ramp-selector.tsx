import {
  CARTO_COLOR_DIVERGING,
  CARTO_COLOR_SEQUENTIAL,
  CARTO_COLOR_QUALITATIVE,
  CBColors,
  COLORBREWER_ALL,
  COLORBREWER_DIVERGING,
  COLORBREWER_SEQUENTIAL,
} from "src/lib/colorbrewer";
import * as Select from "@radix-ui/react-select";
import { linearGradient } from "src/lib/color";
import { useTranslate } from "src/hooks/use-translate";
import { Button } from "src/components/elements";
import find from "lodash/find";
import clsx from "clsx";
import { useSymbologyState } from "src/hooks/use-symbology-state";
import {
  RampSize,
  RangeColorRule,
  changeRampName,
  reverseColors,
} from "src/map/symbology/range-color-rule";
import { useCallback } from "react";
import {
  LinkSymbology,
  NodeSymbology,
} from "src/map/symbology/symbology-types";
import { useMapThemeEditTracking } from "src/hooks/use-map-theme-edit-tracking";
import { ChevronDownIcon, RefreshIcon } from "src/icons";
import { getQualitativePaletteColors } from "src/map/layers/zones";

type ColorRampSettingsHook = {
  rampColors: string[];
  rampName: string;
  size: RampSize;
  isReversed: boolean;
  setRampName: (newName: string, isReversed: boolean) => void;
  reverseRampColors: () => void;
};

const useColorRule = (geometryType: "node" | "link"): ColorRampSettingsHook => {
  const {
    linkSymbology,
    nodeSymbology,
    updateNodeSymbology,
    updateLinkSymbology,
  } = useSymbologyState();
  const mapThemeTracking = useMapThemeEditTracking();

  const assetSymbology =
    geometryType === "node" ? nodeSymbology : linkSymbology;

  if (!assetSymbology.colorRule)
    throw new Error("Cannot use settings with none");

  const colorRule = assetSymbology.colorRule;
  const numIntervals = colorRule.breaks.length + 1;
  const rampColors = colorRule.colors;
  const size = numIntervals as RampSize;
  const isReversed = Boolean(colorRule.reversedRamp);

  const updateSettings = useCallback(
    (newColorRule: RangeColorRule) => {
      if (geometryType === "node") {
        updateNodeSymbology({
          ...assetSymbology,
          colorRule: newColorRule,
        } as NodeSymbology);
      } else {
        updateLinkSymbology({
          ...assetSymbology,
          colorRule: newColorRule,
        } as LinkSymbology);
      }
    },
    [geometryType, assetSymbology, updateLinkSymbology, updateNodeSymbology],
  );

  const setRampName = useCallback(
    (newRampName: string, isReversed: boolean) => {
      mapThemeTracking.captureChange({
        change: `${geometryType}ColorRamp`,
        value: newRampName,
        property: colorRule.property,
      });
      const newColorRule = changeRampName(colorRule, newRampName, isReversed);
      updateSettings(newColorRule);
    },
    [colorRule, geometryType, updateSettings, mapThemeTracking],
  );

  const reverseRampColors = useCallback(() => {
    mapThemeTracking.captureChange({
      change: `${geometryType}ColorRampReversed`,
      property: colorRule.property,
    });
    const newColorRule = reverseColors(colorRule);
    updateSettings(newColorRule);
  }, [colorRule, geometryType, updateSettings, mapThemeTracking]);

  return {
    rampName: colorRule.rampName,
    rampColors,
    size,
    isReversed,
    setRampName,
    reverseRampColors,
  };
};

const useZoneColorRule = () => {
  const { zoneSymbology, updateZoneSymbology } = useSymbologyState();
  const mapThemeTracking = useMapThemeEditTracking();
  const paletteColors = getQualitativePaletteColors(zoneSymbology.paletteName);

  const setRampName = useCallback(
    (name: string) => {
      mapThemeTracking.captureChange({ change: "zonePalette", value: name });
      updateZoneSymbology({ paletteName: name });
    },
    [updateZoneSymbology, mapThemeTracking],
  );

  return {
    rampName: zoneSymbology.paletteName,
    rampColors: paletteColors,
    setRampName,
  };
};

const QUALITATIVE_MAX_SIZE = 11 as keyof CBColors["colors"];

export const ColorRampSelector = ({
  geometryType,
  readonly = false,
  disabled = false,
}: {
  geometryType: "node" | "link" | "zone";
  readonly?: boolean;
  disabled?: boolean;
}) =>
  geometryType === "zone" ? (
    <ZoneColorRampSelector readonly={readonly} />
  ) : (
    <AssetColorRampSelector
      geometryType={geometryType}
      readonly={readonly}
      disabled={disabled}
    />
  );

const ZoneColorRampSelector = ({
  readonly = false,
}: {
  readonly?: boolean;
}) => {
  const translate = useTranslate();
  const { rampName, rampColors, setRampName } = useZoneColorRule();

  const rampPreview = (
    <span
      className="w-full h-5 border rounded-base"
      style={{
        background: linearGradient({
          colors: rampColors,
          interpolate: "step",
        }),
      }}
    />
  );

  if (readonly) {
    return (
      <div className="flex items-center w-full min-w-[90px] border border-strong rounded-base p-2 min-h-9">
        {rampPreview}
      </div>
    );
  }

  const triggerStyles = clsx(
    "flex items-center gap-x-2 justify-between w-full min-w-[90px]",
    "border border-strong rounded-base",
    "text-sm text-default",
    "focus:ring-inset focus:ring-1 focus:ring-accent focus:bg-purple-300/10",
    "p-2 min-h-9 w-full",
  );

  const contentStyles = `bg-popover w-(--radix-select-trigger-width) border border-strong text-sm rounded-base shadow-md z-50`;

  return (
    <Select.Root>
      <Select.Trigger
        tabIndex={1}
        aria-label={`${translate("zoneSymbology")} ${translate("palette")}`}
        className={triggerStyles}
        title={rampName}
      >
        {rampPreview}
        <span className="px-1">
          <ChevronDownIcon />
        </span>
      </Select.Trigger>
      <Select.Content position="popper" className={contentStyles}>
        <Select.Viewport className="p-1">
          <div className="py-2 flex flex-col gap-y-3 overflow-y-auto max-h-[320px]">
            <RampChoices
              label={translate("qualitativeRamp")}
              colors={CARTO_COLOR_QUALITATIVE}
              onSelect={setRampName}
              size={QUALITATIVE_MAX_SIZE}
              reverse={false}
            />
          </div>
        </Select.Viewport>
      </Select.Content>
    </Select.Root>
  );
};

const AssetColorRampSelector = ({
  geometryType,
  readonly = false,
  disabled = false,
}: {
  geometryType: "node" | "link";
  readonly?: boolean;
  disabled?: boolean;
}) => {
  const translate = useTranslate();
  const {
    rampName,
    rampColors,
    size,
    isReversed,
    setRampName,
    reverseRampColors,
  } = useColorRule(geometryType);

  const rampPreview = (
    <span
      className={clsx(
        "w-full h-5 border rounded-base",
        disabled && "opacity-50",
      )}
      style={{
        background: linearGradient({
          colors: rampColors,
          interpolate: "step",
        }),
      }}
    />
  );

  if (readonly) {
    return (
      <div className="flex items-center w-full min-w-[90px] border border-strong rounded-base p-2 min-h-9">
        {rampPreview}
      </div>
    );
  }

  const triggerStyles = clsx(
    "flex items-center gap-x-2 justify-between w-full min-w-[90px]",
    "border border-strong rounded-base",
    "text-size-base",
    disabled
      ? "text-subtle cursor-not-allowed bg-base-disabled"
      : "text-default focus:ring-inset focus:ring-1 focus:ring-accent focus:bg-purple-300/10",
    "p-2 min-h-9 w-full",
  );

  const contentStyles = `bg-base w-(--radix-select-trigger-width) border border-strong text-size-base rounded-base shadow-md z-50`;

  return (
    <Select.Root disabled={disabled}>
      <Select.Trigger
        tabIndex={1}
        aria-label={`${translate(geometryType)} ${translate("ramp")}`}
        className={triggerStyles}
        title={`${rampName}${isReversed ? " reversed" : ""}`}
      >
        {rampPreview}
        <span className="px-1">
          <ChevronDownIcon />
        </span>
      </Select.Trigger>
      <Select.Content position="popper" className={contentStyles}>
        <Select.Viewport className="p-1">
          <div className="flex flex-col gap-y-2">
            <div className="py-2 flex flex-col gap-y-3 overflow-y-auto max-h-[320px]">
              <RampChoices
                label={translate("continuousRamp")}
                colors={[...COLORBREWER_SEQUENTIAL, ...CARTO_COLOR_SEQUENTIAL]}
                onSelect={(newRamp) => setRampName(newRamp, isReversed)}
                size={size}
                reverse={isReversed}
              />
              <RampChoices
                label={translate("divergingRamp")}
                colors={[...COLORBREWER_DIVERGING, ...CARTO_COLOR_DIVERGING]}
                onSelect={(newRamp) => setRampName(newRamp, isReversed)}
                size={size}
                reverse={isReversed}
              />
            </div>
            <div className="w-full p-2">
              <Button
                variant="quiet"
                size="full-width"
                className="text-size-base"
                onClick={reverseRampColors}
              >
                <RefreshIcon />
                {translate("reverseColors")}
              </Button>
            </div>
          </div>
        </Select.Viewport>
      </Select.Content>
    </Select.Root>
  );
};

export function RampChoices({
  label,
  colors,
  onSelect,
  size,
  reverse,
}: {
  label: string;
  colors: CBColors[];
  onSelect?: (name: string) => void;
  size: keyof CBColors["colors"];
  reverse: boolean;
}) {
  return (
    <div className="flex flex-col gap-y-2 p-2">
      <span className="text-size-small font-semibold text-subtle select-none">
        {label.toUpperCase()}
      </span>
      <div className="flex flex-col gap-y-2">
        {colors.map((ramp) => {
          return (
            <RampChoice
              key={ramp.name}
              ramp={ramp}
              size={size}
              onSelect={onSelect}
              reverse={reverse}
            />
          );
        })}
      </div>
    </div>
  );
}

function RampChoice({
  ramp,
  size = 7,
  reverse = false,
  onSelect,
}: {
  ramp: CBColors;
  reverse?: boolean;
  onSelect?: (name: string) => void;
  size?: keyof CBColors["colors"];
}) {
  return (
    <label
      key={ramp.name}
      className="hover:cursor-pointer hover:ring-1 dark:ring-white ring-gray-200 focus:ring-purple-300"
      onClick={() => onSelect && onSelect(ramp.name)}
      tabIndex={1}
    >
      <RampPreview
        name={ramp.name}
        classes={size}
        interpolate={"step"}
        reverse={reverse}
      />
    </label>
  );
}

const DEFAULT_CLASSES = 7;

function RampPreview({
  name,
  interpolate,
  classes,
  reverse = false,
}: {
  name: string;
  reverse?: boolean;
  interpolate: "linear" | "step";
  classes: number;
}) {
  const ramp = find(COLORBREWER_ALL, { name })!;
  const colors =
    ramp.colors[classes as keyof CBColors["colors"]]! ||
    ramp.colors[DEFAULT_CLASSES];

  return (
    <div
      title={name}
      className={clsx("w-full h-5 rounded-base", { "rotate-180": reverse })}
      style={{
        background: linearGradient({
          colors,
          interpolate,
        }),
      }}
    />
  );
}
