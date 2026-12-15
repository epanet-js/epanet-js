import { useMemo } from "react";
import { useAtomValue } from "jotai";
import { Selector, type SelectorAction } from "@epanet-js/ui-kit";
import type { ScriptTargets } from "src/lib/scripting";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { selectionAtom } from "src/state/selection";
import {
  describeOneOf,
  describeSingle,
  describeTargets,
  describeTypes,
  matchingTargets,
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
  parameter,
  value,
  describedBy,
  onChange,
}: AssetsInputProps) => {
  const model = useAtomValue(stagingModelDerivedAtom);
  const selection = useAtomValue(selectionAtom);
  const { types } = parameter;
  const selected = useMemo(
    () => matchingTargets(targetsIn(selection), types, model),
    [selection, types, model],
  );
  const summary = useMemo(
    () => value && describeTargets(value, model),
    [value, model],
  );

  return (
    <AssetsSelector
      parameter={parameter}
      summary={summary}
      describedBy={describedBy}
      action={{
        label: selected
          ? `Use selection (${describeTargets(selected, model)})`
          : `Use selection (no ${describeTypes(types)} selected)`,
        disabled: !selected,
        onSelect: () => onChange(selected),
      }}
      onClear={() => onChange(null)}
    />
  );
};

export const AssetInput = ({
  parameter,
  value,
  describedBy,
  onChange,
  isPicking,
  onTogglePick,
}: AssetsInputProps & {
  isPicking: boolean;
  onTogglePick: () => void;
}) => {
  const model = useAtomValue(stagingModelDerivedAtom);

  return (
    <AssetsSelector
      parameter={parameter}
      summary={!isPicking && value ? describeSingle(value, model) : null}
      prompt={isPicking ? `Click ${describeOneOf(parameter.types)}` : undefined}
      describedBy={describedBy}
      action={{
        label: isPicking ? "Cancel picking" : "Pick from the map",
        onSelect: onTogglePick,
      }}
      onClear={() => onChange(null)}
    />
  );
};

const AssetsSelector = ({
  parameter: { label, optional },
  summary,
  prompt,
  describedBy,
  action,
  onClear,
}: {
  parameter: AssetsParameter;
  summary: string | null;
  prompt?: string;
  describedBy: string | undefined;
  action: SelectorAction;
  onClear: () => void;
}) => (
  <Selector<string>
    ariaLabel={`Value for: ${label}`}
    ariaDescribedBy={describedBy}
    options={summary ? [{ value: CHOSEN, label: summary }] : []}
    selected={summary ? CHOSEN : null}
    nullable
    placeholder={prompt ?? (optional ? "Optional" : "Select...")}
    clearLabel="None"
    actions={[action]}
    onChange={(chosen) => {
      if (chosen === null) onClear();
    }}
    styleOptions={{ variant: describedBy ? "warning" : "default" }}
  />
);
