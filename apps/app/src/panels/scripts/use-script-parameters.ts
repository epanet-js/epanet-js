import type { UnitsSpec } from "@epanet-js/project-settings";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useMemo } from "react";
import {
  getScripting,
  type ScriptParameter,
  type ScriptParametersReading,
  type ScriptParameterValue,
  type ScriptTargets,
  type ScriptTargetType,
} from "src/lib/scripting";
import type { HydraulicModel } from "src/hydraulic-model";
import type { Sel } from "src/selection";
import { ephemeralStateAtom } from "src/state/drawing";
import { Mode, modeAtom } from "src/state/mode";
import { projectSettingsAtom } from "src/state/project-settings";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import {
  scriptAssetPickAtom,
  scriptParameterInputsAtom,
  scriptStartingSelectionAtom,
  withParameterInput,
} from "src/state/scripts";
import { isLibraryParameter, listedItem } from "./library-items";
import { countOf, matchingTargets, targetsIn } from "./parameter-assets";

export type ParameterProblem = "required";

export type AssetsParameter = Extract<
  ScriptParameter,
  { types: ScriptTargetType[] }
>;

export type ParameterField = {
  parameter: ScriptParameter;
  value: ScriptParameterValue;
  problem: ParameterProblem | null;
};

export type ScriptParameters = {
  reading: ScriptParametersReading;
  fields: ParameterField[];
  values: Record<string, ScriptParameterValue>;
  isLocked: boolean;
  isRunBlocked: boolean;
  hasProblems: boolean;
  setValue: (key: string, value: ScriptParameterValue) => void;
  canReset: boolean;
  reset: () => void;
  pickingKey: string | null;
  togglePick: (key: string, types: ScriptTargetType[]) => void;
  stopPicking: () => void;
};

const NO_PARAMETERS: ScriptParametersReading = { status: "none" };

export const readParameters = (
  source: string,
  units: UnitsSpec,
): ScriptParametersReading =>
  getScripting()?.readScriptParameters(source, units) ?? NO_PARAMETERS;

export const declaresParameters = (reading: ScriptParametersReading) =>
  reading.status === "valid" && reading.parameters.length > 0;

const NO_INPUTS: Record<string, ScriptParameterValue> = {};

export const useScriptParameters = (
  source: string,
  { isOn, isLocked }: { isOn: boolean; isLocked: boolean },
): ScriptParameters => {
  const { units } = useAtomValue(projectSettingsAtom);
  const reading = useMemo(
    () => (isOn ? readParameters(source, units) : NO_PARAMETERS),
    [source, units, isOn],
  );
  const declaration =
    reading.status === "valid" ? JSON.stringify(reading.parameters) : null;
  const startingSelection = useAtomValue(scriptStartingSelectionAtom);
  const model = useAtomValue(stagingModelDerivedAtom);
  const [stored, setStored] = useAtom(scriptParameterInputsAtom);
  const inputs =
    stored && stored.declaration === declaration ? stored.inputs : NO_INPUTS;

  const setValue = useCallback(
    (key: string, value: ScriptParameterValue) => {
      if (declaration === null) return;
      setStored((current) =>
        withParameterInput(current, declaration, key, value),
      );
    },
    [declaration, setStored],
  );

  const [{ mode }, setMode] = useAtom(modeAtom);
  const [pick, setPick] = useAtom(scriptAssetPickAtom);
  const setEphemeralState = useSetAtom(ephemeralStateAtom);
  const pickingKey =
    mode === Mode.PICK_ASSET && pick?.declaration === declaration
      ? pick.key
      : null;

  const togglePick = useCallback(
    (key: string, types: ScriptTargetType[]) => {
      if (declaration === null) return;
      setEphemeralState({ type: "none" });
      if (pickingKey === key) return setMode({ mode: Mode.NONE });
      setPick({ declaration, key, types });
      setMode({ mode: Mode.PICK_ASSET });
    },
    [declaration, pickingKey, setEphemeralState, setMode, setPick],
  );

  const stopPicking = useCallback(() => {
    if (pickingKey !== null) setMode({ mode: Mode.NONE });
  }, [pickingKey, setMode]);

  const reset = useCallback(() => {
    setStored(null);
    stopPicking();
  }, [setStored, stopPicking]);

  const fields = useMemo(() => {
    const parameters = reading.status === "valid" ? reading.parameters : [];
    return parameters.map((parameter): ParameterField => {
      const isTouched = Object.prototype.hasOwnProperty.call(
        inputs,
        parameter.key,
      );
      const input = isTouched ? inputs[parameter.key] : undefined;
      const value = valueOf(parameter, input, startingSelection, model);
      const problem = isLocked ? null : problemOf(parameter, value);
      return { parameter, value, problem };
    });
  }, [reading, inputs, startingSelection, model, isLocked]);

  const values = useMemo(
    () =>
      fields.reduce(
        (all, { parameter, value }) =>
          "types" in parameter || isLibraryParameter(parameter)
            ? { ...all, [parameter.key]: value }
            : all,
        inputs,
      ),
    [fields, inputs],
  );

  return {
    reading,
    fields,
    values,
    isLocked,
    isRunBlocked: !isLocked && reading.status === "invalid",
    hasProblems: fields.some((field) => field.problem !== null),
    setValue,
    canReset: Object.keys(inputs).length > 0,
    reset,
    pickingKey,
    togglePick,
    stopPicking,
  };
};

const valueOf = (
  parameter: ScriptParameter,
  input: ScriptParameterValue | undefined,
  startingSelection: Sel,
  model: HydraulicModel,
): ScriptParameterValue => {
  if ("types" in parameter) {
    return assetsValueOf(parameter, input, startingSelection, model);
  }
  if (isLibraryParameter(parameter)) {
    return listedItem(parameter, input, model);
  }
  return input === undefined ? parameter.default : input;
};

const assetsValueOf = (
  { type, types, startsFromSelection }: AssetsParameter,
  input: ScriptParameterValue | undefined,
  startingSelection: Sel,
  model: HydraulicModel,
): ScriptTargets | null => {
  if (input === undefined) {
    if (!startsFromSelection) return null;
    const initial = matchingTargets(targetsIn(startingSelection), types, model);
    const isAmbiguous =
      type === "asset" && initial !== null && countOf(initial) > 1;
    return isAmbiguous ? null : initial;
  }
  return typeof input === "object" && input !== null
    ? matchingTargets(input, types, model)
    : null;
};

const problemOf = (
  parameter: ScriptParameter,
  value: ScriptParameterValue,
): ParameterProblem | null => {
  if (parameter.type === "boolean") return null;
  if (value !== null || parameter.optional) return null;
  return "default" in parameter && parameter.default !== null
    ? null
    : "required";
};
