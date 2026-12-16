import { useId, useRef } from "react";
import { useAtomValue } from "jotai";
import { localizeDecimal } from "@epanet-js/i18n";
import { Selector, Tooltip } from "@epanet-js/ui-kit";
import { useRunScript } from "src/commands/run-script";
import { Checkbox } from "src/components/form/Checkbox";
import { EditableTextField } from "src/components/form/editable-text-field";
import { VerticalField } from "src/components/form/fields";
import { NumericField } from "src/components/form/numeric-field";
import { PaywallOverlay, useFeatureLock } from "src/components/form/paywall";
import { Button } from "src/components/elements";
import { InlineError } from "src/components/inline-error";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { ChevronLeftIcon, InfoIcon, PencilIcon } from "src/icons";
import type { ScriptParameter, ScriptParameterValue } from "src/lib/scripting";
import { scriptRunAtom, type ScriptDraft } from "src/state/scripts";
import { AssetInput, AssetsInput } from "./assets-input";
import { describeOneOf, describeTypes } from "./parameter-assets";
import { LibraryInput } from "./library-input";
import { isLibraryParameter, type LibraryParameter } from "./library-items";
import { ScriptMenu } from "./script-menu";
import { AssistantFooter } from "./script-assistant";
import {
  useScriptParameters,
  type AssetsParameter,
  type ParameterField,
  type ParameterProblem,
  type ScriptParameters,
} from "./use-script-parameters";

const PROBLEMS: Record<ParameterProblem, string> = {
  required: "Required",
};

export const focusFirstProblem = (container: HTMLElement | null) =>
  container
    ?.querySelector<HTMLElement>(
      "[data-parameter-problem] :is(input, [role=combobox])",
    )
    ?.focus();

export const ScriptParametersView = ({
  draft,
  onBack,
  onEdit,
}: {
  draft: ScriptDraft;
  onBack: () => void;
  onEdit: () => void;
}) => {
  const translate = useTranslate();
  const runScript = useRunScript();
  const isRunning = useAtomValue(scriptRunAtom)?.status === "running";
  const isExample = draft.scriptId === null && draft.savedAs !== null;
  const { isLocked: isRunLocked } = useFeatureLock("runScripts");
  const parameters = useScriptParameters(draft.source, {
    isOn: true,
    isLocked: isRunLocked && !isExample,
  });
  const formRef = useRef<HTMLElement>(null);

  const handleRun = () => {
    if (parameters.isRunBlocked) return;
    if (parameters.hasProblems) return focusFirstProblem(formRef.current);
    runScript(
      {
        name: draft.name,
        source: draft.source,
        paywalled: !isExample,
        exampleId: draft.exampleId,
        draft,
        writtenByAssistant: false,
        parameterValues: parameters.values,
      },
      "parameters",
    );
  };

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="flex items-center gap-1 px-2 py-2 border-b">
        <Button
          variant="quiet"
          className="h-8 w-8 justify-center"
          aria-label={translate("back")}
          onClick={onBack}
        >
          <ChevronLeftIcon />
        </Button>
        <h2
          title={draft.name}
          className="min-w-0 truncate px-1 text-sm font-semibold"
        >
          {draft.name}
        </h2>
        <div className="flex shrink-0 ml-auto">
          <Button
            variant="quiet"
            aria-label={translate("scripting.edit")}
            title={translate("scripting.edit")}
            className="h-8"
            onClick={onEdit}
          >
            <PencilIcon />
          </Button>
          <ScriptMenu draft={draft} parameters={parameters} />
        </div>
      </div>
      <section
        ref={formRef}
        aria-label="Parameters"
        className="flex-auto min-h-0 overflow-y-auto px-3 py-3"
      >
        <ScriptParametersForm parameters={parameters} />
      </section>
      <AssistantFooter
        onRun={handleRun}
        isRunDisabled={isRunning || parameters.isRunBlocked}
      />
    </div>
  );
};

export const ScriptParametersForm = ({
  parameters,
}: {
  parameters: ScriptParameters;
}) => {
  const { reading, fields, isLocked, setValue, pickingKey, togglePick } =
    parameters;

  if (reading.status === "invalid") {
    return (
      <InlineError>{`Line ${reading.line}: ${reading.message}`}</InlineError>
    );
  }

  return (
    <ul className="flex flex-col gap-4">
      {fields.map((field) => (
        <li
          key={field.parameter.key}
          data-parameter-problem={field.problem ?? undefined}
        >
          <ParameterInput
            field={field}
            isLocked={isLocked}
            onChange={(value) => setValue(field.parameter.key, value)}
            isPicking={field.parameter.key === pickingKey}
            onTogglePick={togglePick}
          />
        </li>
      ))}
    </ul>
  );
};

const ParameterInput = ({
  field: { parameter, value, problem },
  isLocked,
  onChange,
  isPicking,
  onTogglePick,
}: {
  field: ParameterField;
  isLocked: boolean;
  onChange: (value: ScriptParameterValue) => void;
  isPicking: boolean;
  onTogglePick: ScriptParameters["togglePick"];
}) => {
  const translateUnit = useTranslateUnit();
  const id = useId();
  const problemId = `${id}-problem`;
  const description = parameter.description && (
    <Description label={parameter.label} text={parameter.description} />
  );

  if (parameter.type === "boolean") {
    return (
      <div className="flex items-center gap-1 min-w-0">
        <Lockable isLocked={isLocked} label={parameter.label}>
          <label className="flex items-center gap-2 cursor-pointer text-size-base text-subtle">
            <Checkbox
              checked={value === true}
              onChange={(e) => onChange(e.target.checked)}
            />
            {parameter.label}
          </label>
        </Lockable>
        {description}
      </div>
    );
  }

  if ("types" in parameter) {
    return (
      <VerticalField name={parameter.label} labelAction={description}>
        <Lockable isLocked={isLocked} label={parameter.label}>
          {parameter.type === "asset" ? (
            <AssetInput
              parameter={parameter}
              value={typeof value === "object" ? value : null}
              describedBy={problem ? problemId : undefined}
              isPicking={isPicking}
              onTogglePick={() => onTogglePick(parameter.key, parameter.types)}
              onChange={onChange}
            />
          ) : (
            <AssetsInput
              parameter={parameter}
              value={typeof value === "object" ? value : null}
              describedBy={problem ? problemId : undefined}
              onChange={onChange}
            />
          )}
        </Lockable>
        {problem && (
          <span id={problemId} className="text-size-small text-subtle">
            {parameter.type === "asset"
              ? `Required. Choose "Pick from the map", then click ${describeOneOf(parameter.types)}.`
              : `Required. Select ${describeTypes(parameter.types)} on the map, then choose "Use selection".`}
          </span>
        )}
      </VerticalField>
    );
  }

  if (isLibraryParameter(parameter)) {
    return (
      <VerticalField name={parameter.label} labelAction={description}>
        <Lockable isLocked={isLocked} label={parameter.label}>
          <LibraryInput
            parameter={parameter}
            value={
              typeof value === "string" || typeof value === "number"
                ? value
                : null
            }
            describedBy={problem ? problemId : undefined}
            onChange={onChange}
          />
        </Lockable>
        {problem && (
          <span id={problemId} className="text-size-small text-subtle">
            {PROBLEMS[problem]}
          </span>
        )}
      </VerticalField>
    );
  }

  const label =
    "unit" in parameter && parameter.unit
      ? `${parameter.label} (${translateUnit(parameter.unit)})`
      : parameter.label;

  return (
    <VerticalField name={label} labelAction={description}>
      <Lockable isLocked={isLocked} label={label}>
        {parameter.options ? (
          <OptionsInput
            label={label}
            parameter={parameter}
            value={value}
            describedBy={problem ? problemId : undefined}
            onChange={onChange}
          />
        ) : parameter.type !== "text" ? (
          <NumericField
            label={label}
            displayValue={
              typeof value === "number" ? localizeDecimal(value) : ""
            }
            placeholder={placeholderOf(parameter)}
            isRequired={isRequiredWithoutDefault(parameter)}
            describedBy={problem ? problemId : undefined}
            onChangeValue={(number, isEmpty) =>
              onChange(isEmpty ? null : number)
            }
            styleOptions={{ padding: "md" }}
          />
        ) : (
          <EditableTextField
            label={label}
            value={typeof value === "string" ? value : ""}
            placeholder={placeholderOf(parameter)}
            allowEmpty
            describedBy={problem ? problemId : undefined}
            onChangeValue={(text) => {
              onChange(text === "" ? null : text);
              return false;
            }}
            styleOptions={{
              padding: "md",
              textSize: "sm",
              variant: problem ? "warning" : "default",
            }}
          />
        )}
      </Lockable>
      {problem && (
        <span id={problemId} className="text-size-small text-subtle">
          {PROBLEMS[problem]}
        </span>
      )}
    </VerticalField>
  );
};

const makeInert = (element: HTMLDivElement | null) =>
  element?.setAttribute("inert", "");

const Lockable = ({
  isLocked,
  label,
  children,
}: {
  isLocked: boolean;
  label: string;
  children: React.ReactElement;
}) =>
  isLocked ? (
    <PaywallOverlay feature="runScripts" ariaLabel={label}>
      <div ref={makeInert}>{children}</div>
    </PaywallOverlay>
  ) : (
    children
  );

type ValueParameter = Exclude<
  ScriptParameter,
  AssetsParameter | LibraryParameter
>;

const OptionsInput = ({
  label,
  parameter,
  value,
  describedBy,
  onChange,
}: {
  label: string;
  parameter: Exclude<ValueParameter, { type: "boolean" }>;
  value: ScriptParameterValue;
  describedBy: string | undefined;
  onChange: (value: string | number | null) => void;
}) => (
  <Selector<string | number>
    ariaLabel={`Value for: ${label}`}
    ariaDescribedBy={describedBy}
    options={(parameter.options ?? []).map((option) =>
      typeof option === "number"
        ? { value: option, label: localizeDecimal(option) }
        : option,
    )}
    selected={
      typeof value === "string" || typeof value === "number" ? value : null
    }
    nullable
    placeholder={parameter.optional ? "Optional" : "Select..."}
    clearLabel={parameter.optional ? "None" : undefined}
    onChange={onChange}
    styleOptions={{ variant: describedBy ? "warning" : "default" }}
  />
);

const isRequiredWithoutDefault = (parameter: ValueParameter) =>
  parameter.type !== "boolean" &&
  !parameter.optional &&
  parameter.default === null;

const placeholderOf = (parameter: ValueParameter): string | undefined => {
  if (parameter.type === "boolean") return undefined;
  if (parameter.optional) return "Optional";
  if (parameter.default === null) return undefined;
  return parameter.type === "text"
    ? parameter.default
    : localizeDecimal(parameter.default);
};

const Description = ({ label, text }: { label: string; text: string }) => (
  <Tooltip content={text} side="top">
    <button
      type="button"
      aria-label={`About ${label}: ${text}`}
      className="shrink-0 text-subtle hover:text-default rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
    >
      <InfoIcon size="sm" />
    </button>
  </Tooltip>
);
