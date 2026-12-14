import type { UnitsSpec } from "@epanet-js/project-settings";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";
import {
  getScripting,
  type ScriptParameter,
  type ScriptParametersReading,
  type ScriptParameterValue,
} from "src/lib/scripting";
import { projectSettingsAtom } from "src/state/project-settings";
import { scriptParameterInputsAtom } from "src/state/scripts";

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
      const value = isTouched ? inputs[parameter.key] : parameter.default;
      return { parameter, value, problem: problemOf(parameter, value) };
    });
  }, [reading, inputs]);

  return {
    reading,
    fields,
    values: inputs,
    isDeclarationInvalid: reading.status === "invalid",
    hasProblems: fields.some((field) => field.problem !== null),
    setValue,
  };
};

const problemOf = (
  parameter: ScriptParameter,
  value: ScriptParameterValue,
): ParameterProblem | null => {
  if (parameter.type === "boolean") return null;
  if (value === null && !parameter.optional && parameter.default === null) {
    return "required";
  }
  return null;
};
