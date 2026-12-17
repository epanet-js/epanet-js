import { useCallback, useEffect, useMemo, useState } from "react";
import { useAtomValue } from "jotai";
import { Maybe } from "purify-ts/Maybe";
import { projectSettingsAtom } from "src/state/project-settings";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { modelFactoriesAtom } from "src/state/model-factories";
import { selectionAtom } from "src/state/selection";
import { USelection } from "src/selection";
import type { PropertyComparison } from "src/hooks/use-asset-comparison";
import { useCustomerPointComparison } from "src/hooks/use-customer-point-comparison";
import { useCustomerPointActions } from "src/components/context-actions/customer-point-actions";
import { Action } from "src/components/action-button";
import { ActionsBar } from "src/components/actions-bar";
import { SectionList } from "src/components/form/fields";
import {
  DemandsSectionTitle,
  SectionWrapper,
} from "./asset-panel/ui-components";
import { useZoomTo } from "src/hooks/use-zoom-to";
import { ZoomToIcon } from "src/icons";
import { BBox } from "src/types";
import { TextRow, QuantityRow } from "./asset-panel/ui-components";
import {
  DemandCategoriesEditor,
  ResolvedDemandCategories,
  differsFromAny,
  useAverageDemandComparison,
  useDemandsReferences,
} from "./asset-panel/demands-editor";
import { useActiveDemandAdjustment } from "src/hooks/use-active-demand-adjustment";
import { CustomerPointCustomAttributesSection } from "./customer-point-custom-attributes-section";
import { EditableTextField } from "src/components/form/editable-text-field";
import { useIsEditionBlocked } from "src/hooks/use-is-edition-blocked";
import { useLabelMaxLength } from "src/hooks/use-label-max-length";
import { useTranslate } from "src/hooks/use-translate";
import { useUserTracking } from "src/infra/user-tracking";
import { useModelTransaction } from "src/hooks/persistence/use-model-transaction";
import {
  getCustomerPointDemands,
  calculateAverageDemand,
  Demand,
  resolveDemands,
  LabelManager,
} from "@epanet-js/hydraulic-model";
import {
  changeDemandAssignment,
  changeCustomerPointLabel,
} from "@epanet-js/hydraulic-model-operations";
import { convertTo } from "@epanet-js/quantity";

export function CustomerPointPanel() {
  const selection = useAtomValue(selectionAtom);
  const { labelManager } = useAtomValue(modelFactoriesAtom);
  const translate = useTranslate();
  const labelMaxLength = useLabelMaxLength();
  const userTracking = useUserTracking();
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const { transact } = useModelTransaction();
  const zoomTo = useZoomTo();
  const { units } = useAtomValue(projectSettingsAtom);
  const isEditionBlocked = useIsEditionBlocked();
  const selectedCustomerPointId = USelection.singleCustomerPointId(selection);
  const customerPoint =
    selectedCustomerPointId !== null
      ? hydraulicModel.customerPoints.get(selectedCustomerPointId)
      : undefined;

  const customerPointId = customerPoint?.id;
  useEffect(() => {
    if (customerPointId != null) {
      userTracking.capture({ name: "customerPointPanel.opened" });
    }
  }, [customerPointId, userTracking]);

  const actions = useCustomerPointActions(customerPoint, "root");

  const flowUnit = units.customerDemand;
  const perDayUnit = units.customerDemandPerDay;

  const storedDemands = useMemo(
    () =>
      customerPoint
        ? getCustomerPointDemands(hydraulicModel.demands, customerPoint.id)
        : [],
    [customerPoint, hydraulicModel.demands],
  );

  const demandsInPerDay = useMemo(
    () =>
      storedDemands.map((d) => ({
        ...d,
        baseDemand: convertTo(
          { value: d.baseDemand, unit: flowUnit },
          perDayUnit,
        ),
      })),
    [storedDemands, flowUnit, perDayUnit],
  );

  const { isNew, getDemandComparison, getDemandsComparison } =
    useCustomerPointComparison(customerPoint?.id);

  const demandAdjustment = useActiveDemandAdjustment();
  const averageDemandComparison = useAverageDemandComparison();
  const baseAverageDemand = useMemo(
    () => calculateAverageDemand(storedDemands, hydraulicModel.patterns),
    [storedDemands, hydraulicModel.patterns],
  );
  const resolvedDemands = useMemo(
    () =>
      resolveDemands(storedDemands, demandAdjustment, hydraulicModel.patterns),
    [storedDemands, demandAdjustment, hydraulicModel.patterns],
  );
  const averageDemand = useMemo(
    () =>
      demandAdjustment
        ? calculateAverageDemand(resolvedDemands, hydraulicModel.patterns)
        : baseAverageDemand,
    [
      demandAdjustment,
      resolvedDemands,
      hydraulicModel.patterns,
      baseAverageDemand,
    ],
  );

  const averageDemandInPerDay = useMemo(
    () => convertTo({ value: averageDemand, unit: flowUnit }, perDayUnit),
    [averageDemand, flowUnit, perDayUnit],
  );

  const demandComparisonRaw = getDemandComparison(averageDemand);
  const demandComparison: PropertyComparison<number> = {
    hasChanged: demandComparisonRaw.hasChanged,
    baseValue:
      demandComparisonRaw.baseValue === undefined
        ? undefined
        : convertTo(
            { value: demandComparisonRaw.baseValue, unit: flowUnit },
            perDayUnit,
          ),
  };
  const demandsComparison = getDemandsComparison(resolvedDemands);
  const demandsReferences = useDemandsReferences({
    demands: demandsInPerDay,
    patterns: hydraulicModel.patterns,
    demandAdjustment,
    mainComparison: {
      hasChanged: demandsComparison.hasChanged,
      baseValue: demandsComparison.baseValue?.map((d) => ({
        ...d,
        baseDemand: convertTo(
          { value: d.baseDemand, unit: flowUnit },
          perDayUnit,
        ),
      })),
    },
  });
  const resolvedDemandComparison = averageDemandComparison(
    demandComparison,
    convertTo({ value: baseAverageDemand, unit: flowUnit }, perDayUnit),
    averageDemandInPerDay,
    demandAdjustment !== undefined,
  );

  const handleDemandsChange = useCallback(
    (newDemandsInPerDay: Demand[]) => {
      if (!customerPoint) return;
      const oldCount = getCustomerPointDemands(
        hydraulicModel.demands,
        customerPoint.id,
      ).length;
      const newDemands = newDemandsInPerDay.map((d) => ({
        ...d,
        baseDemand: convertTo(
          { value: d.baseDemand, unit: perDayUnit },
          flowUnit,
        ),
      }));
      const assignments = [
        { customerPointId: customerPoint.id, demands: newDemands },
      ];
      transact(() => changeDemandAssignment(hydraulicModel, assignments));
      userTracking.capture({
        name: "customerPointDemands.edited",
        oldCount,
        newCount: newDemands.length,
      });
    },
    [
      customerPoint,
      hydraulicModel,
      perDayUnit,
      flowUnit,
      transact,
      userTracking,
    ],
  );

  const [labelError, setLabelError] = useState<string | null>(null);

  const handleLabelChange = useCallback(
    (newLabel: string): boolean => {
      if (!customerPoint) return false;
      const oldLabel = customerPoint.label;
      if (newLabel === oldLabel) {
        setLabelError(null);
        return false;
      }

      const isAvailable = labelManager.isLabelAvailable(
        newLabel,
        "customerPoint",
        customerPoint.id,
      );
      if (!isAvailable) {
        setLabelError(translate("labelDuplicate"));
        userTracking.capture({
          name: "customerPointActions.labelDuplicate",
          newLabel,
        });
        return true;
      }

      const data = { customerPointId: customerPoint.id, newLabel };
      transact(() => changeCustomerPointLabel(hydraulicModel, data));
      userTracking.capture({
        name: "customerPointActions.labelChanged",
        oldLabel,
        newLabel,
      });
      setLabelError(null);
      return false;
    },
    [
      customerPoint,
      hydraulicModel,
      labelManager,
      transact,
      translate,
      userTracking,
    ],
  );

  const clearLabelError = useCallback(() => {
    setLabelError(null);
  }, []);

  if (!customerPoint) return null;

  const connection = customerPoint.connection;
  const pipe = connection ? hydraulicModel.assets.get(connection.pipeId) : null;
  const junction = connection
    ? hydraulicModel.assets.get(connection.junctionId)
    : null;

  const zoomToAction: Action = {
    icon: <ZoomToIcon />,
    applicable: true,
    priority: 2,
    label: translate("zoomTo"),
    onSelect: function doZoomTo() {
      const [lng, lat] = customerPoint.coordinates;
      userTracking.capture({ name: "customerPointPanel.zoomTo" });
      return Promise.resolve(zoomTo(Maybe.of([lng, lat, lng, lat] as BBox)));
    },
  };

  return (
    <div className="flex flex-col grow overflow-hidden">
      <div className="px-3 pt-4 pb-3 relative">
        {isNew && (
          <div className="absolute left-0 top-0 bottom-0 w-1 bg-accent rounded-full" />
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <EditableTextField
              label={customerPoint.label}
              value={customerPoint.label}
              onChangeValue={handleLabelChange}
              onReset={clearLabelError}
              onDirty={clearLabelError}
              hasError={!!labelError}
              sanitize={(raw) =>
                LabelManager.sanitizeLabel(raw, "customerPoint", labelMaxLength)
              }
              styleOptions={{
                padding: "sm",
                ghostBorder: true,
                fontWeight: "semibold",
                textSize: "sm",
              }}
            />
          </div>
          <ActionsBar actions={[zoomToAction, ...actions]} className="h-8" />
        </div>
        {labelError && (
          <span className="text-size-small text-warning block mt-1 pl-1">
            {labelError}
          </span>
        )}
        <span className="text-size-base text-subtle pl-1">
          {translate("customer")}
        </span>
      </div>
      <SectionList padding={3} overflow={true}>
        {connection && (
          <SectionWrapper
            title={translate("connections")}
            section="connections"
          >
            <TextRow name="pipe" value={pipe ? pipe.label : ""} />
            <TextRow name="junction" value={junction ? junction.label : ""} />
          </SectionWrapper>
        )}
        <SectionWrapper
          title={<DemandsSectionTitle demandAdjustment={demandAdjustment} />}
          section="demands"
          hasChanged={
            differsFromAny(demandsReferences) ||
            resolvedDemandComparison.hasChanged
          }
        >
          {demandAdjustment ? (
            <ResolvedDemandCategories
              demands={demandsInPerDay}
              patterns={hydraulicModel.patterns}
              adjustment={demandAdjustment}
              references={demandsReferences}
            />
          ) : (
            <DemandCategoriesEditor
              demands={demandsInPerDay}
              patterns={hydraulicModel.patterns}
              onDemandsChange={handleDemandsChange}
              references={demandsReferences}
            />
          )}
          <QuantityRow
            name="customerDemand"
            value={averageDemandInPerDay}
            unit={perDayUnit}
            comparison={resolvedDemandComparison}
            readOnly={true}
          />
        </SectionWrapper>
        <CustomerPointCustomAttributesSection
          customerPoint={customerPoint}
          readOnly={isEditionBlocked}
        />
      </SectionList>
    </div>
  );
}
