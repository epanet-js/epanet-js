import type { SectionDef } from "../types";

export const SECTION: SectionDef = {
  id: "parameters",
  title: "`parameters` — values the user sets before a run",
  candidate: "parameters",
  intro: `Declare the values a user should be able to change between runs with one call to \`parameters\`. The app reads the declaration from the script's text and shows a form for it before the script runs; \`parameters\` returns what the user entered, or the defaults.

\`\`\`js
const { minDiameter, tag, dryRun } = parameters({
  minDiameter: { type: "number", label: "Minimum diameter", description: "In the project's diameter unit", default: 100 },
  tag: { type: "text", label: "Tag", optional: true },
  dryRun: { type: "boolean", label: "Only select, do not change", default: true },
});
const small = network.pipes.filter((pipe) => pipe.diameter < minDiameter);
selection.set(small);
console.log(small.length, "pipes below", minDiameter, network.units.diameter, tag ?? "", dryRun ? "(dry run)" : "");
\`\`\``,
  types: [
    {
      name: "Parameter",
      definition: `type Parameter =
  | { type: "boolean"; label?: string; description?: string; default?: boolean }
  | { type: "text"; label?: string; description?: string; default?: string; optional?: boolean }
  | { type: "number"; label?: string; description?: string; default?: number; optional?: boolean };`,
      summary:
        "One parameter: its type, how the form shows it, and its default.",
      description:
        "`label` is what the form shows, and the field name when left out. `description` is shown as a hint next to it. A text default cannot be empty: leave `default` out instead.",
    },
    {
      name: "ParameterValues",
      definition: `type ParameterValues<P extends Record<string, Parameter>> = {
  readonly [K in keyof P]: P[K] extends { type: "boolean" }
    ? boolean
    : (P[K] extends { type: "text" } ? string : number) | (P[K] extends { optional: true } ? null : never);
};`,
      summary: "The values `parameters` returns, one per declared field.",
    },
    {
      name: "DeclareParameters",
      definition:
        "type DeclareParameters = <const P extends Record<string, Parameter>>(definition: P) => ParameterValues<P>;",
      summary: "The type of `parameters`.",
    },
  ],
  notes: `- **Write the declaration out.** The app reads it without running the script, so the object and every value in it must be literals: no variables, function calls, spreads or computed names. Call \`parameters\` once, before anything that depends on the values.
- **Required unless \`optional: true\`.** A required parameter the user clears takes its \`default\`; one with no default must be filled in before the script runs. An optional parameter the user clears is \`null\`, even when it has a default. A boolean is always \`true\` or \`false\`, \`false\` unless its \`default\` says otherwise, and cannot be optional.
- **Numbers are in the project's units,** like every other number: say which in the label or the description, and read \`network.units\` rather than assuming one.
- When the user asks for a threshold, a name or a switch they will want to change between runs, declare it as a parameter instead of hard-coding it.`,
};
