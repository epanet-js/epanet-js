import type { UnitsSpec } from "@epanet-js/project-settings";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";
import {
  getScripting,
  type ScriptParameter,
  type ScriptParametersReading,
  type ScriptParameterValue,
  type ScriptTargets,
} from "src/lib/scripting";
import type { HydraulicModel } from "src/hydraulic-model";
import type { Sel } from "src/selection";
import { projectSettingsAtom } from "src/state/project-settings";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import {
  scriptParameterInputsAtom,
  scriptStartingSelectionAtom,
} from "src/state/scripts";
import { matchingTargets, targetsIn } from "./parameter-assets";

export type ParameterProblem = "required";

export type ParameterField = {
  parameter: ScriptParameter;
  value: ScriptParameterValue;
  problem: ParameterProblem | null;
};

export type ScriptParameters = {
  reading: ScriptParametersReading;
  fields: ParameterField[];
  values: Record<string, ScriptParameterValue>;
  isDeclarationInvalid: boolean;
  hasProblems: boolean;
  setValue: (key: string, value: ScriptParameterValue) => void;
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
  isOn: boolean,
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
      setStored((current) => ({
        declaration,
        inputs: {
          ...(current?.declaration === declaration ? current.inputs : {}),
          [key]: value,
        },
      }));
    },
    [declaration, setStored],
  );

  const fields = useMemo(() => {
    const parameters = reading.status === "valid" ? reading.parameters : [];
    return parameters.map((parameter): ParameterField => {
      const isTouched = Object.prototype.hasOwnProperty.call(
        inputs,
        parameter.key,
      );
      const input = isTouched ? inputs[parameter.key] : undefined;
      const value =
        parameter.type === "assets"
          ? assetsValueOf(parameter, input, startingSelection, model)
          : input === undefined
            ? parameter.default
            : input;
      return { parameter, value, problem: problemOf(parameter, value) };
    });
  }, [reading, inputs, startingSelection, model]);

  const values = useMemo(
    () =>
      fields.reduce(
        (all, { parameter, value }) =>
          parameter.type === "assets"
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
    isDeclarationInvalid: reading.status === "invalid",
    hasProblems: fields.some((field) => field.problem !== null),
    setValue,
  };
};

const assetsValueOf = (
  { types, startsFromSelection }: Extract<ScriptParameter, { type: "assets" }>,
  input: ScriptParameterValue | undefined,
  startingSelection: Sel,
  model: HydraulicModel,
): ScriptTargets | null => {
  if (input === undefined) {
    return startsFromSelection
      ? matchingTargets(targetsIn(startingSelection), types, model)
      : null;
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
  return parameter.type === "assets" || parameter.default === null
    ? "required"
    : null;
};
