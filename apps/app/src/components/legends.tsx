import { linearGradient } from "src/lib/color";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { localizeDecimal } from "@epanet-js/i18n";
import { useUserTracking } from "src/infra/user-tracking";
import { RangeColorRule } from "src/map/symbology/range-color-rule";
import {
  type SupportedProperty,
  untranslatedPropertyLabels,
} from "src/map/symbology/symbology-types";
import { useAtomValue } from "jotai";
import {
  linkColorRuleAvailableAtom,
  linkSymbologyAtom,
  nodeColorRuleAvailableAtom,
  nodeSymbologyAtom,
} from "src/state/map-symbology";
import { useState } from "react";
import { useBreakpoint } from "src/hooks/use-breakpoint";
import clsx from "clsx";
import { ChevronDownIcon, ChevronRightIcon } from "src/icons";

export const Legends = () => {
  const nodeSymbology = useAtomValue(nodeSymbologyAtom);
  const linkSymbology = useAtomValue(linkSymbologyAtom);
  const isNodeRuleAvailable = useAtomValue(nodeColorRuleAvailableAtom);
  const isLinkRuleAvailable = useAtomValue(linkColorRuleAvailableAtom);

  const isSmOrLarger = useBreakpoint("sm");
  if (!isSmOrLarger) return null;

  return (
    <div className="absolute top-2 left-2 flex flex-col gap-1 w-max min-w-32 max-w-48">
      {!!nodeSymbology.colorRule && (
        <Legend
          symbology={nodeSymbology.colorRule}
          isUnavailable={!isNodeRuleAvailable}
        />
      )}
      {!!linkSymbology.colorRule && (
        <Legend
          symbology={linkSymbology.colorRule}
          isUnavailable={!isLinkRuleAvailable}
        />
      )}
    </div>
  );
};

const Legend = ({
  symbology,
  isUnavailable = false,
}: {
  symbology: RangeColorRule;
  isUnavailable?: boolean;
}) => {
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const userTracking = useUserTracking();
  const { property, unit } = symbology;

  const name =
    untranslatedPropertyLabels[property as SupportedProperty] ??
    translate(property);
  const title = unit ? `${name} (${translateUnit(unit)})` : name;

  const isSmOrLarger = useBreakpoint("sm");

  const [isExpanded, setExpanded] = useState(isSmOrLarger);

  return (
    <LegendContainer>
      <div
        className={clsx(
          "block w-full p-2 flex flex-col justify-between items-start gap-2",
          "cursor-pointer hover:bg-base-hover",
        )}
        onClick={() => {
          setExpanded(!isExpanded);
          userTracking.capture({
            name: "legend.clicked",
            property,
          });
        }}
      >
        <div className="flex w-full items-center justify-between">
          <div className="text-size-base font-semibold text-wrap select-none">
            {title}
          </div>
          <span className="shrink-0">
            {isExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
          </span>
        </div>
        {isExpanded &&
          (isUnavailable ? (
            <div className="text-size-base text-subtle select-none">
              {translate("notAvailable")}
            </div>
          ) : (
            <LegendRamp colorRule={symbology} />
          ))}
      </div>
    </LegendContainer>
  );
};

const LegendContainer = ({
  onClick,
  children,
}: {
  onClick?: () => void;
  children: React.ReactNode;
}) => {
  return (
    <div
      className={clsx(
        "space-y-1 text-size-small bg-base",
        "rounded-base border shadow-md",
      )}
      onClick={onClick}
    >
      {children}
    </div>
  );
};

export const LegendRamp = ({ colorRule }: { colorRule: RangeColorRule }) => {
  const { colors, breaks, interpolate } = colorRule;
  return (
    <div
      className="relative w-4 h-32 rounded-base dark:border dark:border-white "
      style={{
        background: linearGradient({
          colors: colors,
          interpolate: interpolate,
          vertical: true,
        }),
      }}
    >
      {Array.from({ length: breaks.length }).map((_, i) => {
        const topPct = ((i + 1) / (breaks.length + 1)) * 100;
        return (
          <div
            key={breaks[i] + "_" + i}
            className="absolute left-full ml-2 text-size-base whitespace-nowrap select-none"
            style={{
              top: `${topPct}%`,
              transform: "translateY(-50%)",
            }}
          >
            {localizeDecimal(breaks[i])}
          </div>
        );
      })}
    </div>
  );
};
