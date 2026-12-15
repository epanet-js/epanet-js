import clsx from "clsx";
import { useId, useMemo, useRef } from "react";
import { useAtomValue } from "jotai";
import { localizeDecimal } from "@epanet-js/i18n";
import { Selector, Tooltip } from "@epanet-js/ui-kit";
import { useRunScript } from "src/commands/run-script";
import { Checkbox } from "src/components/form/Checkbox";
import { EditableTextField } from "src/components/form/editable-text-field";
import { InlineField, VerticalField } from "src/components/form/fields";
import { NumericField } from "src/components/form/numeric-field";
import { Button } from "src/components/elements";
import { InlineError } from "src/components/inline-error";
import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { ChevronLeftIcon, CloseIcon, InfoIcon, PencilIcon } from "src/icons";
import type {
  ScriptParameter,
  ScriptParameterValue,
  ScriptTargets,
} from "src/lib/scripting";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { scriptRunAtom, type ScriptDraft } from "src/state/scripts";
import { selectionAtom } from "src/state/selection";
import {
  describeOneOf,
  describeSingle,
  describeTargets,
  describeTypes,
  matchingTargets,
  targetsIn,
} from "./parameter-assets";
import { LibraryInput } from "./library-input";
import { isLibraryParameter, type LibraryParameter } from "./library-items";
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
      "[data-parameter-problem] :is(input, [role=group], [role=combobox])",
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
  const parameters = useScriptParameters(draft.source, true);
  const formRef = useRef<HTMLElement>(null);
  const isExample = draft.scriptId === null && draft.savedAs !== null;

  const handleRun = () => {
    if (parameters.isDeclarationInvalid) return;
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
        isRunDisabled={isRunning || parameters.isDeclarationInvalid}
      />
    </div>
  );
};

export const ScriptParametersForm = ({
  parameters,
}: {
  parameters: ScriptParameters;
}) => {
  const { reading, fields, setValue, pickingKey, togglePick } = parameters;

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
  onChange,
  isPicking,
  onTogglePick,
}: {
  field: ParameterField;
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
      <InlineField
        name={parameter.label}
        labelSize="md"
        labelAction={description}
      >
        <div className="p-2 flex items-center h-[38px]">
          <Checkbox
            checked={value === true}
            aria-label={parameter.label}
            onChange={(e) => onChange(e.target.checked)}
          />
        </div>
      </InlineField>
    );
  }

  if ("types" in parameter) {
    return (
      <VerticalField name={parameter.label} labelAction={description}>
        {parameter.type === "asset" ? (
          <AssetInput
            parameter={parameter}
            value={typeof value === "object" ? value : null}
            describedBy={problem ? problemId : undefined}
            isPicking={isPicking}
            onTogglePick={() => onTogglePick(parameter.key, parameter.types)}
            onClear={() => onChange(null)}
          />
        ) : (
          <AssetsInput
            parameter={parameter}
            value={typeof value === "object" ? value : null}
            describedBy={problem ? problemId : undefined}
            onChange={onChange}
          />
        )}
        {problem && (
          <span id={problemId} className="text-size-small text-subtle">
            {parameter.type === "asset"
              ? `Required. Press Pick on map, then click ${describeOneOf(parameter.types)}.`
              : `Required. Select ${describeTypes(parameter.types)} on the map, then press Use selection.`}
          </span>
        )}
      </VerticalField>
    );
  }

  if (isLibraryParameter(parameter)) {
    return (
      <VerticalField name={parameter.label} labelAction={description}>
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
          displayValue={typeof value === "number" ? localizeDecimal(value) : ""}
          placeholder={placeholderOf(parameter)}
          isRequired={isRequiredWithoutDefault(parameter)}
          describedBy={problem ? problemId : undefined}
          onChangeValue={(number, isEmpty) => onChange(isEmpty ? null : number)}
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
      {problem && (
        <span id={problemId} className="text-size-small text-subtle">
          {PROBLEMS[problem]}
        </span>
      )}
    </VerticalField>
  );
};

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

const AssetsInput = ({
  parameter,
  value,
  describedBy,
  onChange,
}: {
  parameter: AssetsParameter;
  value: ScriptTargets | null;
  describedBy: string | undefined;
  onChange: (value: ScriptTargets | null) => void;
}) => {
  const model = useAtomValue(stagingModelDerivedAtom);
  const selection = useAtomValue(selectionAtom);
  const { label, types } = parameter;
  const selected = useMemo(
    () => matchingTargets(targetsIn(selection), types, model),
    [selection, types, model],
  );
  const summary = useMemo(
    () => value && describeTargets(value, model),
    [value, model],
  );

  return (
    <AssetsBox
      parameter={parameter}
      summary={summary}
      describedBy={describedBy}
      onClear={() => onChange(null)}
    >
      <Button
        variant="quiet"
        className="shrink-0"
        aria-label={`Use selection for ${label}`}
        title={
          selected
            ? `Use ${describeTargets(selected, model)}`
            : `Select ${describeTypes(types)} on the map first`
        }
        disabled={!selected}
        onClick={() => onChange(selected)}
      >
        Use selection
      </Button>
    </AssetsBox>
  );
};

const AssetInput = ({
  parameter,
  value,
  describedBy,
  isPicking,
  onTogglePick,
  onClear,
}: {
  parameter: AssetsParameter;
  value: ScriptTargets | null;
  describedBy: string | undefined;
  isPicking: boolean;
  onTogglePick: () => void;
  onClear: () => void;
}) => {
  const model = useAtomValue(stagingModelDerivedAtom);
  const { label, types } = parameter;

  return (
    <AssetsBox
      parameter={parameter}
      summary={value && describeSingle(value, model)}
      prompt={isPicking ? `Click ${describeOneOf(types)}` : undefined}
      describedBy={describedBy}
      onClear={onClear}
    >
      <Button
        variant="quiet"
        className="shrink-0"
        aria-label={
          isPicking ? `Cancel picking ${label}` : `Pick ${label} on map`
        }
        onClick={onTogglePick}
      >
        {isPicking ? "Cancel" : "Pick on map"}
      </Button>
    </AssetsBox>
  );
};

const AssetsBox = ({
  parameter: { label, optional },
  summary,
  prompt,
  describedBy,
  onClear,
  children,
}: {
  parameter: AssetsParameter;
  summary: string | null;
  prompt?: string;
  describedBy: string | undefined;
  onClear: () => void;
  children: React.ReactNode;
}) => {
  const shown = prompt ? null : summary;

  return (
    <div
      role="group"
      tabIndex={-1}
      aria-label={`Value for: ${label}`}
      aria-describedby={describedBy}
      className={clsx(
        "flex items-center gap-1 h-[38px] pl-2 pr-1 border rounded-base bg-base text-size-base focus-visible:outline-none focus-visible:ring-1",
        describedBy
          ? "border-warning focus-visible:ring-warning"
          : "border-strong focus-visible:ring-accent",
      )}
    >
      <span
        title={shown ?? undefined}
        className={clsx("flex-auto min-w-0 truncate", {
          "italic text-subtle": !shown,
        })}
      >
        {prompt ?? summary ?? (optional ? "Optional" : "None")}
      </span>
      {shown && (
        <Button
          variant="quiet"
          aria-label={`Clear ${label}`}
          title="Clear"
          onClick={onClear}
        >
          <CloseIcon />
        </Button>
      )}
      {children}
    </div>
  );
};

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
