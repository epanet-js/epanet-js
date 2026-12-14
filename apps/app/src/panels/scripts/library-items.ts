import type { CurveType, PatternType } from "@epanet-js/hydraulic-model";
import type { SelectorOption } from "@epanet-js/ui-kit";
import type { HydraulicModel } from "src/hydraulic-model";
import type { ScriptParameter, ScriptParameterValue } from "src/lib/scripting";

export type LibraryParameter = Extract<
  ScriptParameter,
  { type: "curve" | "pattern" | "pipeMaterial" }
>;

export const isLibraryParameter = (
  parameter: ScriptParameter,
): parameter is LibraryParameter =>
  parameter.type === "curve" ||
  parameter.type === "pattern" ||
  parameter.type === "pipeMaterial";

const GROUPS: Record<CurveType | PatternType, string> = {
  pump: "Pump head",
  efficiency: "Pump efficiency",
  volume: "Tank volume",
  valve: "Valve",
  headloss: "Headloss",
  demand: "Demand",
  reservoirHead: "Reservoir head",
  pumpSpeed: "Pump speed",
  qualitySourceStrength: "Source strength",
  energyPrice: "Energy price",
};

const WITHOUT_TYPE = "No type";

type TypedItem = {
  id: number;
  label: string;
  type?: CurveType | PatternType;
};

const groupedByType = (
  items: Iterable<TypedItem>,
  accepted: readonly string[] | null,
): SelectorOption<number>[] => {
  const groups = new Map<string, SelectorOption<number>[]>();
  for (const { id, label, type } of items) {
    if (accepted && !accepted.includes(type ?? "")) continue;
    const group = type ? GROUPS[type] : WITHOUT_TYPE;
    groups.set(group, [
      ...(groups.get(group) ?? []),
      { value: id, label, group },
    ]);
  }
  if (groups.size > 1) return [...groups.values()].flat();
  return [...groups.values()]
    .flat()
    .map(({ value, label }) => ({ value, label }));
};

export const libraryOptions = (
  parameter: LibraryParameter,
  model: HydraulicModel,
): SelectorOption<string | number>[] => {
  if (parameter.type === "curve") {
    return groupedByType(model.curves.values(), parameter.itemTypes);
  }
  if (parameter.type === "pattern") {
    return groupedByType(model.patterns.values(), parameter.itemTypes);
  }
  return model.pipeMaterials.map(({ label }) => ({ value: label, label }));
};

export const listedItem = (
  parameter: LibraryParameter,
  input: ScriptParameterValue | undefined,
  model: HydraulicModel,
): string | number | null => {
  const listed = libraryOptions(parameter, model).find(
    ({ value }) => value === input,
  );
  return listed ? listed.value : null;
};
