import { useEffect, useMemo } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Selector } from "@epanet-js/ui-kit";
import type { HydraulicModel, NodeAsset } from "src/hydraulic-model";
import type { ScriptTargets, ScriptTargetType } from "src/lib/scripting";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { highlightsAtom, type Highlight } from "src/state/highlights";
import { selectionAtom } from "src/state/selection";
import {
  countOf,
  describeTargets,
  describeTypes,
  labelOfSingle,
  matchingTargets,
  singleTargetFrom,
  singleTargetKey,
  singleTargetOptions,
  targetsIn,
} from "./parameter-assets";
import type { AssetsParameter } from "./use-script-parameters";

const CHOSEN = "chosen";

type AssetsInputProps = {
  parameter: AssetsParameter;
  value: ScriptTargets | null;
  describedBy: string | undefined;
  onChange: (value: ScriptTargets | null) => void;
};

export const AssetsInput = ({
  parameter: { label, types, optional },
  value,
  describedBy,
  onChange,
}: AssetsInputProps) => {
  const model = useAtomValue(stagingModelDerivedAtom);
  const selected = useSelectedTargets(types, model);
  const summary = useMemo(
    () => value && describeTargets(value, model),
    [value, model],
  );

  return (
    <Selector<string>
      ariaLabel={`Value for: ${label}`}
      ariaDescribedBy={describedBy}
      options={summary ? [{ value: CHOSEN, label: summary }] : []}
      selected={summary ? CHOSEN : null}
      nullable
      placeholder={optional ? "Optional" : "Select..."}
      clearLabel="None"
      actions={[
        {
          label: selected
            ? `Use selection (${describeTargets(selected, model)})`
            : `Use selection (no ${describeTypes(types)} selected)`,
          disabled: !selected,
          onSelect: () => onChange(selected),
        },
      ]}
      onChange={(chosen) => {
        if (chosen === null) onChange(null);
      }}
      styleOptions={{ variant: describedBy ? "warning" : "default" }}
    />
  );
};

export const AssetInput = ({
  parameter: { label, types, optional },
  value,
  describedBy,
  onChange,
}: AssetsInputProps) => {
  const model = useAtomValue(stagingModelDerivedAtom);
  const options = useMemo(
    () => singleTargetOptions(types, model),
    [types, model],
  );
  const highlightTarget = useTargetHighlight(model);
  const selected = useSelectedTargets(types, model);
  const isSingle = selected !== null && countOf(selected) === 1;

  return (
    <Selector<string>
      ariaLabel={`Value for: ${label}`}
      ariaDescribedBy={describedBy}
      options={options}
      selected={value && singleTargetKey(value)}
      nullable
      placeholder={optional ? "Optional" : "Select..."}
      clearLabel={optional ? "None" : undefined}
      actions={[
        {
          label: selected
            ? `Use selection (${isSingle ? labelOfSingle(selected, model) : `${describeTargets(selected, model)} selected`})`
            : `Use selection (no ${describeTypes(types)} selected)`,
          disabled: !isSingle,
          onSelect: () => onChange(selected),
        },
      ]}
      onChange={(key) => onChange(key === null ? null : singleTargetFrom(key))}
      onActiveOptionChange={highlightTarget}
      styleOptions={{ variant: describedBy ? "warning" : "default" }}
    />
  );
};

const useSelectedTargets = (
  types: ScriptTargetType[],
  model: HydraulicModel,
): ScriptTargets | null => {
  const selection = useAtomValue(selectionAtom);
  return useMemo(
    () => matchingTargets(targetsIn(selection), types, model),
    [selection, types, model],
  );
};

const useTargetHighlight = (model: HydraulicModel) => {
  const setHighlights = useSetAtom(highlightsAtom);

  useEffect(() => () => setHighlights([]), [setHighlights]);

  return (key: string | null) =>
    setHighlights(key === null ? [] : highlightsFor(key, model));
};

const highlightsFor = (key: string, model: HydraulicModel): Highlight[] => {
  const {
    assetIds: [assetId],
    customerPointIds: [customerPointId],
  } = singleTargetFrom(key);
  const asset = model.assets.get(assetId);
  if (asset?.isLink) return [{ type: "asset", assetId }];
  if (asset) {
    const node = asset as NodeAsset;
    const [lng, lat] = node.coordinates;
    return [
      {
        type: "marker",
        coordinates: [lng, lat],
        nodeType: node.feature.properties.type,
      },
    ];
  }
  const customerPoint = model.customerPoints.get(customerPointId);
  if (!customerPoint) return [];
  const [lng, lat] = customerPoint.coordinates;
  return [{ type: "marker", coordinates: [lng, lat] }];
};
