import { useMemo } from "react";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { getPropertyUnit } from "@epanet-js/project-settings";
import clsx from "clsx";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { isPlayingAtom } from "src/state/simulation-playback";
import * as Popover from "@radix-ui/react-popover";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { projectSettingsAtom } from "src/state/project-settings";
import { showGridAtom } from "src/state/map-projection";
import { simulationDerivedAtom } from "src/state/derived-branch-state";
import { Selector, SelectorLikeButton } from "@epanet-js/ui-kit";
import { useMapThemeEditTracking } from "src/hooks/use-map-theme-edit-tracking";
import {
  SupportedProperty,
  leakageProperties,
  supportedLinkProperties,
  supportedNodeProperties,
  type ZoneLabelRule,
  type ZoneColorRule,
} from "src/map/symbology/symbology-types";
import {
  linkColorRuleAvailableAtom,
  nodeColorRuleAvailableAtom,
} from "src/state/map-symbology";
import { useSymbologyState } from "src/hooks/use-symbology-state";
import { useChangeColorBy } from "src/hooks/use-change-color-by";
import { Checkbox } from "src/components/form/Checkbox";
import { ColorRampSelector } from "src/components/color-ramp-selector";
import { RangeColorRuleEditor } from "./range-color-rule-editor";
import { NodeSizeField } from "./node-size-field";
import { useOutsidePanelPlacement } from "./popover-placement";
import {
  StyledPopoverArrow,
  StyledPopoverContent,
} from "src/components/elements";
import { RangeMode } from "src/map/symbology/range-color-rule";
import { LayersEditor } from "./layers-editor";
import {
  CollapsibleSection,
  InlineField,
  SectionList,
} from "src/components/form/fields";
import {
  mapStylingPanelSectionsExpandedAtom,
  type MapStylingPanelSectionExpanded,
} from "src/state/layout";
import { ColorPopover } from "src/components/color-popover";
import { useBreakpoint } from "src/hooks/use-breakpoint";
import { LegendRamp } from "src/components/legends";
import { selectionAtom } from "src/state/selection";
import { USelection } from "src/selection";
import { ElevationsEditor } from "./elevations-editor";
import { ProjectionSection } from "./projection-section";
import { TextField } from "src/components/form/text-field";
import { zoneFeaturesAtom } from "src/state/zone-features";
import { MapThemeBar } from "./map-theme-bar";
import { isColorPropertyAvailable } from "src/map/symbology/property-availability";

const colorPropertyLabelFor = (
  property: SupportedProperty,
  translate: (key: string) => string,
) => {
  if (property === "flow") {
    return translate("flowAbs");
  } else {
    return translate(property);
  }
};

const MapStylingSectionWrapper = ({
  title,
  section,
  children,
}: {
  title: string;
  section: keyof MapStylingPanelSectionExpanded;
  children: React.ReactNode;
}) => {
  const [sections, setSections] = useAtom(mapStylingPanelSectionsExpandedAtom);
  return (
    <CollapsibleSection
      title={title}
      open={sections[section] ?? true}
      onOpenChange={(open) =>
        setSections((prev) => ({ ...prev, [section]: open }))
      }
      separator={false}
      variant="primary"
    >
      {children}
    </CollapsibleSection>
  );
};

const PanelHeading = ({
  title,
  separated = false,
}: {
  title: string;
  separated?: boolean;
}) => (
  <h2
    className={clsx(
      "-mx-3 flex h-8 items-center px-3 text-size-small font-semibold text-default",
      separated ? "mt-2 pt-2 border-t border-base" : "-mt-1",
    )}
  >
    {title}
  </h2>
);

export const MapStylingEditor = () => {
  const translate = useTranslate();
  const isGridOn = useAtomValue(showGridAtom);
  const isLeakageOn = useFeatureFlag("FLAG_LEAKAGE");
  const linkProperties = useMemo(
    () =>
      isLeakageOn
        ? supportedLinkProperties
        : supportedLinkProperties.filter(
            (property) => !leakageProperties.includes(property),
          ),
    [isLeakageOn],
  );
  const nodeProperties = useMemo(
    () =>
      isLeakageOn
        ? supportedNodeProperties
        : supportedNodeProperties.filter(
            (property) => !leakageProperties.includes(property),
          ),
    [isLeakageOn],
  );
  const isPlaying = useAtomValue(isPlayingAtom);
  const zoneFeatures = useAtomValue(zoneFeaturesAtom);
  const showZoneSymbology = zoneFeatures.length > 0;

  return (
    <div className="flex-auto overflow-y-auto placemark-scrollbar ">
      <SectionList gap={1} padding={3}>
        <PanelHeading title={translate("mapThemes.symbology")} />
        <MapThemeBar />
        <SymbologyEditor geometryType="node" properties={nodeProperties} />
        <SymbologyEditor geometryType="link" properties={linkProperties} />
        {showZoneSymbology && <ZoneSymbologySection />}
        <CustomerPointsSection readonly={isPlaying} />
        <PanelHeading title={translate("mapThemes.mapData")} separated />
        {!isGridOn && <ElevationsEditor />}
        {!isGridOn && (
          <MapStylingSectionWrapper
            title={translate("layers")}
            section="layers"
          >
            <LayersEditor />
          </MapStylingSectionWrapper>
        )}
        <ProjectionSection />
      </SectionList>
    </div>
  );
};

type LabelSelectOption = SupportedProperty | null | "label";

const SymbologyEditor = ({
  geometryType,
  properties,
}: {
  geometryType: "node" | "link";
  properties: readonly SupportedProperty[];
}) => {
  const translate = useTranslate();
  const readonly = useAtomValue(isPlayingAtom);
  const translateUnit = useTranslateUnit();
  const simulation = useAtomValue(simulationDerivedAtom);
  const {
    linkSymbology,
    nodeSymbology,
    updateNodeSymbology,
    updateLinkSymbology,
    updateNodeDefaultColor,
    updateLinkDefaultColor,
  } = useSymbologyState();
  const symbology = geometryType === "node" ? nodeSymbology : linkSymbology;
  const isColorRuleAvailable = useAtomValue(
    geometryType === "node"
      ? nodeColorRuleAvailableAtom
      : linkColorRuleAvailableAtom,
  );
  const isSelectedUnavailable = !isColorRuleAvailable;
  const { units } = useAtomValue(projectSettingsAtom);

  const { changeColorBy } = useChangeColorBy(geometryType);

  const colorByOptions = useMemo(() => {
    const unitPropertyFor = (type: SupportedProperty): string => {
      if (type === "minPressure" || type === "maxPressure") return "pressure";
      return type;
    };
    return properties
      .map((type) => {
        const unit = getPropertyUnit(unitPropertyFor(type), units);
        const label = `${colorPropertyLabelFor(type, translate)} ${unit ? `(${translateUnit(unit)})` : ""}`;
        return {
          value: type,
          label,
          isAvailable: isColorPropertyAvailable(type, simulation),
        };
      })
      .sort((a, b) => Number(!a.isAvailable) - Number(!b.isAvailable))
      .map(({ isAvailable: _isAvailable, ...option }) => option);
  }, [properties, units, translate, translateUnit, simulation]);

  const labelByOptions = useMemo(() => {
    const labelOption = {
      value: "label" as LabelSelectOption,
      label: translate("label"),
    };
    return [labelOption, ...colorByOptions];
  }, [colorByOptions, translate]);

  const mapThemeTracking = useMapThemeEditTracking();

  const handleLabelRuleChange = (label: string | null) => {
    mapThemeTracking.captureChange({
      change: `${geometryType}Label`,
      value: label ?? "none",
    });
    if (geometryType === "node") {
      updateNodeSymbology({ ...symbology, labelRule: label });
    } else {
      updateLinkSymbology({ ...symbology, labelRule: label });
    }
  };

  const title =
    geometryType === "node"
      ? translate("nodeSymbology")
      : translate("linkSymbology");

  const section: keyof MapStylingPanelSectionExpanded =
    geometryType === "node" ? "nodeSymbology" : "linkSymbology";

  const isSmOrLarger = useBreakpoint("sm");

  const defaultColor = symbology.defaults.color;
  const updateDefaultColor =
    geometryType === "node" ? updateNodeDefaultColor : updateLinkDefaultColor;
  const handleDefaultColorChange = (color: string) => {
    mapThemeTracking.captureChange({ change: `${geometryType}DefaultColor` });
    updateDefaultColor(color);
  };

  return (
    <MapStylingSectionWrapper title={title} section={section}>
      <InlineField
        name={translate("colorBy")}
        labelSize="sm"
        layout="fixed-label"
      >
        {readonly ? (
          <TextField>
            {symbology.colorRule
              ? (colorByOptions.find(
                  (option) => option.value === symbology.colorRule!.property,
                )?.label ?? translate("none"))
              : translate("none")}
          </TextField>
        ) : (
          <Selector
            ariaLabel={`${translate(geometryType)} ${translate("colorBy")}`}
            options={
              colorByOptions as {
                value: SupportedProperty;
                label: string;
              }[]
            }
            selected={symbology.colorRule?.property ?? null}
            nullable
            placeholder={translate("none")}
            clearLabel={translate("none")}
            onChange={(v) => {
              void changeColorBy(v as SupportedProperty | null);
            }}
            disabled={readonly}
          />
        )}
      </InlineField>
      {symbology.colorRule !== null ? (
        <>
          {isSmOrLarger && (
            <>
              <InlineField
                name={translate("range")}
                labelSize="sm"
                layout="fixed-label"
              >
                <RangeColorRuleEditorTrigger
                  mode={symbology.colorRule.mode}
                  numIntervals={symbology.colorRule.breaks.length + 1}
                  geometryType={geometryType}
                  readonly={readonly}
                  disabled={isSelectedUnavailable}
                />
              </InlineField>
              <InlineField
                name={translate("ramp")}
                labelSize="sm"
                layout="fixed-label"
              >
                <ColorRampSelector
                  geometryType={geometryType}
                  readonly={readonly}
                  disabled={isSelectedUnavailable}
                />
              </InlineField>
            </>
          )}
          {!isSmOrLarger && (
            <InlineField
              name="Legend"
              align="start"
              labelSize="sm"
              layout="fixed-label"
            >
              <div className="w-full px-2">
                <LegendRamp colorRule={symbology.colorRule} />
              </div>
            </InlineField>
          )}
        </>
      ) : (
        <InlineField
          name={translate("defaultColor")}
          labelSize="sm"
          layout="fixed-label"
        >
          <div className="h-7 w-12 rounded-base overflow-hidden">
            <ColorPopover
              color={defaultColor}
              onChange={handleDefaultColorChange}
              ariaLabel={`Default ${geometryType} color`}
              readonly={readonly}
            />
          </div>
        </InlineField>
      )}
      {geometryType === "node" && <NodeSizeField readonly={readonly} />}
      <InlineField
        name={translate("labelBy")}
        labelSize="sm"
        layout="fixed-label"
      >
        {readonly ? (
          <TextField>
            {symbology.labelRule
              ? (labelByOptions.find(
                  (option) => option.value === symbology.labelRule,
                )?.label ?? translate("none"))
              : translate("none")}
          </TextField>
        ) : (
          <Selector
            ariaLabel={`${translate(geometryType)} ${translate("labelBy")}`}
            options={
              labelByOptions as {
                value: string;
                label: string;
              }[]
            }
            selected={symbology.labelRule ?? null}
            nullable
            placeholder={translate("none")}
            clearLabel={translate("none")}
            onChange={handleLabelRuleChange}
          />
        )}
      </InlineField>
    </MapStylingSectionWrapper>
  );
};

const CustomerPointsSection = ({ readonly }: { readonly?: boolean }) => {
  const translate = useTranslate();
  const mapThemeTracking = useMapThemeEditTracking();
  const { customerPointsSymbology, updateCustomerPointsSymbology } =
    useSymbologyState();
  const selection = useAtomValue(selectionAtom);
  const setSelection = useSetAtom(selectionAtom);

  const handleVisibilityChange = () => {
    const newVisibility = !customerPointsSymbology.visible;

    mapThemeTracking.captureChange({
      change: "customerPointsVisibility",
      value: newVisibility,
    });

    updateCustomerPointsSymbology({ visible: newVisibility });

    if (!newVisibility) {
      const assetIds = USelection.getAssetIds(selection);
      const customerPointIds = USelection.getCustomerPointIds(selection);
      if (customerPointIds.length > 0) {
        setSelection(USelection.fromIds(assetIds, []));
      }
    }
  };

  return (
    <MapStylingSectionWrapper
      title={translate("customerPoints")}
      section="customerPoints"
    >
      <InlineField
        name={translate("visible")}
        labelSize="sm"
        layout="fixed-label"
      >
        <div className="p-2 flex items-center h-[38px]">
          <Checkbox
            checked={customerPointsSymbology.visible}
            aria-label={`${translate("customerPoints")} ${translate("visible")}`}
            onChange={handleVisibilityChange}
            disabled={readonly}
          />
        </div>
      </InlineField>
    </MapStylingSectionWrapper>
  );
};

const zoneRuleOptions = [{ label: "Label", value: "label" }];

const ZoneSymbologySection = () => {
  const translate = useTranslate();
  const mapThemeTracking = useMapThemeEditTracking();
  const { zoneSymbology, updateZoneSymbology } = useSymbologyState();

  const handleLabelRuleChange = (value: string | null) => {
    const mapped = value === "none" ? null : value;
    mapThemeTracking.captureChange({
      change: "zoneLabel",
      value: mapped ?? "none",
    });
    updateZoneSymbology({ labelRule: mapped as ZoneLabelRule });
  };
  const handleColorRuleChange = (value: string | null) => {
    const mapped = value === "none" ? null : value;
    mapThemeTracking.captureChange({
      change: "zoneColorBy",
      value: mapped ?? "none",
    });
    updateZoneSymbology({ colorRule: mapped as ZoneColorRule });
  };

  const handleVisibilityChange = () => {
    const newVisible = !zoneSymbology.visible;
    mapThemeTracking.captureChange({
      change: "zoneVisibility",
      value: newVisible,
    });
    updateZoneSymbology({ visible: newVisible });
  };

  const handleDefaultColorChange = (color: string) => {
    mapThemeTracking.captureChange({ change: "zoneDefaultColor" });
    updateZoneSymbology({
      defaults: { ...zoneSymbology.defaults, color },
    });
  };

  return (
    <MapStylingSectionWrapper
      title={translate("zoneSymbology")}
      section="zoneSymbology"
    >
      <InlineField
        name={translate("visible")}
        labelSize="sm"
        layout="fixed-label"
      >
        <div className="p-2 flex items-center h-[38px]">
          <Checkbox
            checked={zoneSymbology.visible}
            aria-label={`${translate("zoneSymbology")} ${translate("visible")}`}
            onChange={handleVisibilityChange}
          />
        </div>
      </InlineField>
      <InlineField
        name={translate("colorBy")}
        labelSize="sm"
        layout="fixed-label"
      >
        <Selector
          ariaLabel={`${translate("zoneSymbology")} ${translate("colorBy")}`}
          options={zoneRuleOptions}
          selected={zoneSymbology.colorRule ?? null}
          nullable
          placeholder={translate("none")}
          clearLabel={translate("none")}
          onChange={handleColorRuleChange}
        />
      </InlineField>
      {zoneSymbology.colorRule === "label" ? (
        <InlineField
          name={translate("palette")}
          labelSize="sm"
          layout="fixed-label"
        >
          <ColorRampSelector geometryType="zone" />
        </InlineField>
      ) : (
        <InlineField
          name={translate("defaultColor")}
          labelSize="sm"
          layout="fixed-label"
        >
          <div className="h-7 w-12 rounded-base overflow-hidden">
            <ColorPopover
              color={zoneSymbology.defaults.color}
              onChange={handleDefaultColorChange}
              ariaLabel="Default zone color"
            />
          </div>
        </InlineField>
      )}
      <InlineField
        name={translate("labelBy")}
        labelSize="sm"
        layout="fixed-label"
      >
        <Selector
          ariaLabel={`${translate("zoneSymbology")} ${translate("labelBy")}`}
          options={zoneRuleOptions}
          selected={zoneSymbology.labelRule ?? null}
          nullable
          placeholder={translate("none")}
          clearLabel={translate("none")}
          onChange={handleLabelRuleChange}
        />
      </InlineField>
    </MapStylingSectionWrapper>
  );
};

const RangeColorRuleEditorTrigger = ({
  geometryType,
  mode,
  numIntervals,
  readonly,
  disabled = false,
}: {
  geometryType: "node" | "link";
  mode: RangeMode;
  numIntervals: number;
  readonly?: boolean;
  disabled?: boolean;
}) => {
  const translate = useTranslate();
  const placement = useOutsidePanelPlacement();

  return readonly ? (
    <TextField>
      {translate(mode)}, {numIntervals}
    </TextField>
  ) : (
    <Popover.Root>
      <Popover.Trigger asChild>
        <SelectorLikeButton disabled={disabled}>
          {translate(mode)}, {numIntervals}
        </SelectorLikeButton>
      </Popover.Trigger>
      <Popover.Portal>
        <StyledPopoverContent
          size="sm"
          onOpenAutoFocus={(e) => e.preventDefault()}
          side={placement.side}
          align="start"
          sideOffset={placement.sideOffset}
        >
          <StyledPopoverArrow />
          <RangeColorRuleEditor geometryType={geometryType} />
        </StyledPopoverContent>
      </Popover.Portal>
    </Popover.Root>
  );
};
