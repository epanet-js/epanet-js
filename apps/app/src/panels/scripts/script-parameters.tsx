import { useId } from "react";
import clsx from "clsx";
import { Tooltip } from "@epanet-js/ui-kit";
import { Checkbox } from "src/components/form/Checkbox";
import { Input } from "src/components/elements";
import { InlineError } from "src/components/inline-error";
import { normalizeNumericInput } from "src/components/form/numeric-input-utils";
import { InfoIcon } from "src/icons";
import type {
  ParameterField,
  ParameterProblem,
  ScriptParameters,
} from "./use-script-parameters";

const PROBLEMS: Record<ParameterProblem, string> = {
  required: "Required",
  notANumber: "Enter a number",
};

export const ScriptParametersForm = ({
  parameters,
}: {
  parameters: ScriptParameters;
}) => {
  const { reading, fields, setInput } = parameters;

  if (reading.status === "invalid") {
    return (
      <InlineError>{`Line ${reading.line}: ${reading.message}`}</InlineError>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {fields.map((field) => (
        <li key={field.parameter.key}>
          <ParameterInput
            field={field}
            onChange={(input) => setInput(field.parameter.key, input)}
          />
        </li>
      ))}
    </ul>
  );
};

const ParameterInput = ({
  field: { parameter, input, placeholder, problem },
  onChange,
}: {
  field: ParameterField;
  onChange: (input: string | boolean) => void;
}) => {
  const id = useId();
  const problemId = `${id}-problem`;
  const label = (
    <span className="flex items-center gap-1 min-w-0">
      <label htmlFor={id} className="text-size-base min-w-0 break-words">
        {parameter.label}
      </label>
      {parameter.description && (
        <Description label={parameter.label} text={parameter.description} />
      )}
    </span>
  );

  if (parameter.type === "boolean") {
    return (
      <div className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={input === true}
          onChange={(e) => onChange(e.target.checked)}
        />
        {label}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {label}
      <Input
        id={id}
        type="text"
        inputMode={parameter.type === "number" ? "decimal" : undefined}
        spellCheck={false}
        value={String(input)}
        placeholder={placeholder ?? undefined}
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem ? problemId : undefined}
        onChange={(e) => {
          const raw = e.target.value;
          if (parameter.type === "text") return onChange(raw);
          const normalized = normalizeNumericInput(raw);
          if (raw.length > 0 && normalized.length === 0) return;
          onChange(normalized);
        }}
        className={clsx(problem && "border-warning")}
      />
      {problem && (
        <span id={problemId} className="text-size-small text-subtle">
          {PROBLEMS[problem]}
        </span>
      )}
    </div>
  );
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
