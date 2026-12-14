import { useMemo } from "react";
import { useAtomValue } from "jotai";
import type { CurveType } from "@epanet-js/hydraulic-model";
import { Selector, type SelectorAction } from "@epanet-js/ui-kit";
import { useShowCurveLibrary } from "src/commands/show-curve-library";
import { useShowPatternsLibrary } from "src/commands/show-patterns-library";
import { useShowPipeLibrary } from "src/commands/show-pipe-library";
import { useShowPumpLibrary } from "src/commands/show-pump-library";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { libraryOptions, type LibraryParameter } from "./library-items";

type PumpCurveType = Extract<CurveType, "pump" | "efficiency">;
type OtherCurveType = Exclude<CurveType, PumpCurveType>;

const isPumpCurveType = (type: CurveType): type is PumpCurveType =>
  type === "pump" || type === "efficiency";

const isOtherCurveType = (type: CurveType): type is OtherCurveType =>
  !isPumpCurveType(type);

export const LibraryInput = ({
  parameter,
  value,
  describedBy,
  onChange,
}: {
  parameter: LibraryParameter;
  value: string | number | null;
  describedBy: string | undefined;
  onChange: (value: string | number | null) => void;
}) => {
  const model = useAtomValue(stagingModelDerivedAtom);
  const options = useMemo(
    () => libraryOptions(parameter, model),
    [parameter, model],
  );
  const actions = useLibraryActions(parameter, value);

  return (
    <Selector<string | number>
      ariaLabel={`Value for: ${parameter.label}`}
      ariaDescribedBy={describedBy}
      options={options}
      selected={value}
      nullable
      placeholder={parameter.optional ? "Optional" : "Select..."}
      clearLabel={parameter.optional ? "None" : undefined}
      actions={actions}
      onChange={onChange}
      styleOptions={{ variant: describedBy ? "warning" : "default" }}
    />
  );
};

const useLibraryActions = (
  parameter: LibraryParameter,
  value: string | number | null,
): SelectorAction[] => {
  const { curves } = useAtomValue(stagingModelDerivedAtom);
  const showCurveLibrary = useShowCurveLibrary();
  const showPumpLibrary = useShowPumpLibrary();
  const showPatternsLibrary = useShowPatternsLibrary();
  const showPipeLibrary = useShowPipeLibrary();
  const selectedId = typeof value === "number" ? value : undefined;

  if (parameter.type === "pipeMaterial") {
    return [
      {
        label: "Open pipe library...",
        onSelect: () => showPipeLibrary({ source: "script" }),
      },
    ];
  }

  if (parameter.type === "pattern") {
    return [
      {
        label: "Open pattern library...",
        onSelect: () =>
          showPatternsLibrary({
            source: "script",
            initialPatternId: selectedId,
            initialSection: parameter.itemTypes?.[0],
          }),
      },
    ];
  }

  const { itemTypes } = parameter;
  const selectedType =
    selectedId === undefined ? undefined : curves.get(selectedId)?.type;
  const isPumpCurve = selectedType && isPumpCurveType(selectedType);
  const isOtherCurve = selectedType && isOtherCurveType(selectedType);
  const actions: SelectorAction[] = [];
  if (!itemTypes || itemTypes.some(isPumpCurveType)) {
    actions.push({
      label: "Open pump library...",
      onSelect: () =>
        showPumpLibrary({
          source: "script",
          curveId: isPumpCurve ? selectedId : undefined,
          initialSection: itemTypes?.find(isPumpCurveType),
        }),
    });
  }
  if (!itemTypes || itemTypes.some(isOtherCurveType)) {
    actions.push({
      label: "Open curve library...",
      onSelect: () =>
        showCurveLibrary({
          source: "script",
          curveId: isOtherCurve ? selectedId : undefined,
          initialSection: itemTypes?.find(isOtherCurveType),
        }),
    });
  }
  return actions;
};
