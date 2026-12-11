import { useAtom } from "jotai";
import { useCallback, useMemo } from "react";
import { localizeDecimal } from "@epanet-js/i18n";
import { parseLocaleNumber, reformatWithoutGroups } from "src/infra/i18n";
import {
  getScripting,
  type ScriptParameter,
  type ScriptParametersReading,
  type ScriptParameterValue,
} from "src/lib/scripting";
import { scriptParameterInputsAtom } from "src/state/scripts";

export type ParameterProblem = "required" | "notANumber";

export type ParameterField = {
  parameter: ScriptParameter;
  input: string | boolean;
  placeholder: string | null;
  problem: ParameterProblem | null;
};

export type ScriptParameters = {
  reading: ScriptParametersReading;
  fields: ParameterField[];
  values: Record<string, ScriptParameterValue>;
  isRunBlocked: boolean;
  setInput: (key: string, input: string | boolean) => void;
};

const NO_PARAMETERS: ScriptParametersReading = { status: "none" };

export const readParameters = (source: string): ScriptParametersReading =>
  getScripting()?.readScriptParameters(source) ?? NO_PARAMETERS;

export const declaresParameters = (reading: ScriptParametersReading) =>
  reading.status === "valid" && reading.parameters.length > 0;
const NO_INPUTS: Record<string, string | boolean> = {};

export const useScriptParameters = (
  source: string,
  isOn: boolean,
): ScriptParameters => {
  const reading = useMemo(
    () => (isOn ? readParameters(source) : NO_PARAMETERS),
    [source, isOn],
  );
  const declaration =
    reading.status === "valid" ? JSON.stringify(reading.parameters) : null;
  const [stored, setStored] = useAtom(scriptParameterInputsAtom);
  const inputs =
    stored && stored.declaration === declaration ? stored.inputs : NO_INPUTS;

  const setInput = useCallback(
    (key: string, input: string | boolean) => {
      if (declaration === null) return;
      setStored((current) => ({
        declaration,
        inputs: {
          ...(current?.declaration === declaration ? current.inputs : {}),
          [key]: input,
        },
      }));
    },
    [declaration, setStored],
  );

  const { fields, values } = useMemo(() => {
    const parameters = reading.status === "valid" ? reading.parameters : [];
    const values: Record<string, ScriptParameterValue> = {};
    const fields = parameters.map((parameter): ParameterField => {
      const isTouched = Object.prototype.hasOwnProperty.call(
        inputs,
        parameter.key,
      );
      const entered = valueOf(parameter, inputs[parameter.key]);
      if (isTouched && entered !== NOT_A_NUMBER) {
        values[parameter.key] = entered;
      }
      return {
        parameter,
        input: isTouched ? inputs[parameter.key] : initialInputOf(parameter),
        placeholder: placeholderOf(parameter),
        problem: problemOf(parameter, isTouched ? entered : undefined),
      };
    });
    return { fields, values };
  }, [reading, inputs]);

  const isRunBlocked =
    reading.status === "invalid" ||
    fields.some((field) => field.problem !== null);

  return { reading, fields, values, isRunBlocked, setInput };
};

const NOT_A_NUMBER = Symbol("notANumber");

const valueOf = (
  parameter: ScriptParameter,
  input: string | boolean | undefined,
): ScriptParameterValue | typeof NOT_A_NUMBER => {
  if (input === undefined) return null;
  if (parameter.type === "boolean") return input === true;
  const text = String(input);
  if (text.trim() === "") return null;
  if (parameter.type === "text") return text;
  const number = parseLocaleNumber(text);
  return Number.isFinite(number) ? number : NOT_A_NUMBER;
};

const formatNumber = (value: number): string =>
  reformatWithoutGroups(localizeDecimal(value));

const initialInputOf = (parameter: ScriptParameter): string | boolean => {
  if (parameter.type === "boolean") return parameter.default;
  if (parameter.default === null) return "";
  return parameter.type === "number"
    ? formatNumber(parameter.default)
    : parameter.default;
};

const placeholderOf = (parameter: ScriptParameter): string | null => {
  if (parameter.type === "boolean") return null;
  if (parameter.optional) return "Optional";
  if (parameter.default === null) return null;
  return parameter.type === "number"
    ? formatNumber(parameter.default)
    : parameter.default;
};

const problemOf = (
  parameter: ScriptParameter,
  entered: ScriptParameterValue | typeof NOT_A_NUMBER | undefined,
): ParameterProblem | null => {
  if (parameter.type === "boolean") return null;
  if (entered === NOT_A_NUMBER) return "notANumber";
  const isEmpty = entered === undefined || entered === null;
  if (isEmpty && !parameter.optional && parameter.default === null) {
    return "required";
  }
  return null;
};
