import { useEffect, useMemo, useCallback, useState } from "react";
import { firstAdjustedPatternId } from "src/hydraulic-model/demand-adjustments";
import { useAtomValue, useSetAtom } from "jotai";
import {
  Asset,
  Junction,
  Pipe,
  Pump,
  Reservoir,
  Tank,
  Valve,
  NodeAsset,
  HydraulicModel,
  Demands,
  Demand,
  Patterns,
  calculateAverageDemand,
  calculateAverageHead,
  getCustomerPointDemands,
  getJunctionDemands,
} from "src/hydraulic-model";
import {
  type DemandAdjustment,
  resolveDemands,
} from "@epanet-js/hydraulic-model";
import {
  chemicalSourceTypes,
  type ChemicalSourceType,
  tankDiameterFor,
  tankDiameterFromArea,
  tankVolumeCurveRange,
  tankVolumeFor,
  CustomerPoint,
  getActiveCustomerPoints,
  HeadlossFormula,
  PipeStatus,
  pipeStatuses,
  PumpStatus,
  pumpStatuses,
  tankMixingModels,
  ValveKind,
  ValveStatus,
  valveKinds,
  PatternId,
  CurveId,
  Curves,
  ICurve,
  DEFAULT_MINOR_LOSS,
  DEFAULT_EMITTER_COEFFICIENT,
  DEFAULT_MIN_VOLUME,
  DEFAULT_MIXING_FRACTION,
  DEFAULT_SPEED,
  DEFAULT_INITIAL_QUALITY,
} from "@epanet-js/hydraulic-model";
import { UnitsSpec } from "@epanet-js/project-settings";
import { getLeakageUnits, getMinorLossUnit } from "@epanet-js/project-settings";
import { useActiveDemandAdjustment } from "src/hooks/use-active-demand-adjustment";
import { useAsyncCompute } from "src/hooks/use-async-compute";
import { findDownstreamNodes } from "src/lib/valve-target-nodes";
import { useTranslate } from "src/hooks/use-translate";
import { useModelTransaction } from "src/hooks/persistence/use-model-transaction";
import { useUserTracking } from "src/infra/user-tracking";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { modelFactoriesAtom } from "src/state/model-factories";
import { projectSettingsAtom } from "src/state/project-settings";
import { simulationSettingsDerivedAtom } from "src/state/derived-branch-state";
import {
  changeProperty,
  changeProperties,
  changeDemandAssignment,
  changeLabel,
} from "@epanet-js/hydraulic-model-operations";
import type {
  ChangeableProperty,
  ChangeablePropertyValue,
  PropertyChange,
} from "@epanet-js/hydraulic-model-operations";
import { activateAssets } from "@epanet-js/hydraulic-model-operations";
import { deactivateAssets } from "@epanet-js/hydraulic-model-operations";
import {
  fieldValidator,
  type ValveReferenceField,
  type PumpReferenceField,
} from "src/lib/model-attributes-validation";
import { numericChecks } from "@epanet-js/hydraulic-model";
import {
  getLinkNodes,
  getPumpControl,
  getValveControl,
  pickTargetNodeOptions,
} from "@epanet-js/hydraulic-model";
import {
  type AssetId,
  type Control,
  type LinkAsset,
  type PumpControl,
} from "@epanet-js/hydraulic-model";
import { isNodeAsset } from "@epanet-js/hydraulic-model";
import { highlightsAtom } from "src/state/highlights";
import { changeAssetControl } from "@epanet-js/hydraulic-model-operations";
import {
  AssetEditorContent,
  QuantityRow,
  SelectRow,
  LibrarySelectRow,
  TextRow,
  SwitchRow,
  ConnectedCustomersRow,
  DemandsSectionTitle,
  SectionWrapper,
  IntegerRow,
  type TankDefinitionMode,
} from "./ui-components";
import { PipeMaterialRow } from "./pipe-material-row";
import {
  NestedSection,
  BlockComparisonField,
} from "src/components/form/fields";
import { localizeDecimal } from "@epanet-js/i18n";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { useQuickGraph } from "./quick-graph";
import {
  useAssetComparison,
  type PropertyComparison,
} from "src/hooks/use-asset-comparison";
import { useSimulation } from "src/hooks/use-simulation";
import { useNodeExtremes } from "src/hooks/use-node-extremes";
import { useRoughnessInferrer } from "src/hooks/use-roughness-inferrer";
import type {
  PipeSimulation,
  PumpSimulation,
  ValveSimulation,
} from "@epanet-js/simulation";
import {
  DemandsEditor,
  useAverageDemandComparison,
  useDemandsComparison,
} from "./demands-editor";
import { PumpControlsEditor } from "./pump-controls-editor";
import { type ValveTimeBasedConfig } from "./valve-time-based-controls";
import { ValveControlsEditor } from "./valve-controls-editor";
import { type FlowModulatingValveTargets } from "./flow-modulating-valve-controls-editor";
import { type ValveLevelBasedTargets } from "./valve-level-based-controls";
import { PumpDefinitionDetails } from "./pump-definition-details";
import {
  getAttribute,
  isCustomProperty,
  type RawControls,
} from "@epanet-js/hydraulic-model";
import { CustomAttributesSection } from "./custom-attributes-section";
import { NumericTable } from "src/components/form/numeric-table";
import { useShowPatternsLibrary } from "src/commands/show-patterns-library";
import { useShowPumpLibrary } from "src/commands/show-pump-library";
import {
  tankVolumeCurveChanges,
  chemicalSourceTypeChanges,
  valveKindChanges,
} from "@epanet-js/hydraulic-model-operations";
import { useShowCurveLibrary } from "src/commands/show-curve-library";
import { Unit } from "@epanet-js/quantity";

type OnPropertyChange = <P extends ChangeableProperty>(
  name: P,
  value: ChangeablePropertyValue<P>,
  oldValue: ChangeablePropertyValue<P>,
) => void;
type OnStatusChange<T> = (newStatus: T, oldStatus: T) => void;

type TargetNodeOption = { value: AssetId; label: string };
const EMPTY_TARGET_NODE_OPTIONS: TargetNodeOption[] = [];
const EMPTY_NODES: NodeAsset[] = [];
const EMPTY_TANKS: Tank[] = [];

const controlTrackingData = (
  control: Control | null,
): { stepsCount?: number } => {
  if (
    control?.type === "timed-setting" ||
    control?.type === "valve-timed-setting"
  ) {
    return { stepsCount: control.steps.length };
  }
  return {};
};

export function AssetPanel({
  asset,
  units,
  readonly = false,
}: {
  asset: Asset;
  units: UnitsSpec;
  readonly?: boolean;
}) {
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const { labelManager } = useAtomValue(modelFactoriesAtom);
  const projectSettings = useAtomValue(projectSettingsAtom);
  const { transact } = useModelTransaction();
  const userTracking = useUserTracking();
  const translate = useTranslate();

  const handlePropertyChange: OnPropertyChange = useCallback(
    (property, value, oldValue) => {
      const data = { assetIds: [asset.id], property, value };
      transact(() => changeProperty(hydraulicModel, data));
      if (isCustomProperty(property)) {
        const attribute = getAttribute(
          hydraulicModel.customAttributes,
          asset.type,
          property,
        );
        userTracking.capture({
          name: "customAttribute.edited",
          assetType: asset.type,
          attributeType: attribute?.type ?? "text",
          property,
          label: attribute?.label ?? "",
        });
        return;
      }
      userTracking.capture({
        name: "assetProperty.edited",
        type: asset.type,
        property,
        newValue:
          typeof value === "boolean" ? Number(value) : (value as number),
        oldValue:
          typeof oldValue === "boolean"
            ? Number(oldValue)
            : (oldValue as number | null),
      });
    },
    [hydraulicModel, asset.id, asset.type, transact, userTracking],
  );

  const handleActiveTopologyStatusChange = useCallback(
    (_property: string, newValue: boolean, oldValue: boolean) => {
      const data = { assetIds: [asset.id] };
      transact(() =>
        newValue
          ? activateAssets(hydraulicModel, data)
          : deactivateAssets(hydraulicModel, data),
      );
      userTracking.capture({
        name: "assetProperty.edited",
        type: asset.type,
        property: "isActive",
        newValue: Number(newValue),
        oldValue: Number(oldValue),
      });
    },
    [hydraulicModel, asset.id, asset.type, transact, userTracking],
  );

  const handleStatusChange = useCallback(
    <T extends PumpStatus | ValveStatus | PipeStatus>(
      newStatus: T,
      oldStatus: T,
    ) => {
      const data = {
        assetIds: [asset.id],
        property: "initialStatus" as const,
        value: newStatus,
      };
      transact(() => changeProperty(hydraulicModel, data));
      userTracking.capture({
        name: "assetStatus.edited",
        type: asset.type,
        property: "initialStatus",
        newStatus,
        oldStatus,
      });
    },
    [hydraulicModel, asset.id, asset.type, transact, userTracking],
  );

  const handleControlChange = useCallback(
    (
      assetId: AssetId,
      control: Control | null,
      previousControl: Control | null,
    ) => {
      transact(() => changeAssetControl(hydraulicModel, { assetId, control }));
      if (control === null) {
        userTracking.capture({
          name: "assetControl.removed",
          type: asset.type,
          previousType: previousControl?.type ?? null,
          ...controlTrackingData(previousControl),
        });
      } else {
        userTracking.capture({
          name: "assetControl.changed",
          type: asset.type,
          controlType: control.type,
          previousType: previousControl?.type ?? null,
          ...controlTrackingData(control),
        });
      }
    },
    [hydraulicModel, asset.type, transact, userTracking],
  );

  const handleBatchPropertyChange = useCallback(
    (changes: PropertyChange[]) => {
      const data = { assetIds: [asset.id], changes };
      transact(() => changeProperties(hydraulicModel, data));
      userTracking.capture({
        name: "assetProperties.edited",
        type: asset.type,
        properties: changes.map((c) => c.property),
      });
    },
    [hydraulicModel, asset.id, asset.type, transact, userTracking],
  );

  const handleDemandsChange = useCallback(
    (newDemands: Demand[]) => {
      const oldDemands = getJunctionDemands(hydraulicModel.demands, asset.id);
      const assignments = [{ junctionId: asset.id, demands: newDemands }];
      transact(() => changeDemandAssignment(hydraulicModel, assignments));
      userTracking.capture({
        name: "assetProperty.edited",
        type: asset.type,
        property: "demands",
        newValue: newDemands.length,
        oldValue: oldDemands.length,
      });
    },
    [asset, hydraulicModel, transact, userTracking],
  );

  const handleLabelChange = useCallback(
    (newLabel: string): string | undefined => {
      const oldLabel = asset.label;
      if (newLabel === oldLabel) return undefined;

      const isAvailable = labelManager.isLabelAvailable(
        newLabel,
        asset.type,
        asset.id,
      );
      if (!isAvailable) {
        return translate("labelDuplicate");
      }

      transact(() =>
        changeLabel(hydraulicModel, { assetId: asset.id, newLabel }),
      );
      userTracking.capture({
        name: "assetProperty.edited",
        type: asset.type,
        property: "label",
        newValue: newLabel,
        oldValue: oldLabel,
      });
      return undefined;
    },
    [
      asset.id,
      asset.label,
      asset.type,
      hydraulicModel,
      labelManager,
      transact,
      translate,
      userTracking,
    ],
  );

  switch (asset.type) {
    case "junction":
      return (
        <JunctionEditor
          junction={asset as Junction}
          units={units}
          onPropertyChange={handlePropertyChange}
          onBatchPropertyChange={handleBatchPropertyChange}
          onDemandsChange={handleDemandsChange}
          onLabelChange={handleLabelChange}
          hydraulicModel={hydraulicModel}
          readonly={readonly}
        />
      );
    case "pipe": {
      const pipe = asset as Pipe;
      return (
        <PipeEditor
          pipe={pipe}
          {...getLinkNodes(hydraulicModel.assets, pipe)}
          headlossFormula={projectSettings.headlossFormula}
          units={units}
          onPropertyChange={handlePropertyChange}
          onStatusChange={handleStatusChange}
          onActiveTopologyStatusChange={handleActiveTopologyStatusChange}
          onLabelChange={handleLabelChange}
          hydraulicModel={hydraulicModel}
          readonly={readonly}
        />
      );
    }
    case "pump": {
      const pump = asset as Pump;
      return (
        <PumpEditor
          pump={pump}
          hydraulicModel={hydraulicModel}
          onPropertyChange={handlePropertyChange}
          onStatusChange={handleStatusChange}
          onActiveTopologyStatusChange={handleActiveTopologyStatusChange}
          onBatchPropertyChange={handleBatchPropertyChange}
          onLabelChange={handleLabelChange}
          onControlChange={handleControlChange}
          units={units}
          {...getLinkNodes(hydraulicModel.assets, pump)}
          readonly={readonly}
        />
      );
    }
    case "valve": {
      const valve = asset as Valve;
      return (
        <ValveEditor
          hydraulicModel={hydraulicModel}
          valve={valve}
          onPropertyChange={handlePropertyChange}
          onBatchPropertyChange={handleBatchPropertyChange}
          units={units}
          onStatusChange={handleStatusChange}
          onActiveTopologyStatusChange={handleActiveTopologyStatusChange}
          onLabelChange={handleLabelChange}
          onControlChange={handleControlChange}
          {...getLinkNodes(hydraulicModel.assets, valve)}
          readonly={readonly}
        />
      );
    }
    case "reservoir":
      return (
        <ReservoirEditor
          hydraulicModel={hydraulicModel}
          reservoir={asset as Reservoir}
          units={units}
          onPropertyChange={handlePropertyChange}
          onBatchPropertyChange={handleBatchPropertyChange}
          onLabelChange={handleLabelChange}
          readonly={readonly}
        />
      );
    case "tank":
      return (
        <TankEditor
          tank={asset as Tank}
          hydraulicModel={hydraulicModel}
          units={units}
          onPropertyChange={handlePropertyChange}
          onBatchPropertyChange={handleBatchPropertyChange}
          onLabelChange={handleLabelChange}
          readonly={readonly}
        />
      );
  }
}

const JunctionEditor = ({
  junction,
  units,
  onPropertyChange,
  onBatchPropertyChange,
  onDemandsChange,
  onLabelChange,
  hydraulicModel,
  readonly = false,
}: {
  junction: Junction;
  units: UnitsSpec;
  onPropertyChange: OnPropertyChange;
  onBatchPropertyChange: (changes: PropertyChange[]) => void;
  onDemandsChange: (newDemands: Demand[]) => void;
  onLabelChange: (newLabel: string) => string | undefined;
  hydraulicModel: HydraulicModel;
  readonly?: boolean;
}) => {
  const translate = useTranslate();
  const simulationSettings = useAtomValue(simulationSettingsDerivedAtom);
  const { footer } = useQuickGraph(junction.id, "junction");
  const {
    getComparison,
    getDirectDemandComparison,
    getDirectDemandsComparison,
    getCustomerDemandComparison,
    getCustomerCountComparison,
    isNew,
  } = useAssetComparison(junction);
  const simulation = useSimulation();
  const junctionSimulation = simulation?.getJunction(junction.id);
  const extremes = useNodeExtremes(junction.id);

  const simPressure = junctionSimulation?.pressure ?? null;
  const simHead = junctionSimulation?.head ?? null;
  const simDemand = junctionSimulation?.demand ?? null;
  const demandAdjustment = useActiveDemandAdjustment();
  const averageDemandComparison = useAverageDemandComparison();
  const simLeakage = junctionSimulation
    ? (junctionSimulation.leakage ?? 0)
    : null;

  const customerPoints = useMemo(() => {
    return getActiveCustomerPoints(
      hydraulicModel.customerPointsLookup,
      hydraulicModel.assets,
      junction.id,
    );
  }, [junction.id, hydraulicModel]);

  const customerCount = customerPoints.length;
  const { baseTotalDemand, totalDemand } = useMemo(() => {
    let baseTotalDemand = 0;
    let totalDemand = 0;
    for (const cp of customerPoints) {
      const demands = getCustomerPointDemands(hydraulicModel.demands, cp.id);
      const baseDemand = calculateAverageDemand(
        demands,
        hydraulicModel.patterns,
      );
      baseTotalDemand += baseDemand;
      totalDemand += demandAdjustment
        ? calculateAverageDemand(
            resolveDemands(demands, demandAdjustment, hydraulicModel.patterns),
            hydraulicModel.patterns,
          )
        : baseDemand;
    }
    return { baseTotalDemand, totalDemand };
  }, [
    customerPoints,
    hydraulicModel.demands,
    hydraulicModel.patterns,
    demandAdjustment,
  ]);

  const customerDemandPattern = useMemo(
    () =>
      getCustomerPointsPattern(
        customerPoints,
        hydraulicModel.demands,
        hydraulicModel.patterns,
        demandAdjustment,
      ),
    [
      customerPoints,
      hydraulicModel.demands,
      hydraulicModel.patterns,
      demandAdjustment,
    ],
  );

  const activeTopologyComparison = getComparison("isActive", junction.isActive);
  const hasModelAttributesChanges = ["elevation", "emitterCoefficient"].some(
    (property) =>
      getComparison(property, junction.getProperty(property)).hasChanged,
  );
  const directDemands = useMemo(
    () => getJunctionDemands(hydraulicModel.demands, junction.id),
    [hydraulicModel.demands, junction.id],
  );
  const directDemandsComparison = useDemandsComparison({
    demands: directDemands,
    patterns: hydraulicModel.patterns,
    demandAdjustment,
    demandComparator: getDirectDemandComparison,
    demandsComparator: getDirectDemandsComparison,
  });
  const customerDemandComparison = averageDemandComparison(
    getCustomerDemandComparison(totalDemand),
    baseTotalDemand,
    totalDemand,
    demandAdjustment !== undefined,
  );
  const hasDemandChanges =
    directDemandsComparison.hasChanged ||
    getCustomerCountComparison(customerCount).hasChanged ||
    customerDemandComparison.hasChanged;

  return (
    <AssetEditorContent
      label={junction.label}
      type={translate("junction")}
      labelType="junction"
      isNew={isNew}
      onLabelChange={onLabelChange}
      footer={footer}
      readOnly={readonly}
      key={junction.id}
    >
      <SectionWrapper
        title={translate("activeTopology")}
        section="activeTopology"
        hasChanged={activeTopologyComparison.hasChanged}
      >
        <SwitchRow
          name="isActive"
          label={translate("isEnabled")}
          enabled={junction.isActive}
          comparison={activeTopologyComparison}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("modelAttributes")}
        section="modelAttributes"
        hasChanged={hasModelAttributesChanges}
      >
        <QuantityRow
          name="elevation"
          value={junction.elevation}
          unit={units.elevation}
          comparison={getComparison("elevation", junction.elevation)}
          onChange={onPropertyChange}
          readOnly={readonly}
          commitInvalidValues
          validate={fieldValidator("junction", "elevation")}
        />
        <QuantityRow
          name="emitterCoefficient"
          value={junction.emitterCoefficient}
          isOptional
          commitInvalidValues
          placeholder={String(DEFAULT_EMITTER_COEFFICIENT)}
          unit={units.emitterCoefficient}
          comparison={getComparison(
            "emitterCoefficient",
            junction.emitterCoefficient,
          )}
          onChange={onPropertyChange}
          validate={fieldValidator("junction", "emitterCoefficient")}
          readOnly={readonly}
        />
      </SectionWrapper>
      <CustomAttributesSection
        asset={junction}
        type="junction"
        readonly={readonly}
        onPropertyChange={onPropertyChange}
      />
      <SectionWrapper
        title={<DemandsSectionTitle demandAdjustment={demandAdjustment} />}
        section="demands"
        hasChanged={hasDemandChanges}
      >
        <DemandsEditor
          demands={directDemands}
          patterns={hydraulicModel.patterns}
          units={units}
          name="directDemand"
          onChange={onDemandsChange}
          readOnly={readonly}
          demandAdjustment={demandAdjustment}
          comparison={directDemandsComparison}
        />
        {(customerCount > 0 ||
          getCustomerCountComparison(customerCount).hasChanged) && (
          <>
            <QuantityRow
              name="customerDemand"
              value={totalDemand}
              unit={units.baseDemand}
              comparison={customerDemandComparison}
              readOnly={true}
            />
            {!!customerDemandPattern && (
              <SelectRow
                name="customerPattern"
                selected={customerDemandPattern.value}
                options={[customerDemandPattern]}
                readOnly={true}
              />
            )}
            <ConnectedCustomersRow
              customerCount={customerCount}
              customerPoints={customerPoints}
              aggregateUnit={units.customerDemand}
              customerUnit={units.customerDemandPerDay}
              demands={hydraulicModel.demands}
              patterns={hydraulicModel.patterns}
              demandAdjustment={demandAdjustment}
              comparison={getCustomerCountComparison(customerCount)}
            />
          </>
        )}
      </SectionWrapper>
      <SectionWrapper title={translate("quality")} section="quality">
        <QuantityRow
          name="initialQuality"
          value={junction.initialQuality}
          isOptional
          commitInvalidValues
          placeholder={String(DEFAULT_INITIAL_QUALITY)}
          unit={
            simulationSettings.qualitySimulationType === "age"
              ? units.waterAge
              : simulationSettings.qualitySimulationType === "chemical"
                ? units.chemicalConcentration
                : null
          }
          comparison={getComparison("initialQuality", junction.initialQuality)}
          onChange={onPropertyChange}
          validate={fieldValidator("junction", "initialQuality")}
          readOnly={readonly}
        />
        <ChemicalSourceEditor
          node={junction}
          patterns={hydraulicModel.patterns}
          onPropertyChange={onPropertyChange}
          onBatchPropertyChange={onBatchPropertyChange}
          unit={units.chemicalConcentration}
          readOnly={readonly}
        />
      </SectionWrapper>

      <SectionWrapper
        title={translate("simulationResults")}
        section="simulationResults"
      >
        <QuantityRow
          name="pressure"
          value={simPressure}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="minPressure"
          value={junctionSimulation?.minPressure ?? null}
          timeSeconds={extremes?.pressure.min.time}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="maxPressure"
          value={junctionSimulation?.maxPressure ?? null}
          timeSeconds={extremes?.pressure.max.time}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="head"
          value={simHead}
          unit={units.head}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="actualDemand"
          value={simDemand}
          unit={units.actualDemand}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="leakage"
          value={simLeakage}
          unit={units.flow}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        {junctionSimulation?.waterAge != null && (
          <QuantityRow
            name="waterAge"
            value={junctionSimulation.waterAge}
            unit={units.waterAge}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {junctionSimulation?.waterTrace != null && (
          <QuantityRow
            name="waterTrace"
            value={junctionSimulation.waterTrace}
            unit={units.waterTrace}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {junctionSimulation?.chemicalConcentration != null && (
          <QuantityRow
            name="chemicalConcentration"
            value={junctionSimulation.chemicalConcentration}
            unit={units.chemicalConcentration}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
      </SectionWrapper>
    </AssetEditorContent>
  );
};

const PipeEditor = ({
  pipe,
  startNode,
  endNode,
  headlossFormula,
  units,
  onPropertyChange,
  onStatusChange,
  onActiveTopologyStatusChange,
  onLabelChange,
  hydraulicModel,
  readonly = false,
}: {
  pipe: Pipe;
  startNode: NodeAsset | null;
  endNode: NodeAsset | null;
  headlossFormula: HeadlossFormula;
  units: UnitsSpec;
  onPropertyChange: OnPropertyChange;
  onStatusChange: OnStatusChange<PipeStatus>;
  onActiveTopologyStatusChange: (
    property: string,
    newValue: boolean,
    oldValue: boolean,
  ) => void;
  onLabelChange: (newLabel: string) => string | undefined;
  hydraulicModel: HydraulicModel;
  readonly?: boolean;
}) => {
  const translate = useTranslate();
  const simulationSettings = useAtomValue(simulationSettingsDerivedAtom);
  const { footer } = useQuickGraph(pipe.id, "pipe");
  const inferRoughness = useRoughnessInferrer();
  const {
    getComparison,
    isNew,
    getCustomerDemandComparison,
    getCustomerCountComparison,
  } = useAssetComparison(pipe);
  const simulation = useSimulation();
  const pipeSimulation = simulation?.getPipe(pipe.id);

  const simFlow = pipeSimulation?.flow ?? null;
  const simVelocity = pipeSimulation?.velocity ?? null;
  const simUnitHeadloss = pipeSimulation?.unitHeadloss ?? null;
  const simHeadloss = pipeSimulation?.headloss ?? null;
  const simLeakage = pipeSimulation ? (pipeSimulation.leakage ?? 0) : null;
  const simulationStatusText = translate(
    pipeStatusLabel(pipeSimulation ?? null),
  );

  const demandAdjustment = useActiveDemandAdjustment();
  const averageDemandComparison = useAverageDemandComparison();
  const customerPoints = useMemo(() => {
    const connectedCustomerPoints =
      hydraulicModel.customerPointsLookup.getCustomerPoints(pipe.id);
    return Array.from(connectedCustomerPoints);
  }, [pipe.id, hydraulicModel]);

  const customerCount = customerPoints.length;
  const { baseTotalDemand, totalDemand } = useMemo(() => {
    let baseTotalDemand = 0;
    let totalDemand = 0;
    for (const cp of customerPoints) {
      const demands = getCustomerPointDemands(hydraulicModel.demands, cp.id);
      const baseDemand = calculateAverageDemand(
        demands,
        hydraulicModel.patterns,
      );
      baseTotalDemand += baseDemand;
      totalDemand += demandAdjustment
        ? calculateAverageDemand(
            resolveDemands(demands, demandAdjustment, hydraulicModel.patterns),
            hydraulicModel.patterns,
          )
        : baseDemand;
    }
    return { baseTotalDemand, totalDemand };
  }, [
    customerPoints,
    hydraulicModel.demands,
    hydraulicModel.patterns,
    demandAdjustment,
  ]);

  const customerDemandPattern = useMemo(
    () =>
      getCustomerPointsPattern(
        customerPoints,
        hydraulicModel.demands,
        hydraulicModel.patterns,
        demandAdjustment,
      ),
    [
      customerPoints,
      hydraulicModel.demands,
      hydraulicModel.patterns,
      demandAdjustment,
    ],
  );

  const pipeStatusOptions = useMemo(() => {
    return pipeStatuses.map((status) => ({
      label: translate(`pipe.${status}`),
      value: status,
    }));
  }, [translate]);

  const handleStatusChange = (
    name: string,
    newValue: PipeStatus,
    oldValue: PipeStatus,
  ) => {
    onStatusChange(newValue, oldValue);
  };

  const activeTopologyComparison = getComparison("isActive", pipe.isActive);
  const inferredRoughness = inferRoughness(pipe);
  // Roughness is compared apart because it is the effective value, not the
  // stored one, that has to reach getComparison.
  const roughnessComparison = getComparison(
    "roughness",
    pipe.roughness ?? inferredRoughness,
  );
  const modelAttributeProperties = [
    "initialStatus",
    "diameter",
    "length",
    "minorLoss",
    "material",
    "year",
  ];
  const hasModelAttributesChanges =
    roughnessComparison.hasChanged ||
    modelAttributeProperties.some(
      (p) => getComparison(p, pipe.getProperty(p)).hasChanged,
    );
  const customerDemandComparison = averageDemandComparison(
    getCustomerDemandComparison(totalDemand),
    baseTotalDemand,
    totalDemand,
    demandAdjustment !== undefined,
  );
  const hasDemandChanges =
    getCustomerCountComparison(customerCount).hasChanged ||
    customerDemandComparison.hasChanged;
  const leakageUnits = getLeakageUnits(units);
  const leakAreaComparison = getComparison("leakArea", pipe.leakArea);
  const leakExpansionComparison = getComparison(
    "leakExpansion",
    pipe.leakExpansion,
  );

  return (
    <AssetEditorContent
      label={pipe.label}
      type={translate("pipe")}
      labelType="pipe"
      isNew={isNew}
      onLabelChange={onLabelChange}
      footer={footer}
      readOnly={readonly}
      key={pipe.id}
    >
      <SectionWrapper title={translate("connections")} section="connections">
        <TextRow name="startNode" value={startNode ? startNode.label : ""} />
        <TextRow name="endNode" value={endNode ? endNode.label : ""} />
      </SectionWrapper>
      <SectionWrapper
        title={translate("activeTopology")}
        section="activeTopology"
        hasChanged={activeTopologyComparison.hasChanged}
      >
        <SwitchRow
          name="isActive"
          label={translate("isEnabled")}
          enabled={pipe.isActive}
          comparison={activeTopologyComparison}
          onChange={onActiveTopologyStatusChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("modelAttributes")}
        section="modelAttributes"
        hasChanged={hasModelAttributesChanges}
      >
        <SelectRow
          name="initialStatus"
          selected={pipe.initialStatus}
          options={pipeStatusOptions}
          comparison={getComparison("initialStatus", pipe.initialStatus)}
          onChange={handleStatusChange}
          readOnly={readonly}
        />
        <QuantityRow
          name="diameter"
          value={pipe.diameter}
          validate={fieldValidator("pipe", "diameter")}
          unit={units.diameter}
          comparison={getComparison("diameter", pipe.diameter)}
          onChange={onPropertyChange}
          readOnly={readonly}
          commitInvalidValues
        />
        <QuantityRow
          name="length"
          value={pipe.length}
          validate={fieldValidator("pipe", "length")}
          unit={units.length}
          comparison={getComparison("length", pipe.length)}
          onChange={onPropertyChange}
          readOnly={readonly}
          commitInvalidValues
        />
        <PipeMaterialRow
          pipe={pipe}
          hydraulicModel={hydraulicModel}
          comparison={getComparison("material", pipe.material ?? null)}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
        <IntegerRow
          name="year"
          displayName={translate("yearOfInstallation")}
          value={pipe.year}
          isOptional
          commitInvalidValues
          comparison={getComparison("year", pipe.year ?? null)}
          onChange={onPropertyChange}
          readOnly={readonly}
          paywall="pipeAttributes"
          validate={fieldValidator("pipe", "year")}
        />
        <QuantityRow
          name="roughness"
          value={pipe.roughness}
          defaultValue={inferredRoughness}
          unit={units.roughness}
          comparison={roughnessComparison}
          onChange={onPropertyChange}
          readOnly={readonly}
          commitInvalidValues
          validate={fieldValidator("pipe", "roughness")}
        />
        <QuantityRow
          name="minorLoss"
          value={pipe.minorLoss}
          validate={fieldValidator("pipe", "minorLoss")}
          unit={getMinorLossUnit(headlossFormula, units)}
          comparison={getComparison("minorLoss", pipe.minorLoss)}
          isOptional
          commitInvalidValues
          placeholder={String(DEFAULT_MINOR_LOSS)}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("leakage")}
        section="leakage"
        hasChanged={
          leakAreaComparison.hasChanged || leakExpansionComparison.hasChanged
        }
      >
        <QuantityRow
          name="leakArea"
          value={pipe.leakArea}
          validate={fieldValidator("pipe", "leakArea")}
          unit={leakageUnits.leakArea}
          comparison={leakAreaComparison}
          isOptional
          commitInvalidValues
          placeholder="0"
          onChange={onPropertyChange}
          readOnly={readonly}
        />
        <QuantityRow
          name="leakExpansion"
          value={pipe.leakExpansion}
          validate={fieldValidator("pipe", "leakExpansion")}
          unit={leakageUnits.leakExpansion}
          comparison={leakExpansionComparison}
          isOptional
          commitInvalidValues
          placeholder="0"
          onChange={onPropertyChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <CustomAttributesSection
        asset={pipe}
        type="pipe"
        readonly={readonly}
        onPropertyChange={onPropertyChange}
      />
      {(customerCount > 0 ||
        getCustomerCountComparison(customerCount).hasChanged) && (
        <SectionWrapper
          title={<DemandsSectionTitle demandAdjustment={demandAdjustment} />}
          section="demands"
          hasChanged={hasDemandChanges}
        >
          <QuantityRow
            name="customerDemand"
            value={totalDemand}
            unit={units.baseDemand}
            comparison={customerDemandComparison}
            readOnly={true}
          />
          {!!customerDemandPattern && (
            <SelectRow
              name="customerPattern"
              selected={customerDemandPattern.value}
              options={[customerDemandPattern]}
              readOnly={true}
            />
          )}
          <ConnectedCustomersRow
            customerCount={customerCount}
            customerPoints={customerPoints}
            aggregateUnit={units.customerDemand}
            customerUnit={units.customerDemandPerDay}
            demands={hydraulicModel.demands}
            patterns={hydraulicModel.patterns}
            demandAdjustment={demandAdjustment}
            comparison={getCustomerCountComparison(customerCount)}
          />
        </SectionWrapper>
      )}
      <SectionWrapper title={translate("quality")} section="quality">
        <QuantityRow
          name="bulkReactionCoeff"
          value={pipe.bulkReactionCoeff}
          unit={null}
          isOptional
          placeholder={localizeDecimal(simulationSettings.reactionGlobalBulk)}
          comparison={getComparison(
            "bulkReactionCoeff",
            pipe.bulkReactionCoeff,
          )}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
        <QuantityRow
          name="wallReactionCoeff"
          value={pipe.wallReactionCoeff}
          unit={null}
          isOptional
          placeholder={localizeDecimal(simulationSettings.reactionGlobalWall)}
          comparison={getComparison(
            "wallReactionCoeff",
            pipe.wallReactionCoeff,
          )}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("simulationResults")}
        section="simulationResults"
      >
        <QuantityRow
          name="flow"
          value={simFlow}
          unit={units.flow}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="velocity"
          value={simVelocity}
          unit={units.velocity}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="unitHeadloss"
          value={simUnitHeadloss}
          unit={units.unitHeadloss}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="headlossShort"
          value={simHeadloss}
          unit={units.headloss}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="leakage"
          value={simLeakage}
          unit={units.flow}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <TextRow name="actualStatus" value={simulationStatusText} />
        {pipeSimulation?.waterAge != null && (
          <QuantityRow
            name="waterAge"
            value={pipeSimulation.waterAge}
            unit={units.waterAge}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {pipeSimulation?.waterTrace != null && (
          <QuantityRow
            name="waterTrace"
            value={pipeSimulation.waterTrace}
            unit={units.waterTrace}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {pipeSimulation?.chemicalConcentration != null && (
          <QuantityRow
            name="chemicalConcentration"
            value={pipeSimulation.chemicalConcentration}
            unit={units.chemicalConcentration}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
      </SectionWrapper>
    </AssetEditorContent>
  );
};

const ReservoirEditor = ({
  hydraulicModel,
  reservoir,
  units,
  onPropertyChange,
  onBatchPropertyChange,
  onLabelChange,
  readonly = false,
}: {
  hydraulicModel: HydraulicModel;
  reservoir: Reservoir;
  units: UnitsSpec;
  onPropertyChange: OnPropertyChange;
  onBatchPropertyChange: (changes: PropertyChange[]) => void;
  onLabelChange: (newLabel: string) => string | undefined;
  readonly?: boolean;
}) => {
  const translate = useTranslate();
  const simulationSettings = useAtomValue(simulationSettingsDerivedAtom);
  const { footer } = useQuickGraph(reservoir.id, "reservoir");
  const { getComparison, getPatternComparison, isNew } =
    useAssetComparison(reservoir);
  const simulation = useSimulation();
  const reservoirSimulation = simulation?.getReservoir(reservoir.id);
  const extremes = useNodeExtremes(reservoir.id);

  const simPressure = reservoirSimulation?.pressure ?? null;
  const simHead = reservoirSimulation?.head ?? null;
  const simNetFlow = reservoirSimulation?.netFlow ?? null;

  const activeTopologyComparison = getComparison(
    "isActive",
    reservoir.isActive,
  );
  const hasModelAttributesChanges =
    getComparison("elevation", reservoir.elevation).hasChanged ||
    getComparison("head", reservoir.head).hasChanged ||
    getPatternComparison(
      "headPatternId",
      reservoir.headPatternId,
      hydraulicModel.patterns,
    ).hasChanged;

  return (
    <AssetEditorContent
      label={reservoir.label}
      type={translate("reservoir")}
      labelType="reservoir"
      isNew={isNew}
      onLabelChange={onLabelChange}
      footer={footer}
      readOnly={readonly}
      key={reservoir.id}
    >
      <SectionWrapper
        title={translate("activeTopology")}
        section="activeTopology"
        hasChanged={activeTopologyComparison.hasChanged}
      >
        <SwitchRow
          name="isActive"
          label={translate("isEnabled")}
          enabled={reservoir.isActive}
          comparison={activeTopologyComparison}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("modelAttributes")}
        section="modelAttributes"
        hasChanged={hasModelAttributesChanges}
      >
        <QuantityRow
          name="elevation"
          value={reservoir.elevation}
          unit={units.elevation}
          comparison={getComparison("elevation", reservoir.elevation)}
          commitInvalidValues
          validate={fieldValidator("reservoir", "elevation")}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
        <ReservoirHeadField
          reservoir={reservoir}
          patterns={hydraulicModel.patterns}
          onPropertyChange={onPropertyChange}
          units={units}
          readOnly={readonly}
        />
      </SectionWrapper>
      <CustomAttributesSection
        asset={reservoir}
        type="reservoir"
        readonly={readonly}
        onPropertyChange={onPropertyChange}
      />
      <SectionWrapper title={translate("quality")} section="quality">
        <QuantityRow
          name="initialQuality"
          value={reservoir.initialQuality}
          isOptional
          commitInvalidValues
          placeholder={String(DEFAULT_INITIAL_QUALITY)}
          unit={
            simulationSettings.qualitySimulationType === "age"
              ? units.waterAge
              : simulationSettings.qualitySimulationType === "chemical"
                ? units.chemicalConcentration
                : null
          }
          comparison={getComparison("initialQuality", reservoir.initialQuality)}
          onChange={onPropertyChange}
          validate={fieldValidator("reservoir", "initialQuality")}
          readOnly={readonly}
        />
        <ChemicalSourceEditor
          node={reservoir}
          patterns={hydraulicModel.patterns}
          onPropertyChange={onPropertyChange}
          onBatchPropertyChange={onBatchPropertyChange}
          unit={units.chemicalConcentration}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("simulationResults")}
        section="simulationResults"
      >
        <QuantityRow
          name="pressure"
          value={simPressure}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="minPressure"
          value={reservoirSimulation?.minPressure ?? null}
          timeSeconds={extremes?.pressure.min.time}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="maxPressure"
          value={reservoirSimulation?.maxPressure ?? null}
          timeSeconds={extremes?.pressure.max.time}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="head"
          value={simHead}
          unit={units.head}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="netFlow"
          value={simNetFlow}
          unit={units.netFlow}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        {reservoirSimulation?.waterAge != null && (
          <QuantityRow
            name="waterAge"
            value={reservoirSimulation.waterAge}
            unit={units.waterAge}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {reservoirSimulation?.waterTrace != null && (
          <QuantityRow
            name="waterTrace"
            value={reservoirSimulation.waterTrace}
            unit={units.waterTrace}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {reservoirSimulation?.chemicalConcentration != null && (
          <QuantityRow
            name="chemicalConcentration"
            value={reservoirSimulation.chemicalConcentration}
            unit={units.chemicalConcentration}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
      </SectionWrapper>
    </AssetEditorContent>
  );
};

const TankEditor = ({
  tank,
  hydraulicModel,
  units,
  onPropertyChange,
  onBatchPropertyChange,
  onLabelChange,
  readonly = false,
}: {
  tank: Tank;
  hydraulicModel: HydraulicModel;
  units: UnitsSpec;
  onPropertyChange: OnPropertyChange;
  onBatchPropertyChange: (changes: PropertyChange[]) => void;
  onLabelChange: (newLabel: string) => string | undefined;
  readonly?: boolean;
}) => {
  const translate = useTranslate();
  const simulationSettings = useAtomValue(simulationSettingsDerivedAtom);
  const { footer } = useQuickGraph(tank.id, "tank");
  const { getComparison, getCurveComparison, isNew } = useAssetComparison(tank);
  const simulation = useSimulation();
  const tankSimulation = simulation?.getTank(tank.id);
  const extremes = useNodeExtremes(tank.id);

  const mixingModelOptions = useMemo(
    () =>
      tankMixingModels.map((m) => ({
        label: translate(`tank.${m}`),
        value: m,
      })),
    [translate],
  );

  const simPressure = tankSimulation?.pressure ?? null;
  const simHead = tankSimulation?.head ?? null;
  const simNetFlow = tankSimulation?.netFlow ?? null;
  const simLevel = tankSimulation?.level ?? null;
  const simVolume = tankSimulation?.volume ?? null;

  const activeTopologyComparison = getComparison("isActive", tank.isActive);
  const hasModelAttributesChanges =
    [
      "elevation",
      "initialLevel",
      "minLevel",
      "maxLevel",
      "diameter",
      "minVolume",
      "overflow",
    ].some((p) => getComparison(p, tank.getProperty(p)).hasChanged) ||
    getCurveComparison(
      "volumeCurveId",
      tank.volumeCurveId,
      hydraulicModel.curves,
    ).hasChanged;

  return (
    <AssetEditorContent
      label={tank.label}
      type={translate("tank")}
      labelType="tank"
      isNew={isNew}
      onLabelChange={onLabelChange}
      footer={footer}
      readOnly={readonly}
      key={tank.id}
    >
      <SectionWrapper
        title={translate("activeTopology")}
        section="activeTopology"
        hasChanged={activeTopologyComparison.hasChanged}
      >
        <SwitchRow
          name="isActive"
          label={translate("isEnabled")}
          enabled={tank.isActive}
          comparison={activeTopologyComparison}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("modelAttributes")}
        section="modelAttributes"
        hasChanged={hasModelAttributesChanges}
      >
        <QuantityRow
          name="elevation"
          value={tank.elevation}
          unit={units.elevation}
          comparison={getComparison("elevation", tank.elevation)}
          onChange={onPropertyChange}
          readOnly={readonly}
          commitInvalidValues
          validate={fieldValidator("tank", "elevation")}
        />
        <QuantityRow
          name="initialLevel"
          value={tank.initialLevel}
          unit={units.initialLevel}
          comparison={getComparison("initialLevel", tank.initialLevel)}
          onChange={onPropertyChange}
          validate={fieldValidator("tank", "initialLevel", tank)}
          readOnly={readonly}
          commitInvalidValues
        />
        <TankDefinitionField
          tank={tank}
          curves={hydraulicModel.curves}
          units={units}
          onPropertyChange={onPropertyChange}
          onBatchPropertyChange={onBatchPropertyChange}
          readOnly={readonly}
        />
        <SwitchRow
          name="overflow"
          label={translate("canOverflow")}
          enabled={tank.overflow}
          comparison={getComparison("overflow", tank.overflow)}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <CustomAttributesSection
        asset={tank}
        type="tank"
        readonly={readonly}
        onPropertyChange={onPropertyChange}
      />
      <SectionWrapper title={translate("quality")} section="quality">
        <QuantityRow
          name="initialQuality"
          value={tank.initialQuality}
          isOptional
          commitInvalidValues
          placeholder={String(DEFAULT_INITIAL_QUALITY)}
          unit={
            simulationSettings.qualitySimulationType === "age"
              ? units.waterAge
              : simulationSettings.qualitySimulationType === "chemical"
                ? units.chemicalConcentration
                : null
          }
          comparison={getComparison("initialQuality", tank.initialQuality)}
          onChange={onPropertyChange}
          validate={fieldValidator("tank", "initialQuality")}
          readOnly={readonly}
        />
        <QuantityRow
          name="bulkReactionCoeff"
          value={tank.bulkReactionCoeff}
          unit={null}
          isOptional
          placeholder={localizeDecimal(simulationSettings.reactionGlobalBulk)}
          comparison={getComparison(
            "bulkReactionCoeff",
            tank.bulkReactionCoeff,
          )}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
        <ChemicalSourceEditor
          node={tank}
          patterns={hydraulicModel.patterns}
          onPropertyChange={onPropertyChange}
          onBatchPropertyChange={onBatchPropertyChange}
          unit={units.chemicalConcentration}
          readOnly={readonly}
        />
        <SelectRow
          name="mixingModel"
          selected={tank.mixingModel}
          options={mixingModelOptions}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
        {tank.mixingModel === "2comp" && (
          <NestedSection>
            <QuantityRow
              name="mixingFraction"
              value={tank.mixingFraction}
              isOptional
              commitInvalidValues
              placeholder={String(DEFAULT_MIXING_FRACTION)}
              unit={null}
              onChange={onPropertyChange}
              validate={fieldValidator("tank", "mixingFraction")}
              readOnly={readonly}
            />
          </NestedSection>
        )}
      </SectionWrapper>
      <SectionWrapper
        title={translate("simulationResults")}
        section="simulationResults"
      >
        <QuantityRow
          name="pressure"
          value={simPressure}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="minPressure"
          value={tankSimulation?.minPressure ?? null}
          timeSeconds={extremes?.pressure.min.time}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="maxPressure"
          value={tankSimulation?.maxPressure ?? null}
          timeSeconds={extremes?.pressure.max.time}
          unit={units.pressure}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="head"
          value={simHead}
          unit={units.head}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="level"
          value={simLevel}
          unit={units.level}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="volume"
          value={simVolume}
          unit={units.volume}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="netFlow"
          value={simNetFlow}
          unit={units.netFlow}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        {tankSimulation?.waterAge != null && (
          <QuantityRow
            name="waterAge"
            value={tankSimulation.waterAge}
            unit={units.waterAge}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {tankSimulation?.waterTrace != null && (
          <QuantityRow
            name="waterTrace"
            value={tankSimulation.waterTrace}
            unit={units.waterTrace}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {tankSimulation?.chemicalConcentration != null && (
          <QuantityRow
            name="chemicalConcentration"
            value={tankSimulation.chemicalConcentration}
            unit={units.chemicalConcentration}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
      </SectionWrapper>
    </AssetEditorContent>
  );
};

const TankDefinitionField = ({
  tank,
  curves,
  units,
  onPropertyChange,
  onBatchPropertyChange,
  readOnly = false,
}: {
  tank: Tank;
  curves: Curves;
  units: UnitsSpec;
  onPropertyChange: OnPropertyChange;
  onBatchPropertyChange: (changes: PropertyChange[]) => void;
  readOnly?: boolean;
}) => {
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const showCurveLibrary = useShowCurveLibrary();
  const { getComparison, getCurveComparison } = useAssetComparison(tank);
  const levelValidationContext = tank;

  const [definitionMode, setDefinitionMode] = useState<TankDefinitionMode>(
    tank.volumeCurveId != null ? "curveBased" : "diameterBased",
  );

  const definitionOptions = useMemo(
    () =>
      [
        { label: translate("diameterBased"), value: "diameterBased" },
        { label: translate("areaBased"), value: "areaBased" },
        { label: translate("volumeBased"), value: "volumeBased" },
        { label: translate("curveBased"), value: "curveBased" },
      ] as { label: string; value: TankDefinitionMode }[],
    [translate],
  );

  const levelUnit = translateUnit(units.minLevel);
  const volumeUnit = translateUnit(units.minVolume);
  const tableLabels = {
    horizontal: [
      `${translate("level")} (${levelUnit})`,
      `${translate("volume")} (${volumeUnit})`,
    ] as [string, string],
    vertical: [translate("max"), translate("min")],
  };

  const definitionDiff = useMemo(() => {
    const diameterComp = getComparison("diameter", tank.diameter);
    const minVolumeComp = getComparison("minVolume", tank.minVolume);
    const minLevelComp = getComparison("minLevel", tank.minLevel);
    const maxLevelComp = getComparison("maxLevel", tank.maxLevel);
    const curveComp = getCurveComparison(
      "volumeCurveId",
      tank.volumeCurveId,
      curves,
    );

    const hasChanged =
      diameterComp.hasChanged ||
      minVolumeComp.hasChanged ||
      minLevelComp.hasChanged ||
      maxLevelComp.hasChanged ||
      curveComp.hasChanged;

    if (!hasChanged) return { hasChanged: false } as const;

    const baseCurveId = curveComp.hasChanged
      ? curveComp.baseValue?.id
      : tank.volumeCurveId;
    const baseIsCircular = baseCurveId == null;

    const diameterUnit = translateUnit(units.tankDiameter);
    const volumeUnit = translateUnit(units.minVolume);
    const levelUnit = translateUnit(units.minLevel);

    const labelFor = (value: number | null, unit: string) =>
      value != null ? `${localizeDecimal(value)} ${unit}` : translate("none");

    const lines: string[] = [];
    if (baseIsCircular) {
      const baseDiameter = diameterComp.baseValue ?? tank.diameter;
      const baseMinVolume = minVolumeComp.baseValue ?? tank.minVolume ?? 0;
      const baseMinLevel = minLevelComp.baseValue ?? tank.minLevel;
      const baseMaxLevel = maxLevelComp.baseValue ?? tank.maxLevel;
      const baseMaxVolume = tankVolumeFor(
        baseDiameter,
        baseMaxLevel,
        baseMinVolume,
        baseMinLevel,
      );
      lines.push(
        `${translate("diameter")}: ${labelFor(baseDiameter, diameterUnit)}`,
      );
      lines.push(
        `${translate("minLevel")}: ${labelFor(baseMinLevel, levelUnit)}`,
      );
      lines.push(
        `${translate("maxLevel")}: ${labelFor(baseMaxLevel, levelUnit)}`,
      );
      lines.push(
        `${translate("minVolume")}: ${labelFor(baseMinVolume, volumeUnit)}`,
      );
      lines.push(
        `${translate("maxVolume")}: ${labelFor(baseMaxVolume, volumeUnit)}`,
      );
    } else {
      const baseCurve = curveComp.baseValue;
      if (baseCurve) {
        const {
          minLevel: baseMinLevel,
          maxLevel: baseMaxLevel,
          minVolume: baseMinVolume,
          maxVolume: baseMaxVolume,
        } = tankVolumeCurveRange(baseCurve);
        lines.push(`${translate("volumeCurve")}: ${baseCurve.label}`);
        lines.push(
          `${translate("minLevel")}: ${localizeDecimal(baseMinLevel)} ${levelUnit}`,
        );
        lines.push(
          `${translate("maxLevel")}: ${localizeDecimal(baseMaxLevel)} ${levelUnit}`,
        );
        lines.push(
          `${translate("minVolume")}: ${localizeDecimal(baseMinVolume)} ${volumeUnit}`,
        );
        lines.push(
          `${translate("maxVolume")}: ${localizeDecimal(baseMaxVolume)} ${volumeUnit}`,
        );
      }
    }

    return { hasChanged: true, tooltipText: lines.join("\n") } as const;
  }, [
    getComparison,
    tank.diameter,
    tank.minVolume,
    tank.minLevel,
    tank.maxLevel,
    tank.volumeCurveId,
    getCurveComparison,
    curves,
    translateUnit,
    units,
    translate,
  ]);

  const handleDefinitionModeChange = useCallback(
    (_name: string, newValue: TankDefinitionMode) => {
      setDefinitionMode(newValue);
      if (newValue !== "curveBased" && tank.volumeCurveId) {
        onPropertyChange("volumeCurveId", undefined, tank.volumeCurveId);
      }
    },
    [onPropertyChange, tank.volumeCurveId],
  );

  const handleCurveChange = useCallback(
    (_name: string, newValue: CurveId | null) => {
      const changes = tankVolumeCurveChanges(curves, newValue);
      if (changes) onBatchPropertyChange(changes);
    },
    [curves, onBatchPropertyChange],
  );

  const handleAreaChange = (_name: string, area: number | null) => {
    const diameter = tankDiameterFromArea(area);
    if (diameter !== tank.diameter) {
      onPropertyChange("diameter", diameter, tank.diameter);
    }
  };

  const handleMaxVolumeChange = (_name: string, maxVolume: number) => {
    const diameter = tankDiameterFor(
      maxVolume,
      tank.maxLevel,
      tank.minVolume,
      tank.minLevel,
    );
    if (diameter !== tank.diameter) {
      onPropertyChange("diameter", diameter, tank.diameter);
    }
  };

  const validateMaxVolume = (maxVolume: number) =>
    numericChecks.positive(maxVolume) && maxVolume > (tank.minVolume ?? 0);

  const handleMaxLevelChange = (_name: string, maxLevel: number) => {
    const diameter = tankDiameterFor(
      tank.maxVolume,
      maxLevel,
      tank.minVolume,
      tank.minLevel,
    );
    onBatchPropertyChange([
      { property: "maxLevel", value: maxLevel },
      { property: "diameter", value: diameter },
    ]);
  };

  const handleMinLevelChange = (_name: string, minLevel: number) => {
    const diameter = tankDiameterFor(
      tank.maxVolume,
      tank.maxLevel,
      tank.minVolume,
      minLevel,
    );
    onBatchPropertyChange([
      { property: "minLevel", value: minLevel },
      { property: "diameter", value: diameter },
    ]);
  };

  const handleMinVolumeChange = (_name: string, minVolume: number) => {
    const diameter = tankDiameterFor(
      tank.maxVolume,
      tank.maxLevel,
      minVolume,
      tank.minLevel,
    );
    onBatchPropertyChange([
      { property: "minVolume", value: minVolume },
      { property: "diameter", value: diameter },
    ]);
  };

  return (
    <BlockComparisonField
      hasChanged={definitionDiff.hasChanged}
      baseDisplayValue={
        definitionDiff.tooltipText ? (
          <div className="whitespace-pre-line">
            {definitionDiff.tooltipText}
          </div>
        ) : undefined
      }
    >
      <SelectRow
        name="tankDefinition"
        selected={definitionMode}
        options={definitionOptions}
        readOnly={readOnly}
        onChange={handleDefinitionModeChange}
      />
      <NestedSection className="pb-2">
        {definitionMode === "diameterBased" && (
          <>
            <QuantityRow
              name="diameter"
              value={tank.diameter}
              unit={units.tankDiameter}
              onChange={onPropertyChange}
              validate={fieldValidator("tank", "diameter")}
              readOnly={readOnly}
              commitInvalidValues
            />
            <hr className=" my-1" />
            <NumericTable
              labels={tableLabels}
              cells={[
                [
                  {
                    label: translate("maxLevel"),
                    value: tank.maxLevel,
                    isRequired: true,
                    commitInvalidValues: true,
                    validate: fieldValidator(
                      "tank",
                      "maxLevel",
                      levelValidationContext,
                    ),
                    readOnly,
                    handler: (v, isEmpty) =>
                      onPropertyChange(
                        "maxLevel",
                        isEmpty ? null : v,
                        tank.maxLevel,
                      ),
                  },
                  {
                    label: translate("maxVolume"),
                    value: tank.maxVolume,
                    readOnly: true,
                  },
                ],
                [
                  {
                    label: translate("minLevel"),
                    value: tank.minLevel,
                    validate: fieldValidator(
                      "tank",
                      "minLevel",
                      levelValidationContext,
                    ),
                    isRequired: true,
                    commitInvalidValues: true,
                    readOnly,
                    handler: (v, isEmpty) =>
                      onPropertyChange(
                        "minLevel",
                        isEmpty ? null : v,
                        tank.minLevel,
                      ),
                  },
                  {
                    label: translate("minVolume"),
                    value: tank.minVolume ?? null,
                    validate: fieldValidator("tank", "minVolume"),
                    isRequired: false,
                    commitInvalidValues: true,
                    placeholder: String(DEFAULT_MIN_VOLUME),
                    readOnly,
                    handler: (v, isEmpty) =>
                      onPropertyChange(
                        "minVolume",
                        isEmpty ? undefined : v,
                        tank.minVolume,
                      ),
                  },
                ],
              ]}
            />
          </>
        )}
        {definitionMode === "areaBased" && (
          <>
            <QuantityRow
              name="area"
              value={tank.area}
              unit={units.tankArea}
              onChange={handleAreaChange}
              readOnly={readOnly}
              validate={numericChecks.positive}
            />
            <hr className=" my-1" />
            <NumericTable
              labels={tableLabels}
              cells={[
                [
                  {
                    label: translate("maxLevel"),
                    value: tank.maxLevel,
                    isRequired: true,
                    commitInvalidValues: true,
                    validate: fieldValidator(
                      "tank",
                      "maxLevel",
                      levelValidationContext,
                    ),
                    readOnly,
                    handler: (v, isEmpty) =>
                      onPropertyChange(
                        "maxLevel",
                        isEmpty ? null : v,
                        tank.maxLevel,
                      ),
                  },
                  {
                    label: translate("maxVolume"),
                    value: tank.maxVolume,
                    readOnly: true,
                  },
                ],
                [
                  {
                    label: translate("minLevel"),
                    value: tank.minLevel,
                    validate: fieldValidator(
                      "tank",
                      "minLevel",
                      levelValidationContext,
                    ),
                    isRequired: true,
                    commitInvalidValues: true,
                    readOnly,
                    handler: (v, isEmpty) =>
                      onPropertyChange(
                        "minLevel",
                        isEmpty ? null : v,
                        tank.minLevel,
                      ),
                  },
                  {
                    label: translate("minVolume"),
                    value: tank.minVolume ?? null,
                    validate: fieldValidator("tank", "minVolume"),
                    isRequired: false,
                    commitInvalidValues: true,
                    placeholder: String(DEFAULT_MIN_VOLUME),
                    readOnly,
                    handler: (v, isEmpty) =>
                      onPropertyChange(
                        "minVolume",
                        isEmpty ? undefined : v,
                        tank.minVolume,
                      ),
                  },
                ],
              ]}
            />
          </>
        )}
        {definitionMode === "volumeBased" && (
          <NumericTable
            labels={tableLabels}
            cells={[
              [
                {
                  label: translate("maxLevel"),
                  value: tank.maxLevel,
                  isRequired: true,
                  validate: fieldValidator("tank", "maxLevel"),
                  readOnly,
                  handler: (v) => handleMaxLevelChange("maxLevel", v),
                },
                {
                  label: translate("maxVolume"),
                  value: tank.maxVolume,
                  isRequired: true,
                  validate: validateMaxVolume,
                  readOnly,
                  handler: (v) => handleMaxVolumeChange("maxVolume", v),
                },
              ],
              [
                {
                  label: translate("minLevel"),
                  value: tank.minLevel,
                  validate: fieldValidator("tank", "minLevel"),
                  isRequired: true,
                  readOnly,
                  handler: (v) => handleMinLevelChange("minLevel", v),
                },
                {
                  label: translate("minVolume"),
                  value: tank.minVolume ?? null,
                  validate: fieldValidator("tank", "minVolume"),
                  isRequired: true,
                  readOnly,
                  handler: (v) => handleMinVolumeChange("minVolume", v),
                },
              ],
            ]}
          />
        )}
        {definitionMode === "curveBased" && (
          <>
            <LibrarySelectRow
              name="volumeCurve"
              collection={curves}
              filterByType="volume"
              libraryLabel={translate("openCurvesLibrary")}
              onOpenLibrary={() =>
                showCurveLibrary({
                  source: "tank",
                  curveId: tank.volumeCurveId,
                  initialSection: "volume",
                })
              }
              selected={tank.volumeCurveId ?? null}
              onChange={handleCurveChange}
              readOnly={readOnly}
            />
            {(() => {
              if (!tank.volumeCurveId) return null;
              const curve = curves.get(tank.volumeCurveId);
              if (!curve) return null;
              const { minLevel, maxLevel, minVolume, maxVolume } =
                tankVolumeCurveRange(curve);
              return (
                <>
                  <hr className=" my-1" />
                  <NumericTable
                    labels={tableLabels}
                    cells={[
                      [
                        {
                          label: translate("maxLevel"),
                          value: maxLevel,
                          readOnly: true,
                        },
                        {
                          label: translate("maxVolume"),
                          value: maxVolume,
                          readOnly: true,
                        },
                      ],
                      [
                        {
                          label: translate("minLevel"),
                          value: minLevel,
                          readOnly: true,
                        },
                        {
                          label: translate("minVolume"),
                          value: minVolume,
                          readOnly: true,
                        },
                      ],
                    ]}
                  />
                </>
              );
            })()}
          </>
        )}
      </NestedSection>
    </BlockComparisonField>
  );
};

const ValveEditor = ({
  hydraulicModel,
  valve,
  startNode,
  endNode,
  units,
  onPropertyChange,
  onBatchPropertyChange,
  onStatusChange,
  onActiveTopologyStatusChange,
  onLabelChange,
  onControlChange,
  readonly = false,
}: {
  hydraulicModel: HydraulicModel;
  valve: Valve;
  startNode: NodeAsset | null;
  endNode: NodeAsset | null;
  units: UnitsSpec;
  onStatusChange: OnStatusChange<ValveStatus>;
  onPropertyChange: OnPropertyChange;
  onBatchPropertyChange: (changes: PropertyChange[]) => void;
  onActiveTopologyStatusChange: (
    property: string,
    newValue: boolean,
    oldValue: boolean,
  ) => void;
  onLabelChange: (newLabel: string) => string | undefined;
  onControlChange: (
    assetId: AssetId,
    control: Control | null,
    previousControl: Control | null,
  ) => void;
  readonly?: boolean;
}) => {
  const translate = useTranslate();
  const { footer } = useQuickGraph(valve.id, "valve");
  const { getComparison, getCurveComparison, isNew } =
    useAssetComparison(valve);
  const simulation = useSimulation();
  const valveSimulation = simulation?.getValve(valve.id);

  const simFlow = valveSimulation?.flow ?? null;
  const simVelocity = valveSimulation?.velocity ?? null;
  const simHeadloss = valveSimulation?.headloss ?? null;
  const statusText = translate(valveStatusLabel(valveSimulation ?? null));

  const statusOptions = useMemo(() => {
    return [
      { label: translate("valve.active"), value: "active" },
      { label: translate("valve.open"), value: "open" },
      { label: translate("valve.closed"), value: "closed" },
    ] as { label: string; value: ValveStatus }[];
  }, [translate]);

  const kindOptions = useMemo(() => {
    const options: { label: string; description: string; value: ValveKind }[] =
      valveKinds.map((kind) => {
        return {
          label: kind.toUpperCase(),
          description: `(${translate(`valve.${kind}.name`)})`,
          value: kind,
        };
      });
    if (!valveKinds.includes(valve.kind as any)) {
      options.push({
        label: valve.kind.toUpperCase(),
        description: `(${translate(`valve.${valve.kind}.name`)})`,
        value: valve.kind,
      });
    }
    return options;
  }, [translate, valve.kind]);

  const handleKindChange = (
    _name: string,
    newValue: ValveKind,
    oldValue: ValveKind,
  ) => {
    onBatchPropertyChange(valveKindChanges(newValue, oldValue));
  };

  const handleStatusChange = (
    name: string,
    newValue: ValveStatus,
    oldValue: ValveStatus,
  ) => {
    onStatusChange(newValue, oldValue);
  };

  const getSettingUnit = () => {
    if (valve.kind === "tcv") return null;
    if (["psv", "prv", "pbv"].includes(valve.kind)) return units.pressure;
    if (valve.kind === "fcv") return units.flow;
    return null;
  };

  const isPrv = valve.kind === "prv";
  const isPcv = valve.kind === "pcv";
  const isTimedControlsOn = useFeatureFlag("FLAG_VALVE_TIMED_CONTROLS");
  const canBeTimeBased = isTimedControlsOn && valve.kind !== "gpv";
  const showControls = isPrv || isPcv || canBeTimeBased;
  const valveControl = showControls
    ? getValveControl(hydraulicModel.controlsLookup, valve.id)
    : null;
  const timeBased: ValveTimeBasedConfig | undefined = canBeTimeBased
    ? {
        initialStatus: valve.initialStatus,
        initialSetting: valve.setting ?? 0,
        settingUnit: getSettingUnit(),
      }
    : undefined;
  const flowModulatingControl =
    isPrv && valveControl?.type === "flow-modulating-valve"
      ? valveControl
      : null;
  const levelOpeningControl =
    isPcv && valveControl?.type === "level-opening" ? valveControl : null;
  const isSetByControl = flowModulatingControl !== null;
  const isSettingSetByControl =
    isSetByControl || levelOpeningControl?.continuous === true;
  const tanks = useMemo(
    () =>
      isPcv
        ? [...hydraulicModel.assets.values()].filter(
            (asset): asset is Tank => asset.type === "tank",
          )
        : EMPTY_TANKS,
    [hydraulicModel.assets, isPcv],
  );
  const showTargetNode = isPrv;
  const outletNodeId = valve.connections[1] ?? null;
  const { data: tracedDownstreamNodes } = useAsyncCompute<
    [HydraulicModel, Valve],
    NodeAsset[]
  >(findDownstreamNodes, [hydraulicModel, valve], isPrv);
  const downstreamNodes = tracedDownstreamNodes ?? EMPTY_NODES;

  const flowModulatingTargetLists = useMemo((): Omit<
    FlowModulatingValveTargets,
    "isValid"
  > => {
    const nodes: NodeAsset[] = [];
    const links: LinkAsset[] = [];
    if (isPrv) {
      const outlet =
        outletNodeId === null
          ? undefined
          : hydraulicModel.assets.get(outletNodeId);
      if (outlet?.isNode) nodes.push(outlet as NodeAsset);
      nodes.push(...downstreamNodes);
      const controlNodeId = flowModulatingControl?.controlNodeId;
      if (
        controlNodeId !== undefined &&
        !nodes.some((node) => node.id === controlNodeId)
      ) {
        const controlNode = hydraulicModel.assets.get(controlNodeId);
        if (controlNode?.isNode) nodes.push(controlNode as NodeAsset);
      }
      for (const asset of hydraulicModel.assets.values()) {
        if (!asset.isNode) links.push(asset as LinkAsset);
      }
    }
    return {
      nodes,
      links,
      outletNodeId,
      units,
    };
  }, [
    hydraulicModel.assets,
    isPrv,
    downstreamNodes,
    flowModulatingControl,
    outletNodeId,
    units,
  ]);

  const isValveFieldValid = useCallback(
    (field: ValveReferenceField, value: unknown) =>
      fieldValidator("valve", field, valve, hydraulicModel)?.(value) ?? true,
    [valve, hydraulicModel],
  );
  const flowModulatingTargets = useMemo(
    () => ({ ...flowModulatingTargetLists, isValid: isValveFieldValid }),
    [flowModulatingTargetLists, isValveFieldValid],
  );
  const levelBasedTargets = useMemo(
    (): ValveLevelBasedTargets => ({
      tanks,
      outletNodeId,
      levelUnit: units.minLevel,
      isTankValid: (tankId) => isValveFieldValid("levelOpeningTank", tankId),
    }),
    [tanks, outletNodeId, units.minLevel, isValveFieldValid],
  );

  const targetNode =
    valve.targetNodeId !== undefined
      ? hydraulicModel.assets.get(valve.targetNodeId)
      : undefined;
  const targetNodeId = targetNode?.isNode ? targetNode.id : null;
  const targetNodeComparison = getComparison<AssetId | null>(
    "targetNodeId",
    targetNodeId,
  );

  const selectedTargetNodeId = isSetByControl
    ? flowModulatingControl.controlNodeId
    : targetNodeId;
  const validateTargetNode = fieldValidator(
    "valve",
    (isSetByControl
      ? "flowModulatingControlNode"
      : "targetNode") satisfies ValveReferenceField,
    valve,
    hydraulicModel,
  );

  const targetNodeOptions = useMemo((): TargetNodeOption[] => {
    if (flowModulatingControl) {
      const node = hydraulicModel.assets.get(
        flowModulatingControl.controlNodeId,
      );
      return node ? [{ value: node.id, label: node.label }] : [];
    }
    if (tracedDownstreamNodes === null) return EMPTY_TARGET_NODE_OPTIONS;
    return pickTargetNodeOptions(
      hydraulicModel.assets,
      valve,
      tracedDownstreamNodes.map((node) => node.id),
    ).map((node) => ({ value: node.id, label: node.label }));
  }, [
    flowModulatingControl,
    hydraulicModel.assets,
    tracedDownstreamNodes,
    valve,
  ]);

  const setHighlights = useSetAtom(highlightsAtom);

  const highlightTargetNodeById = useCallback(
    (nodeId: AssetId | null) => {
      const node = nodeId === null ? null : hydraulicModel.assets.get(nodeId);

      if (!node || !isNodeAsset(node)) {
        setHighlights([]);
        return;
      }
      const [lng, lat] = node.coordinates;
      const nodeType = node.feature.properties.type;
      setHighlights([
        {
          type: "marker",
          coordinates: [lng, lat],
          nodeType,
        },
      ]);
    },
    [hydraulicModel, setHighlights],
  );

  useEffect(() => () => setHighlights([]), [setHighlights]);

  const handleTargetNodeChange = (_name: string, newValue: number | null) => {
    onPropertyChange("targetNodeId", newValue ?? undefined, valve.targetNodeId);
  };

  const activeTopologyComparison = getComparison("isActive", valve.isActive);
  const hasModelAttributesChanges =
    ["kind", "setting", "initialStatus", "diameter", "minorLoss"].some(
      (p) => getComparison(p, valve.getProperty(p)).hasChanged,
    ) ||
    getCurveComparison("curveId", valve.curveId, hydraulicModel.curves)
      .hasChanged ||
    (showTargetNode && !isSetByControl && targetNodeComparison.hasChanged);

  return (
    <AssetEditorContent
      label={valve.label}
      type={translate("valve")}
      labelType="valve"
      isNew={isNew}
      onLabelChange={onLabelChange}
      footer={footer}
      readOnly={readonly}
      key={valve.id}
    >
      <SectionWrapper title={translate("connections")} section="connections">
        <TextRow name="startNode" value={startNode ? startNode.label : ""} />
        <TextRow name="endNode" value={endNode ? endNode.label : ""} />
      </SectionWrapper>
      <SectionWrapper
        title={translate("activeTopology")}
        section="activeTopology"
        hasChanged={activeTopologyComparison.hasChanged}
      >
        <SwitchRow
          name="isActive"
          label={translate("isEnabled")}
          enabled={valve.isActive}
          comparison={activeTopologyComparison}
          onChange={onActiveTopologyStatusChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("modelAttributes")}
        section="modelAttributes"
        hasChanged={hasModelAttributesChanges}
      >
        <SelectRow
          name="valveType"
          selected={valve.kind}
          options={kindOptions}
          comparison={getComparison("kind", valve.kind)}
          onChange={handleKindChange}
          readOnly={readonly}
        />
        {valve.kind !== "gpv" && (
          <QuantityRow
            name="setting"
            value={isSettingSetByControl ? null : valve.setting}
            unit={getSettingUnit()}
            placeholder={
              isSettingSetByControl
                ? translate("controls.flowModulating.setByControl")
                : undefined
            }
            comparison={
              isSettingSetByControl
                ? undefined
                : getComparison("setting", valve.setting)
            }
            onChange={isSettingSetByControl ? undefined : onPropertyChange}
            readOnly={readonly}
            disabled={isSettingSetByControl}
            commitInvalidValues
          />
        )}
        {valve.kind === "gpv" && (
          <HeadlossCurveField
            valve={valve}
            curves={hydraulicModel.curves}
            getCurveComparison={getCurveComparison}
            onChange={onPropertyChange}
            readOnly={readonly}
          />
        )}
        {isPcv && (
          <ValveCurveField
            valve={valve}
            curves={hydraulicModel.curves}
            getCurveComparison={getCurveComparison}
            onChange={onPropertyChange}
            readOnly={readonly}
          />
        )}
        {showTargetNode && (
          <SelectRow
            name="targetNode"
            selected={selectedTargetNodeId}
            options={targetNodeOptions}
            validate={validateTargetNode}
            nullable
            placeholder={endNode ? endNode.label : translate("select") + "..."}
            comparison={isSetByControl ? undefined : targetNodeComparison}
            onChange={isSetByControl ? undefined : handleTargetNodeChange}
            onHighlightChange={highlightTargetNodeById}
            readOnly={readonly}
            disabled={isSetByControl}
            clearLabel={endNode ? endNode.label : translate("select") + "..."}
          />
        )}
        <SelectRow
          name="initialStatus"
          selected={valve.initialStatus}
          options={statusOptions}
          comparison={getComparison("initialStatus", valve.initialStatus)}
          onChange={handleStatusChange}
          readOnly={readonly}
        />
        <QuantityRow
          name="diameter"
          value={valve.diameter}
          unit={units.diameter}
          comparison={getComparison("diameter", valve.diameter)}
          onChange={onPropertyChange}
          readOnly={readonly}
          validate={fieldValidator("valve", "diameter")}
          commitInvalidValues
        />
        <QuantityRow
          name="minorLoss"
          value={valve.minorLoss}
          validate={fieldValidator("valve", "minorLoss")}
          isOptional
          commitInvalidValues
          placeholder={String(DEFAULT_MINOR_LOSS)}
          unit={units.minorLoss}
          comparison={getComparison("minorLoss", valve.minorLoss)}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <CustomAttributesSection
        asset={valve}
        type="valve"
        readonly={readonly}
        onPropertyChange={onPropertyChange}
      />
      {showControls && (
        <SectionWrapper title={translate("controls.title")} section="controls">
          <ValveControlsEditor
            key={valve.id}
            valveId={valve.id}
            setting={valve.setting ?? 0}
            control={valveControl}
            flowModulating={isPrv ? flowModulatingTargets : undefined}
            levelBased={isPcv ? levelBasedTargets : undefined}
            timeBased={timeBased}
            onControlChange={(control) =>
              onControlChange(valve.id, control, valveControl)
            }
            hasRawControls={isReferencedByRawControls(
              hydraulicModel.rawControls,
              valve.id,
            )}
            readOnly={readonly}
          />
        </SectionWrapper>
      )}
      <SectionWrapper
        title={translate("simulationResults")}
        section="simulationResults"
      >
        <QuantityRow
          name="flow"
          value={simFlow}
          unit={units.flow}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="velocity"
          value={simVelocity}
          unit={units.velocity}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="headlossShort"
          value={simHeadloss}
          unit={units.headloss}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <TextRow name="status" value={statusText} />
        {valveSimulation?.waterAge != null && (
          <QuantityRow
            name="waterAge"
            value={valveSimulation.waterAge}
            unit={units.waterAge}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {valveSimulation?.waterTrace != null && (
          <QuantityRow
            name="waterTrace"
            value={valveSimulation.waterTrace}
            unit={units.waterTrace}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {valveSimulation?.chemicalConcentration != null && (
          <QuantityRow
            name="chemicalConcentration"
            value={valveSimulation.chemicalConcentration}
            unit={units.chemicalConcentration}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
      </SectionWrapper>
    </AssetEditorContent>
  );
};

const PumpEditor = ({
  pump,
  hydraulicModel,
  startNode,
  endNode,
  onStatusChange,
  onPropertyChange,
  onActiveTopologyStatusChange,
  onBatchPropertyChange,
  onLabelChange,
  onControlChange,
  units,
  readonly = false,
}: {
  pump: Pump;
  hydraulicModel: HydraulicModel;
  startNode: NodeAsset | null;
  endNode: NodeAsset | null;
  onPropertyChange: OnPropertyChange;
  onStatusChange: OnStatusChange<PumpStatus>;
  onActiveTopologyStatusChange: (
    property: string,
    newValue: boolean,
    oldValue: boolean,
  ) => void;
  onBatchPropertyChange: (changes: PropertyChange[]) => void;
  onLabelChange: (newLabel: string) => string | undefined;
  onControlChange: (
    assetId: AssetId,
    control: Control | null,
    previousControl: Control | null,
  ) => void;
  units: UnitsSpec;
  readonly?: boolean;
}) => {
  const simulationSettings = useAtomValue(simulationSettingsDerivedAtom);
  const translate = useTranslate();
  const { footer } = useQuickGraph(pump.id, "pump");
  const {
    getComparison,
    getCurveComparison,
    getPatternComparison,
    getPumpCurveComparison,
    isNew,
  } = useAssetComparison(pump);
  const simulation = useSimulation();
  const pumpSimulation = simulation?.getPump(pump.id);
  const pumpEnergy = simulation?.getPumpEnergy(pump.id) ?? null;

  const simFlow = pumpSimulation?.flow ?? null;
  const simHead = pumpSimulation?.head ?? null;
  const statusText = translate(pumpStatusLabel(pumpSimulation ?? null));

  const statusOptions = useMemo(() => {
    return pumpStatuses.map((status) => ({
      label: translate(`pump.${status}`),
      value: status,
    }));
  }, [translate]);

  const handleStatusChange = (
    name: string,
    newValue: PumpStatus,
    oldValue: PumpStatus,
  ) => {
    onStatusChange(newValue, oldValue);
  };

  const tanks = useMemo(
    () =>
      [...hydraulicModel.assets.values()].filter(
        (asset): asset is Tank => asset.type === "tank",
      ),
    [hydraulicModel.assets],
  );

  const outletNodeId = pump.connections[1] ?? null;
  const variableSpeedPumpTargetLists = useMemo(() => {
    const nodes: NodeAsset[] = [];
    const pipes: Pipe[] = [];
    const pumps: Pump[] = [];
    for (const asset of hydraulicModel.assets.values()) {
      if (asset.isNode) nodes.push(asset as NodeAsset);
      else if (asset.type === "pipe") pipes.push(asset as Pipe);
      else if (asset.type === "pump") pumps.push(asset as Pump);
    }
    return {
      nodes,
      pipes,
      pumps,
      outletNodeId,
      units,
    };
  }, [hydraulicModel.assets, outletNodeId, units]);

  const isPumpFieldValid = useCallback(
    (field: PumpReferenceField, value: unknown) =>
      fieldValidator("pump", field, pump, hydraulicModel)?.(value) ?? true,
    [pump, hydraulicModel],
  );
  const variableSpeedPumpTargets = useMemo(
    () => ({ ...variableSpeedPumpTargetLists, isValid: isPumpFieldValid }),
    [variableSpeedPumpTargetLists, isPumpFieldValid],
  );

  const pumpControl = getPumpControl(hydraulicModel.controlsLookup, pump.id);

  const controllingPump = useMemo(() => {
    const lead = hydraulicModel.controls.find(
      (c) =>
        c.type === "variable-speed-pump" &&
        c.linkId !== pump.id &&
        c.laggedPumpIds.includes(pump.id),
    );
    const leadPump = lead && hydraulicModel.assets.get(lead.linkId);
    return leadPump ? { id: leadPump.id, label: leadPump.label } : null;
  }, [hydraulicModel.controls, hydraulicModel.assets, pump.id]);

  const hasRawControls = isReferencedByRawControls(
    hydraulicModel.rawControls,
    pump.id,
  );

  const handleControlChangeForPump = (control: PumpControl | null) => {
    onControlChange(pump.id, control, pumpControl);
  };

  const activeTopologyComparison = getComparison("isActive", pump.isActive);
  const hasModelAttributesChanges =
    ["definitionType", "power", "speed", "initialStatus"].some(
      (p) => getComparison(p, pump.getProperty(p)).hasChanged,
    ) ||
    getCurveComparison(
      "curveId",
      pump.curveId ?? undefined,
      hydraulicModel.curves,
    ).hasChanged ||
    getPatternComparison(
      "speedPatternId",
      pump.speedPatternId,
      hydraulicModel.patterns,
    ).hasChanged;
  const hasEnergyChanges =
    getComparison("energyPrice", pump.energyPrice).hasChanged ||
    getCurveComparison(
      "efficiencyCurveId",
      pump.efficiencyCurveId,
      hydraulicModel.curves,
    ).hasChanged ||
    getPatternComparison(
      "energyPricePatternId",
      pump.energyPricePatternId,
      hydraulicModel.patterns,
    ).hasChanged;

  return (
    <AssetEditorContent
      label={pump.label}
      type={translate("pump")}
      labelType="pump"
      isNew={isNew}
      onLabelChange={onLabelChange}
      footer={footer}
      readOnly={readonly}
      key={pump.id}
    >
      <SectionWrapper title={translate("connections")} section="connections">
        <TextRow name="startNode" value={startNode ? startNode.label : ""} />
        <TextRow name="endNode" value={endNode ? endNode.label : ""} />
      </SectionWrapper>
      <SectionWrapper
        title={translate("activeTopology")}
        section="activeTopology"
        hasChanged={activeTopologyComparison.hasChanged}
      >
        <SwitchRow
          name="isActive"
          label={translate("isEnabled")}
          enabled={pump.isActive}
          comparison={activeTopologyComparison}
          onChange={onActiveTopologyStatusChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("modelAttributes")}
        section="modelAttributes"
        hasChanged={hasModelAttributesChanges}
      >
        <PumpDefinitionDetails
          pump={pump}
          curves={hydraulicModel.curves}
          units={units}
          onChange={onBatchPropertyChange}
          readonly={readonly}
          getComparison={getComparison}
          getPumpCurveComparison={getPumpCurveComparison}
        />

        <QuantityRow
          name="initialSpeed"
          value={pump.speed}
          validate={fieldValidator("pump", "speed")}
          isOptional
          commitInvalidValues
          placeholder={String(DEFAULT_SPEED)}
          unit={units.speed}
          comparison={getComparison("speed", pump.speed)}
          onChange={(_, newValue, oldValue) =>
            onPropertyChange("speed", newValue, oldValue)
          }
          readOnly={readonly}
        />
        <SelectRow
          name="initialStatus"
          selected={pump.initialStatus}
          options={statusOptions}
          comparison={getComparison("initialStatus", pump.initialStatus)}
          onChange={handleStatusChange}
          readOnly={readonly}
        />
      </SectionWrapper>
      <CustomAttributesSection
        asset={pump}
        type="pump"
        readonly={readonly}
        onPropertyChange={onPropertyChange}
      />
      <SectionWrapper title={translate("controls.title")} section="controls">
        <PumpControlsEditor
          key={pump.id}
          linkId={pump.id}
          initialStatus={pump.initialStatus}
          initialSpeed={pump.speed ?? 1}
          control={pumpControl}
          tanks={tanks}
          levelUnit={units.minLevel}
          onControlChange={handleControlChangeForPump}
          variableSpeedPumpTargets={variableSpeedPumpTargets}
          controllingPump={controllingPump}
          hasRawControls={hasRawControls}
          speedPattern={{
            patterns: hydraulicModel.patterns,
            speedPatternId: pump.speedPatternId,
            onChange: (speedPatternId) =>
              onPropertyChange(
                "speedPatternId",
                speedPatternId,
                pump.speedPatternId,
              ),
          }}
          readOnly={readonly}
        />
      </SectionWrapper>
      <SectionWrapper
        title={translate("energy")}
        section="energy"
        hasChanged={hasEnergyChanges}
      >
        <PumpEfficiencyCurveField
          pump={pump}
          curves={hydraulicModel.curves}
          globalEfficiency={simulationSettings.energyGlobalEfficiency}
          onChange={onPropertyChange}
          readOnly={readonly}
        />
        <QuantityRow
          name="energyPrice"
          value={pump.energyPrice}
          unit={null}
          comparison={getComparison("energyPrice", pump.energyPrice)}
          onChange={onPropertyChange}
          validate={fieldValidator("pump", "energyPrice")}
          commitInvalidValues
          isOptional
          readOnly={readonly}
          placeholder={localizeDecimal(simulationSettings.energyGlobalPrice)}
        />
        <PumpEnergyPricePatternField
          pump={pump}
          patterns={hydraulicModel.patterns}
          globalPatternId={simulationSettings.energyGlobalPatternId}
          onPropertyChange={onPropertyChange}
          readOnly={readonly}
        />
      </SectionWrapper>

      <SectionWrapper
        title={translate("simulationResults")}
        section="simulationResults"
      >
        <QuantityRow
          name="flow"
          value={simFlow}
          unit={units.flow}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="pumpHead"
          value={simHead}
          unit={units.headloss}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <TextRow name="status" value={statusText} />
        {pumpSimulation?.waterAge != null && (
          <QuantityRow
            name="waterAge"
            value={pumpSimulation.waterAge}
            unit={units.waterAge}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {pumpSimulation?.waterTrace != null && (
          <QuantityRow
            name="waterTrace"
            value={pumpSimulation.waterTrace}
            unit={units.waterTrace}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
        {pumpSimulation?.chemicalConcentration != null && (
          <QuantityRow
            name="chemicalConcentration"
            value={pumpSimulation.chemicalConcentration}
            unit={units.chemicalConcentration}
            readOnly={true}
            placeholder={translate("notAvailable")}
          />
        )}
      </SectionWrapper>
      <SectionWrapper
        title={translate("energyResults")}
        section="energyResults"
      >
        <QuantityRow
          name="utilization"
          value={pumpEnergy?.utilization ?? null}
          unit={units.efficiency}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="averageEfficiency"
          value={pumpEnergy?.averageEfficiency ?? null}
          unit={units.efficiency}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="averageKwPerFlowUnit"
          value={pumpEnergy?.averageKwPerFlowUnit ?? null}
          unit={units.averageKwPerFlowUnit}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="averageKw"
          value={pumpEnergy?.averageKw ?? null}
          unit={units.power}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="peakKw"
          value={pumpEnergy?.peakKw ?? null}
          unit={units.power}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="averageCostPerDay"
          value={pumpEnergy?.averageCostPerDay ?? null}
          unit={null}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
        <QuantityRow
          name="demandCharge"
          value={pumpEnergy?.demandCharge ?? null}
          unit={null}
          readOnly={true}
          placeholder={translate("notAvailable")}
        />
      </SectionWrapper>
    </AssetEditorContent>
  );
};

const pipeStatusLabel = (sim: Pick<PipeSimulation, "status"> | null) => {
  if (!sim) return "notAvailable";
  return "pipe." + sim.status;
};

const pumpStatusLabel = (
  sim: {
    status: PumpSimulation["status"] | null;
    statusWarning: PumpSimulation["statusWarning"];
  } | null,
) => {
  if (!sim || sim.status === null) return "notAvailable";
  if (sim.statusWarning) {
    return `pump.${sim.status}.${sim.statusWarning}`;
  }
  return "pump." + sim.status;
};

export const valveStatusLabel = (
  sim: {
    status: ValveSimulation["status"] | null;
    statusWarning: ValveSimulation["statusWarning"];
  } | null,
) => {
  if (!sim || sim.status === null) return "notAvailable";
  if (sim.statusWarning) {
    return `valve.${sim.status}.${sim.statusWarning}`;
  }
  return "valve." + sim.status;
};

const PumpEfficiencyCurveField = ({
  pump,
  curves,
  globalEfficiency,
  onChange,
  readOnly = false,
}: {
  pump: Pump;
  curves: Curves;
  globalEfficiency: number;
  onChange: OnPropertyChange;
  readOnly?: boolean;
}) => {
  const translate = useTranslate();
  const showPumpLibrary = useShowPumpLibrary();
  const { getCurveComparison } = useAssetComparison(pump);

  const curveComparison = getCurveComparison(
    "efficiencyCurveId",
    pump.efficiencyCurveId,
    curves,
  );

  const baseDisplayValue = useMemo(() => {
    if (!curveComparison.hasChanged) return undefined;
    const baseCurve = curveComparison.baseValue;
    const curveName = translate("efficiencyCurve");
    const lines: string[] = [];

    if (baseCurve) {
      lines.push(`${curveName}: ${baseCurve.label}`);
      if (baseCurve.id === pump.efficiencyCurveId) {
        lines.push(translate("curvePointsDiffer"));
      }
    } else {
      lines.push(`${curveName}: (${translate("none").toLocaleLowerCase()})`);
    }

    return <div className="whitespace-pre-line">{lines.join("\n")}</div>;
  }, [curveComparison, pump.efficiencyCurveId, translate]);

  const handleOnChange = useCallback(
    (_name: string, newValue: CurveId | null, _oldValue: CurveId | null) => {
      const efficiencyCurveId = newValue === null ? undefined : newValue;
      if (pump.efficiencyCurveId !== efficiencyCurveId)
        onChange(
          "efficiencyCurveId",
          efficiencyCurveId,
          pump.efficiencyCurveId,
        );
    },
    [onChange, pump.efficiencyCurveId],
  );

  return (
    <BlockComparisonField
      hasChanged={curveComparison.hasChanged}
      baseDisplayValue={baseDisplayValue}
    >
      <LibrarySelectRow
        name="efficiencyCurve"
        collection={curves}
        filterByType="efficiency"
        libraryLabel={translate("openPumpLibrary")}
        onOpenLibrary={() =>
          showPumpLibrary({
            source: "pump",
            curveId: pump.efficiencyCurveId,
            initialSection: "efficiency",
          })
        }
        selected={pump.efficiencyCurveId ?? null}
        emptyOptionLabel={translate(
          "constantPercent",
          localizeDecimal(globalEfficiency),
        )}
        onChange={handleOnChange}
        readOnly={readOnly}
      />
    </BlockComparisonField>
  );
};

const ChemicalSourceEditor = ({
  node,
  patterns,
  onPropertyChange,
  onBatchPropertyChange,
  unit,
  readOnly = false,
}: {
  node: NodeAsset;
  patterns: Patterns;
  onPropertyChange: OnPropertyChange;
  onBatchPropertyChange: (changes: PropertyChange[]) => void;
  unit: Unit;
  readOnly?: boolean;
}) => {
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const showPatternsLibrary = useShowPatternsLibrary();
  const { getComparison, getPatternComparison } = useAssetComparison(node);
  const typedNode = node as Junction | Tank | Reservoir;

  const strengthUnit =
    typedNode.chemicalSourceType === "mass"
      ? `${translateUnit(unit)}/min`
      : translateUnit(unit);

  const sourceTypeOptions = useMemo(
    () =>
      chemicalSourceTypes.map((t) => ({
        label: translate(`source.${t}`),
        value: t,
      })),
    [translate],
  );

  const typeComparison = getComparison(
    "chemicalSourceType",
    node.chemicalSourceType,
  );
  const strengthComparison = getComparison(
    "chemicalSourceStrength",
    node.chemicalSourceStrength,
  );
  const patternComparison = getPatternComparison(
    "chemicalSourcePatternId",
    node.chemicalSourcePatternId,
    patterns,
  );

  const hasChanged =
    typeComparison.hasChanged ||
    strengthComparison.hasChanged ||
    patternComparison.hasChanged;

  const baseDisplayValue = useMemo(() => {
    if (!hasChanged) return [] as string[];
    const lines: string[] = [];

    if (typeComparison.hasChanged) {
      const baseType = typeComparison.baseValue as
        | ChemicalSourceType
        | undefined;
      const baseLabel = baseType
        ? translate(`source.${baseType}`)
        : `(${translate("none").toLocaleLowerCase()})`;
      lines.push(`${translate("chemicalSourceType")}: ${baseLabel}`);
      if (!baseType) return lines;
    }

    const baseStrength = strengthComparison.baseValue;
    lines.push(
      `${translate("chemicalSourceStrength")}: ${baseStrength ?? `(${translate("none").toLocaleLowerCase()})`}`,
    );

    const basePattern = patternComparison.baseValue;
    const patternName = translate("chemicalSourcePattern");
    if (basePattern) {
      lines.push(`${patternName}: ${basePattern.label}`);
      if (basePattern.id === node.chemicalSourcePatternId) {
        lines.push(translate("multipliersDiffer"));
      }
    } else {
      lines.push(`${patternName}: (${translate("none").toLocaleLowerCase()})`);
    }

    return lines;
  }, [
    hasChanged,
    typeComparison,
    strengthComparison,
    patternComparison,
    node.chemicalSourcePatternId,
    translate,
  ]);

  const handlePatternChange = useCallback(
    (_: string, newValue: PatternId | null, oldValue: PatternId | null) => {
      onPropertyChange(
        "chemicalSourcePatternId",
        newValue === null ? undefined : newValue,
        oldValue || undefined,
      );
    },
    [onPropertyChange],
  );

  return (
    <BlockComparisonField
      hasChanged={hasChanged}
      baseDisplayValue={
        <div className="whitespace-pre-line">{baseDisplayValue.join("\n")}</div>
      }
    >
      <SelectRow
        name="chemicalSourceType"
        selected={typedNode.chemicalSourceType ?? null}
        options={sourceTypeOptions}
        nullable={true}
        placeholder={translate("none")}
        clearLabel={translate("none")}
        onChange={(_name, value) => {
          onBatchPropertyChange(
            chemicalSourceTypeChanges(
              value === null ? null : (value as ChemicalSourceType),
            ),
          );
        }}
        readOnly={readOnly}
      />
      {typedNode.chemicalSourceType && (
        <NestedSection>
          <QuantityRow
            name="chemicalSourceStrength"
            displayName={`${translate("chemicalSourceStrength")} (${strengthUnit})`}
            value={typedNode.chemicalSourceStrength}
            unit={null}
            onChange={onPropertyChange}
            validate={fieldValidator(node.type, "chemicalSourceStrength")}
            commitInvalidValues
            isOptional
            placeholder={localizeDecimal(0)}
            readOnly={readOnly}
          />
          <LibrarySelectRow
            name="chemicalSourcePattern"
            collection={patterns}
            filterByType="qualitySourceStrength"
            libraryLabel={translate("openPatternsLibrary")}
            onOpenLibrary={() =>
              showPatternsLibrary({
                source: "quality",
                initialPatternId: node.chemicalSourcePatternId,
                initialSection: "qualitySourceStrength",
              })
            }
            selected={node.chemicalSourcePatternId ?? null}
            emptyOptionLabel={translate("none")}
            placeholder={translate("none")}
            onChange={handlePatternChange}
            readOnly={readOnly}
          />
        </NestedSection>
      )}
    </BlockComparisonField>
  );
};

const PumpEnergyPricePatternField = ({
  pump,
  patterns,
  globalPatternId,
  onPropertyChange,
  readOnly = false,
}: {
  pump: Pump;
  patterns: Patterns;
  globalPatternId: PatternId | null;
  onPropertyChange: OnPropertyChange;
  readOnly?: boolean;
}) => {
  const translate = useTranslate();
  const showPatternsLibrary = useShowPatternsLibrary();
  const { getPatternComparison } = useAssetComparison(pump);

  const patternComparison = getPatternComparison(
    "energyPricePatternId",
    pump.energyPricePatternId,
    patterns,
  );

  const baseDisplayValue = useMemo(() => {
    if (!patternComparison.hasChanged) return undefined;
    const basePattern = patternComparison.baseValue;
    const patternName = translate("energyPricePattern");
    const lines: string[] = [];

    if (basePattern) {
      lines.push(`${patternName}: ${basePattern.label}`);
      if (basePattern.id === pump.energyPricePatternId) {
        lines.push(translate("multipliersDiffer"));
      }
    } else {
      lines.push(`${patternName}: (${translate("none").toLocaleLowerCase()})`);
    }

    return <div className="whitespace-pre-line">{lines.join("\n")}</div>;
  }, [patternComparison, pump.energyPricePatternId, translate]);

  const placeholder = useMemo(() => {
    if (globalPatternId !== null) {
      const globalPattern = patterns.get(globalPatternId);
      if (globalPattern) return globalPattern.label;
    }
    return translate("constant");
  }, [globalPatternId, patterns, translate]);

  const handleChange = useCallback(
    (_: string, newValue: PatternId | null, oldValue: PatternId | null) => {
      onPropertyChange(
        "energyPricePatternId",
        newValue === null ? undefined : newValue,
        oldValue || undefined,
      );
    },
    [onPropertyChange],
  );

  return (
    <BlockComparisonField
      hasChanged={patternComparison.hasChanged}
      baseDisplayValue={baseDisplayValue}
    >
      <LibrarySelectRow
        name="energyPricePattern"
        collection={patterns}
        filterByType="energyPrice"
        libraryLabel={translate("openPatternsLibrary")}
        onOpenLibrary={() =>
          showPatternsLibrary({
            source: "pump",
            initialPatternId: pump.energyPricePatternId,
            initialSection: "energyPrice",
          })
        }
        selected={pump.energyPricePatternId ?? null}
        emptyOptionLabel={placeholder}
        placeholder={placeholder}
        excludeId={globalPatternId ?? undefined}
        onChange={handleChange}
        readOnly={readOnly}
      />
    </BlockComparisonField>
  );
};

const ReservoirHeadField = ({
  reservoir,
  patterns,
  onPropertyChange,
  units,
  readOnly = false,
}: {
  reservoir: Reservoir;
  patterns: Patterns;
  onPropertyChange: OnPropertyChange;
  units: UnitsSpec;
  readOnly?: boolean;
}) => {
  const showPatternsLibrary = useShowPatternsLibrary();
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const { getComparison, getPatternComparison } = useAssetComparison(reservoir);

  const averageHead = useMemo(
    () => calculateAverageHead(reservoir, patterns),
    [reservoir, patterns],
  );

  const handleHeadPatternChange = useCallback(
    (_: string, newValue: number | null, oldValue: number | null) => {
      if (newValue === oldValue) return;
      const patternId = newValue === null ? undefined : newValue;
      if (!patternId && !oldValue) return;
      onPropertyChange("headPatternId", patternId, reservoir.headPatternId);
    },
    [onPropertyChange, reservoir.headPatternId],
  );

  const headComparison = getComparison("head", reservoir.head);
  const patternComparison = getPatternComparison(
    "headPatternId",
    reservoir.headPatternId,
    patterns,
  );
  const hasChanged = headComparison.hasChanged || patternComparison.hasChanged;

  const headUnit = units.head;

  const baseDisplayValue = useMemo(() => {
    if (!hasChanged) return undefined;

    const baseHead = headComparison.hasChanged
      ? (headComparison.baseValue as number | null)
      : reservoir.head;

    const baseMultipliers = patternComparison.hasChanged
      ? patternComparison.baseValue?.multipliers
      : reservoir.headPatternId
        ? patterns.get(reservoir.headPatternId)?.multipliers
        : undefined;

    const avgMultiplier =
      baseMultipliers && baseMultipliers.length > 0
        ? baseMultipliers.reduce((sum, m) => sum + m, 0) /
          baseMultipliers.length
        : 1;

    const unitLabel = translateUnit(headUnit);
    const noneLabel = translate("none");
    // A null base head is shown as "None" rather than coerced to a number.
    const formattedAvgHead =
      baseHead != null ? localizeDecimal(baseHead * avgMultiplier) : noneLabel;
    const formattedHead =
      baseHead != null ? localizeDecimal(baseHead) : noneLabel;

    const basePattern = patternComparison.baseValue;
    const multipliersDiffer =
      patternComparison.hasChanged &&
      basePattern != null &&
      basePattern.id === reservoir.headPatternId;

    return (
      <div className="whitespace-pre-line">
        {`${translate("headAverage")} (${unitLabel}): ${formattedAvgHead}`}
        {headComparison.hasChanged &&
          `\n${translate("head")} (${unitLabel}): ${formattedHead}`}
        {patternComparison.hasChanged && basePattern
          ? `\n${translate("headPattern")}: ${basePattern.label}`
          : `\n${translate("headPattern")}: ${translate("constant")}`}
        {multipliersDiffer && `\n${translate("multipliersDiffer")}`}
      </div>
    );
  }, [
    hasChanged,
    headComparison,
    patternComparison,
    patterns,
    reservoir.head,
    reservoir.headPatternId,
    headUnit,
    translate,
    translateUnit,
  ]);

  const selectedPatternId = reservoir.headPatternId ?? null;

  return (
    <BlockComparisonField
      hasChanged={hasChanged}
      baseDisplayValue={baseDisplayValue}
    >
      <div className="flex flex-col gap-1">
        <QuantityRow
          name="head"
          value={reservoir.head}
          unit={headUnit}
          onChange={onPropertyChange}
          readOnly={readOnly}
          commitInvalidValues
        />

        <LibrarySelectRow
          name="headPattern"
          collection={patterns}
          filterByType="reservoirHead"
          libraryLabel={translate("openPatternsLibrary")}
          onOpenLibrary={() =>
            showPatternsLibrary({
              source: "reservoir",
              initialPatternId: reservoir.headPatternId,
              initialSection: "reservoirHead",
            })
          }
          selected={selectedPatternId}
          emptyOptionLabel={translate("constant")}
          onChange={handleHeadPatternChange}
          readOnly={readOnly}
        />
        {!!selectedPatternId && (
          <QuantityRow
            name="headAverage"
            value={averageHead}
            unit={headUnit}
            readOnly={true}
          />
        )}
      </div>
    </BlockComparisonField>
  );
};

const HeadlossCurveField = ({
  valve,
  curves,
  getCurveComparison,
  onChange,
  readOnly = false,
}: {
  valve: Valve;
  curves: Curves;
  getCurveComparison: (
    propertyName: string,
    currentCurveId: CurveId | undefined,
    currentCurves: Curves,
  ) => PropertyComparison<ICurve>;
  onChange: OnPropertyChange;
  readOnly?: boolean;
}) => {
  const translate = useTranslate();
  const showCurveLibrary = useShowCurveLibrary();

  const curveComparison = getCurveComparison("curveId", valve.curveId, curves);

  const baseDisplayValue = useMemo(() => {
    if (!curveComparison.hasChanged) return undefined;
    const baseCurve = curveComparison.baseValue;
    const curveName = translate("headlossCurve");
    const lines: string[] = [];

    if (baseCurve) {
      lines.push(`${curveName}: ${baseCurve.label}`);
      if (baseCurve.id === valve.curveId) {
        lines.push(translate("curvePointsDiffer"));
      }
    } else {
      lines.push(`${curveName}: (${translate("none").toLocaleLowerCase()})`);
    }

    return <div className="whitespace-pre-line">{lines.join("\n")}</div>;
  }, [curveComparison, valve.curveId, translate]);

  const selectedCurveId = useMemo(() => {
    if (!valve.curveId) return null;
    const curve = curves.get(valve.curveId);
    if (!curve || curve.type !== "headloss") return null;
    return valve.curveId;
  }, [valve.curveId, curves]);

  const handleOnChange = useCallback(
    (_name: string, newValue: CurveId | null, oldValue: CurveId | null) => {
      if (newValue === null) return;
      onChange("curveId", newValue, oldValue || undefined);
    },
    [onChange],
  );

  return (
    <BlockComparisonField
      hasChanged={curveComparison.hasChanged}
      baseDisplayValue={baseDisplayValue}
    >
      <LibrarySelectRow
        name="headlossCurve"
        collection={curves}
        filterByType="headloss"
        libraryLabel={translate("openCurvesLibrary")}
        onOpenLibrary={() =>
          showCurveLibrary({
            source: "valve",
            curveId: valve.curveId,
            initialSection: "headloss",
          })
        }
        selected={selectedCurveId}
        onChange={handleOnChange}
        readOnly={readOnly}
      />
    </BlockComparisonField>
  );
};

const ValveCurveField = ({
  valve,
  curves,
  getCurveComparison,
  onChange,
  readOnly = false,
}: {
  valve: Valve;
  curves: Curves;
  getCurveComparison: (
    propertyName: string,
    currentCurveId: CurveId | undefined,
    currentCurves: Curves,
  ) => PropertyComparison<ICurve>;
  onChange: OnPropertyChange;
  readOnly?: boolean;
}) => {
  const translate = useTranslate();
  const showCurveLibrary = useShowCurveLibrary();

  const curveComparison = getCurveComparison("curveId", valve.curveId, curves);

  const baseDisplayValue = useMemo(() => {
    if (!curveComparison.hasChanged) return undefined;
    const baseCurve = curveComparison.baseValue;
    const curveName = translate("valveCurve");
    const lines: string[] = [];

    if (baseCurve) {
      lines.push(`${curveName}: ${baseCurve.label}`);
      if (baseCurve.id === valve.curveId) {
        lines.push(translate("curvePointsDiffer"));
      }
    } else {
      lines.push(`${curveName}: (${translate("none").toLocaleLowerCase()})`);
    }

    return <div className="whitespace-pre-line">{lines.join("\n")}</div>;
  }, [curveComparison, valve.curveId, translate]);

  const selectedCurveId = useMemo(() => {
    if (!valve.curveId) return null;
    const curve = curves.get(valve.curveId);
    if (!curve || curve.type !== "valve") return null;
    return valve.curveId;
  }, [valve.curveId, curves]);

  const handleOnChange = useCallback(
    (_name: string, newValue: CurveId | null, oldValue: CurveId | null) => {
      onChange(
        "curveId",
        newValue === null ? undefined : newValue,
        oldValue || undefined,
      );
    },
    [onChange],
  );

  return (
    <BlockComparisonField
      hasChanged={curveComparison.hasChanged}
      baseDisplayValue={baseDisplayValue}
    >
      <LibrarySelectRow
        name="valveCurve"
        collection={curves}
        filterByType="valve"
        libraryLabel={translate("openCurvesLibrary")}
        onOpenLibrary={() =>
          showCurveLibrary({
            source: "valve",
            curveId: valve.curveId,
            initialSection: "valve",
          })
        }
        selected={selectedCurveId}
        emptyOptionLabel={translate("none")}
        onChange={handleOnChange}
        readOnly={readOnly}
      />
    </BlockComparisonField>
  );
};

const isReferencedByRawControls = (
  rawControls: RawControls,
  assetId: AssetId,
): boolean =>
  rawControls.simple.some((control) =>
    control.assetReferences.some((ref) => ref.assetId === assetId),
  ) ||
  rawControls.rules.some((rule) =>
    rule.assetReferences.some((ref) => ref.assetId === assetId),
  );

function getCustomerPointsPattern(
  customerPoints: CustomerPoint[],
  demands: Demands,
  patterns: Patterns,
  demandAdjustment: DemandAdjustment | undefined,
) {
  const firstCustomerPointWithDemand = customerPoints.find(
    (customerPoint) =>
      getCustomerPointDemands(demands, customerPoint.id).length > 0,
  );
  if (!firstCustomerPointWithDemand) return;
  const patternId = firstAdjustedPatternId(
    getCustomerPointDemands(demands, firstCustomerPointWithDemand.id),
    demandAdjustment,
    patterns,
  );
  if (!patternId) return;
  const pattern = patterns.get(patternId);
  if (!pattern) return;
  return {
    value: patternId,
    label: pattern.label,
  };
}
