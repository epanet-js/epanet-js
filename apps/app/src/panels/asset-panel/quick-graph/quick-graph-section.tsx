import { useCallback, useMemo, useRef } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { PinIcon, PinOffIcon } from "src/icons";
import { Button } from "src/components/elements";
import { Selector } from "@epanet-js/ui-kit";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { projectSettingsAtom } from "src/state/project-settings";
import {
  stagingModelDerivedAtom,
  simulationDerivedAtom,
} from "src/state/derived-branch-state";
import { simulationStepAtom } from "src/state/simulation";
import { worktreeAtom } from "src/state/scenarios";
import { sensorsAtom } from "src/state/sensor-data";
import { useSensorReadings } from "src/hooks/use-sensor-readings";
import {
  assetPanelFooterAtom,
  quickGraphPropertyAtom,
  defaultQuickGraphProperty,
  DEFAULT_FOOTER_HEIGHT,
} from "src/state/quick-graph";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import {
  type QuickGraphAssetType,
  type QuickGraphPropertyByAssetType,
  QUICK_GRAPH_PROPERTIES,
  toStatusStep,
  readingsUpTo,
  sensorReadingsStyle,
  stepTimes,
  timeStepAt,
} from "src/lib/asset-graph";
import type { QuantityProperty } from "@epanet-js/project-settings";
import { getDecimals } from "@epanet-js/project-settings";
import type { TimeSeries } from "src/simulation/epanet/eps-results-reader";
import { type AssetId, type Valve } from "@epanet-js/hydraulic-model";
import { useTimeSeries } from "src/hooks/use-time-series";
import { useNodeExtremes } from "src/hooks/use-node-extremes";
import { useStatusValueLabels } from "src/hooks/use-status-value-labels";
import {
  QuickGraphChart,
  type QuickGraphMarker,
  type QuickGraphSeries,
} from "src/components/graphs";
import { colors } from "src/lib/constants";
import { useChangeTimestep } from "src/commands/change-timestep";
import { RingSpinner } from "src/components/ring-spinner";
import { useTrackSensorComparison } from "src/hooks/use-track-sensor-comparison";

const QUALITY_OPTIONS: {
  value: string;
  quantityKey: QuantityProperty;
}[] = [
  { value: "waterAge", quantityKey: "waterAge" },
  { value: "waterTrace", quantityKey: "waterTrace" },
  { value: "chemicalConcentration", quantityKey: "chemicalConcentration" },
];

const LEAKAGE_OPTION = {
  value: "leakage" as const,
  labelKey: "leakage",
  quantityKey: "flow" as QuantityProperty,
};

const useSelectedQuickGraphProperty = <T extends QuickGraphAssetType>(
  assetType: T,
): QuickGraphPropertyByAssetType[T] => {
  const isLeakageOn = useFeatureFlag("FLAG_LEAKAGE");
  const propertyByType = useAtomValue(quickGraphPropertyAtom);
  const selected = propertyByType[assetType];
  return !isLeakageOn && selected === LEAKAGE_OPTION.value
    ? defaultQuickGraphProperty[assetType]
    : selected;
};

export const useShowQuickGraph = () => {
  const simulation = useAtomValue(simulationDerivedAtom);
  const hadValidSimulationRef = useRef(false);

  const hasCompletedSimulation =
    "epsResultsReader" in simulation && !!simulation.epsResultsReader;

  if (hasCompletedSimulation) {
    hadValidSimulationRef.current =
      simulation.epsResultsReader!.timestepCount > 1;
  }

  if (hasCompletedSimulation) {
    return hadValidSimulationRef.current;
  }

  if (simulation.status === "running") {
    return hadValidSimulationRef.current;
  }

  return false;
};

interface QuickGraphSectionProps {
  assetType: QuickGraphAssetType;
  assetId: AssetId;
  data: TimeSeries | null;
  baseData: TimeSeries | null;
  isLoading: boolean;
}

const getValveSettingQuantityKey = (valve: Valve): QuantityProperty | null => {
  if (valve.kind === "tcv") return null;
  if (["psv", "prv", "pbv"].includes(valve.kind)) return "pressure";
  if (valve.kind === "fcv") return "flow";
  return null;
};

const QuickGraphSection = ({
  assetType,
  assetId,
  data,
  baseData,
  isLoading,
}: QuickGraphSectionProps) => {
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const [footerState, setFooterState] = useAtom(assetPanelFooterAtom);
  const setPropertyByType = useSetAtom(quickGraphPropertyAtom);
  const isLeakageOn = useFeatureFlag("FLAG_LEAKAGE");
  const simulation = useAtomValue(simulationDerivedAtom);
  const simulationStep = useAtomValue(simulationStepAtom);
  const worktree = useAtomValue(worktreeAtom);
  const { units, formatting } = useAtomValue(projectSettingsAtom);
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const sensors = useAtomValue(sensorsAtom);
  const sensorReadings = useSensorReadings();
  const { changeTimestep } = useChangeTimestep();

  const isInScenario = worktree.activeBranchId !== worktree.mainId;
  const activeBranch = worktree.branches.get(worktree.activeBranchId);
  const scenarioName = isInScenario ? (activeBranch?.name ?? null) : null;
  const baseLabel = isInScenario ? translate("scenarios.main") : null;

  const selectedProperty = useSelectedQuickGraphProperty(assetType);
  const selectedOption =
    QUICK_GRAPH_PROPERTIES[assetType].find(
      (opt) => opt.value === selectedProperty,
    ) ??
    (selectedProperty === LEAKAGE_OPTION.value ? LEAKAGE_OPTION : undefined) ??
    QUALITY_OPTIONS.find(
      (opt: { value: string; quantityKey: QuantityProperty }) =>
        opt.value === selectedProperty,
    );
  const isStatusProperty = selectedProperty === "status";

  const sensor = useMemo(
    () =>
      sensors.find(
        (candidate) =>
          candidate.assetId === assetId &&
          candidate.parameter === selectedProperty,
      ) ?? null,
    [sensors, assetId, selectedProperty],
  );
  const readings = sensor ? sensorReadings.get(sensor.id) : undefined;

  const valueLabels = useStatusValueLabels(assetType, isStatusProperty);

  const decimals = useMemo(() => {
    if (!selectedOption) return 0;
    if (isStatusProperty) return 0;
    let quantityKey = selectedOption.quantityKey;
    if (assetType === "valve" && selectedProperty === "setting") {
      const valve = hydraulicModel.assets.get(assetId) as Valve | undefined;
      if (valve) {
        quantityKey = getValveSettingQuantityKey(valve) ?? quantityKey;
      }
    }
    return getDecimals(formatting, quantityKey) ?? 0;
  }, [
    selectedOption,
    assetType,
    selectedProperty,
    isStatusProperty,
    assetId,
    hydraulicModel,
    formatting,
  ]);

  const values = useMemo(() => {
    if (!data) return [];
    const raw = Array.from(data.values);
    return isStatusProperty ? raw.map(toStatusStep) : raw;
  }, [data, isStatusProperty]);

  const baseValues = useMemo(() => {
    if (!baseData) return null;
    const raw = Array.from(baseData.values);
    return isStatusProperty ? raw.map(toStatusStep) : raw;
  }, [baseData, isStatusProperty]);
  const timeStepIndex = simulationStep ?? 0;

  const nodeExtremes = useNodeExtremes(assetId);
  const extremes =
    selectedProperty === "pressure" ? nodeExtremes?.pressure : null;
  const markers = useMemo<QuickGraphMarker[]>(() => {
    if (isLoading || !extremes) return [];
    const { min, max } = extremes;
    if (min.value === max.value) return [];
    return [
      { label: translate("min"), ...min },
      { label: translate("max"), ...max },
    ];
  }, [extremes, isLoading, translate]);

  useTrackSensorComparison(
    "assetPanel",
    sensor,
    readings,
    assetType,
    data && values.length > 0 ? data.intervalSeconds : null,
  );

  const series = useMemo<QuickGraphSeries[]>(() => {
    const intervalSeconds = data?.intervalSeconds ?? 0;
    return [
      {
        label: scenarioName ?? (sensor ? translate("simulation") : null),
        values,
        times: stepTimes(values.length, intervalSeconds),
        style: { type: "line", color: colors.purple500 },
        markers,
      },
      ...(baseValues && baseData
        ? [
            {
              label: baseLabel,
              values: baseValues,
              times: stepTimes(baseValues.length, baseData.intervalSeconds),
              style: { type: "line", color: colors.gray400, width: 1.5 },
            } satisfies QuickGraphSeries,
          ]
        : []),
      ...(readings
        ? [
            {
              label: translate("sensorData.panel.sensor"),
              values: readings.values,
              times: readings.times,
              style: sensorReadingsStyle(
                readingsUpTo(
                  readings.times,
                  Math.max(0, values.length - 1) * intervalSeconds,
                ),
              ),
            } satisfies QuickGraphSeries,
          ]
        : []),
    ];
  }, [
    baseValues,
    baseData,
    baseLabel,
    scenarioName,
    values,
    markers,
    sensor,
    readings,
    translate,
    data,
  ]);

  const propertyOptions = useMemo(() => {
    const hasCompletedSimulation =
      "epsResultsReader" in simulation && !!simulation.epsResultsReader;
    const qualityType = hasCompletedSimulation
      ? simulation.epsResultsReader?.qualityType
      : null;

    const baseOptions =
      (assetType === "pipe" || assetType === "junction") && isLeakageOn
        ? [...QUICK_GRAPH_PROPERTIES[assetType], LEAKAGE_OPTION]
        : QUICK_GRAPH_PROPERTIES[assetType];
    const options =
      qualityType === "age"
        ? [
            ...baseOptions,
            {
              value: "waterAge" as const,
              labelKey: "waterAge",
              quantityKey: "waterAge" as QuantityProperty,
            },
          ]
        : qualityType === "trace"
          ? [
              ...baseOptions,
              {
                value: "waterTrace" as const,
                labelKey: "waterTrace",
                quantityKey: "waterTrace" as QuantityProperty,
              },
            ]
          : qualityType === "chemical"
            ? [
                ...baseOptions,
                {
                  value: "chemicalConcentration" as const,
                  labelKey: "chemicalConcentration",
                  quantityKey: "chemicalConcentration" as QuantityProperty,
                },
              ]
            : baseOptions;

    return options.map((opt) => {
      const label = translate(opt.labelKey);
      let quantityKey = opt.quantityKey;
      if (assetType === "valve" && opt.value === "setting") {
        const valve = hydraulicModel.assets.get(assetId) as Valve | undefined;
        if (valve) {
          quantityKey = getValveSettingQuantityKey(valve) ?? opt.quantityKey;
        }
      }
      const unit = units[quantityKey];
      return {
        value: opt.value,
        label: unit ? `${label} (${translateUnit(unit)})` : label,
      };
    });
  }, [
    assetType,
    assetId,
    hydraulicModel,
    translate,
    translateUnit,
    units,
    simulation,
    isLeakageOn,
  ]);

  const handlePropertyChange = useCallback(
    (value: QuickGraphPropertyByAssetType[typeof assetType]) => {
      setPropertyByType((prev) => ({
        ...prev,
        [assetType]: value,
      }));
    },
    [assetType, setPropertyByType],
  );

  const handlePinToggle = useCallback(() => {
    setFooterState((prev) => ({
      isPinned: !prev.isPinned,
      height: DEFAULT_FOOTER_HEIGHT,
    }));
  }, [setFooterState]);

  const handleTimeClick = useCallback(
    (seconds: number) => {
      if (!data) return;
      const intervalIndex = timeStepAt(
        seconds,
        data.intervalSeconds,
        data.intervalsCount,
      );
      if (intervalIndex !== null) {
        void changeTimestep(intervalIndex, "quick-graph");
      }
    },
    [data, changeTimestep],
  );

  const timeRange = useMemo(
    () => ({
      start: 0,
      end: data
        ? Math.max(0, data.intervalsCount - 1) * data.intervalSeconds
        : 0,
    }),
    [data],
  );

  const { isPinned } = footerState;

  const pinButton = (
    <div className="flex h-8 -my-2">
      <Button
        variant="quiet"
        onClick={handlePinToggle}
        title={isPinned ? translate("unpin") : translate("pin")}
        aria-label={isPinned ? translate("unpin") : translate("pin")}
        data-state-on={isPinned || undefined}
      >
        {isPinned ? <PinOffIcon /> : <PinIcon />}
      </Button>
    </div>
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 pl-5">
      <div className="flex items-center justify-between text-size-base font-semibold h-8">
        {translate("quickGraph")}
        {pinButton}
      </div>
      <div className="w-max pb-2">
        {propertyOptions.length > 1 ? (
          <Selector
            options={propertyOptions}
            selected={selectedProperty}
            onChange={handlePropertyChange}
            styleOptions={{
              border: true,
              textSize: "text-size-base",
              paddingY: 1,
            }}
          />
        ) : (
          <span className="text-size-base text-default py-1">
            {propertyOptions[0]?.label}
          </span>
        )}
      </div>

      <div className="relative flex-1 min-h-[120px]">
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-base/50/50 z-10">
            <RingSpinner />
          </div>
        )}
        {data !== null ? (
          <div className="absolute inset-0">
            <QuickGraphChart
              series={series}
              timeRange={timeRange}
              currentSeconds={timeStepIndex * data.intervalSeconds}
              decimals={decimals}
              valueLabels={valueLabels}
              onTimeClick={handleTimeClick}
            />
          </div>
        ) : (
          <div className="h-full flex items-center justify-center text-subtle text-size-small">
            {translate("errorLoadingData")}
          </div>
        )}
      </div>
    </div>
  );
};

export const QuickGraph = QuickGraphSection;

export function useQuickGraph<T extends QuickGraphAssetType>(
  assetId: number,
  assetType: T,
) {
  const showQuickGraph = useShowQuickGraph();
  const selectedProperty = useSelectedQuickGraphProperty(assetType);

  const { data, baseData, isLoading } = useTimeSeries({
    assetId,
    assetType,
    property: selectedProperty,
  });

  const footer = showQuickGraph ? (
    <QuickGraph
      assetId={assetId}
      assetType={assetType}
      data={data}
      baseData={baseData}
      isLoading={isLoading}
    />
  ) : undefined;

  return { footer };
}
