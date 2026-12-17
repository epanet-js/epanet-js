import type { SectionDef } from "../types";

export const SECTION: SectionDef = {
  id: "parameters",
  title: "`parameters` — values the user sets before a run",
  addedBy: "parameters",
  intro: `Declare the values a user should be able to change between runs with one call to \`parameters\`. The app reads the declaration from the script's text and shows a form for it before the script runs; \`parameters\` returns what the user entered, or the defaults.

\`\`\`js
const { maxDiameter, tag, dryRun } = parameters({
  maxDiameter: { type: "diameter", label: "Maximum diameter", default: { mm: 100, in: 4 } },
  tag: { type: "text", label: "Tag", optional: true },
  dryRun: { type: "boolean", label: "Only select, do not change", default: true },
});
const small = network.pipes.filter((pipe) => pipe.diameter <= maxDiameter);
selection.set(small);
console.log(small.length, "pipes at or below", maxDiameter, network.units.diameter, tag ?? "", dryRun ? "(dry run)" : "");
\`\`\``,
  types: [
    {
      name: "Parameter",
      definition: `type Parameter =
  | { type: "boolean"; label?: string; description?: string; default?: boolean }
  | { type: "text"; label?: string; description?: string; default?: string; options?: readonly (string | TextOption)[]; optional?: boolean }
  | { type: "number"; label?: string; description?: string; default?: number; options?: readonly number[]; optional?: boolean }
  | QuantityParameter
  | AssetsParameter
  | LibraryParameter;`,
      summary:
        "One parameter: its type, how the form shows it, and its default.",
      description:
        "`label` is what the form shows, and the field name when left out. `description` is shown as a hint next to it. A text default cannot be empty: leave `default` out instead.",
    },
    {
      name: "TextOption",
      definition: "type TextOption = { value: string; label?: string };",
      summary:
        "A text option whose label in the form differs from the value the script gets.",
    },
    {
      name: "QuantityParameter",
      definition: `type QuantityParameter = {
  [Q in keyof QuantityUnits]: {
    type: Q;
    label?: string;
    description?: string;
    default?: number | { [U in QuantityUnits[Q]]?: number };
    options?: readonly number[] | { [U in QuantityUnits[Q]]?: readonly number[] };
    optional?: boolean;
  };
}[keyof QuantityUnits];`,
      summary:
        "A number with a unit: the form shows the project's unit, and the value is in it.",
      description:
        "A plain `default` is in the project's unit, whichever that is. A `default` per unit uses the one for the project's unit, or else converts the first one listed, rounded to 3 significant figures. `options` work the same way.",
    },
    {
      name: "QuantityUnits",
      definition: `interface QuantityUnits {
  /** a pipe's or valve's diameter */
  diameter: "mm" | "in";
  /** a tank's diameter */
  tankDiameter: "m" | "ft";
  /** a pipe's length, or any distance */
  length: "m" | "ft";
  /** a node's elevation */
  elevation: "m" | "ft";
  /** a tank's water level: initial, minimum, maximum or in the results */
  level: "m" | "ft";
  /** the head at a node, or the headloss along a link */
  head: "m" | "ft";
  /** the headloss per length of pipe */
  unitHeadloss: "m/km" | "ft/kft";
  /** the pressure at a node; mwc and fwc are metres and feet of water */
  pressure: "mwc" | "psi" | "kPa" | "bar" | "fwc";
  /** the water velocity in a link */
  velocity: "m/s" | "ft/s";
  /** the flow in a link, or in and out of a reservoir or tank */
  flow: FlowUnit;
  /** the demand of a junction or a customer point */
  demand: FlowUnit;
  /** a tank's volume */
  volume: "m^3" | "ft^3";
  /** the area of a zone or a tank */
  area: "m^2" | "ft^2";
  /** a pump's power */
  power: "kW" | "hp";
  /** the concentration of the chemical in the water */
  chemicalConcentration: "mg/L" | "ug/L";
}`,
      summary:
        "The quantity types, and the units each default can be given in.",
      description:
        "The unit in the form and in the value is the project's: `network.units[type]`, or `network.units.baseDemand` for `demand`.",
    },
    {
      name: "FlowUnit",
      definition:
        'type FlowUnit = "l/s" | "l/min" | "Ml/d" | "m^3/h" | "m^3/d" | "gal/min" | "ft^3/s" | "Mgal/d" | "IMgal/d" | "acft/d";',
      summary: "The flow units a project can use.",
    },
    {
      name: "AssetsParameter",
      definition: `type AssetsParameter = {
  type: "asset" | "assets";
  label?: string;
  description?: string;
  types?: readonly (keyof ParameterAssets)[];
  optional?: boolean;
};`,
      summary:
        "Assets the user chooses: `asset` is one, from a searchable list or the selection on the map, and `assets` is a group, taken from the selection.",
      description:
        "`assets` starts with what is selected when the script is opened, keeping only the `types` it accepts; `asset` does too, but only when exactly one fits. When two parameters accept the same type, both start empty. There is no `default`. Without `types` it accepts every asset but no customer points: name `customerPoint` to accept them.",
    },
    {
      name: "ParameterAssets",
      definition: `interface ParameterAssets {
  node: NodeAsset;
  link: LinkAsset;
  junction: Junction;
  reservoir: Reservoir;
  tank: Tank;
  pipe: Pipe;
  pump: Pump;
  valve: Valve;
  customerPoint: CustomerPoint;
}`,
      summary:
        "What an `asset` or `assets` parameter can accept. `node` and `link` stand for all their types.",
    },
    {
      name: "LibraryParameter",
      definition: `type LibraryParameter =
  | { type: "curve"; label?: string; description?: string; types?: readonly Curve["type"][]; optional?: boolean }
  | { type: "pattern"; label?: string; description?: string; types?: readonly Pattern["type"][]; optional?: boolean }
  | { type: "pipeMaterial"; label?: string; description?: string; optional?: boolean };`,
      summary:
        "A curve, a pattern or a pipe library material the user picks from the project's library.",
      description:
        "The form lists the ones defined and opens the library to add or change them. `types` limits which are listed: without it, all are. There is no `default`.",
    },
    {
      name: "AcceptedAsset",
      definition:
        "type AcceptedAsset<P> = P extends { types: readonly (infer T extends keyof ParameterAssets)[] } ? ParameterAssets[T] : Asset;",
      summary: "The asset a parameter hands back, narrowed by its `types`.",
    },
    {
      name: "ParameterValues",
      definition: `type ParameterValues<P extends Record<string, Parameter>> = {
  readonly [K in keyof P]: P[K] extends { type: "boolean" }
    ? boolean
    :
        | (P[K] extends { type: "text" }
            ? string
            : P[K] extends { type: "assets" }
              ? readonly AcceptedAsset<P[K]>[]
              : P[K] extends { type: "asset" }
                ? AcceptedAsset<P[K]>
                : P[K] extends { type: "curve" }
                  ? Curve
                  : P[K] extends { type: "pattern" }
                    ? Pattern
                    : P[K] extends { type: "pipeMaterial" }
                      ? PipeMaterial
                      : number)
        | (P[K] extends { optional: true } ? null : never);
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
- **Use a quantity type for a number that has a unit:** the one in \`QuantityUnits\` for the value it is compared with, so \`diameter\` for a pipe and \`tankDiameter\` for a tank. The value is a plain number in the project's unit, so it compares directly with \`pipe.diameter\` and the like, and the form shows the unit: leave it out of the label. Keep \`number\` for everything else: counts, years, factors, percentages, hours, roughness. When it has a unit, say so in the label.
- **Give a default for each unit system,** such as \`{ mm: 300, in: 12 }\`: a plain \`300\` is 300 inches in a project that uses inches. Quote a unit that is not a plain name: \`{ "l/s": 5, "gal/min": 80 }\`.
- **Offer a fixed list with \`options\`** when only some values make sense: the form shows a dropdown instead of a box to type in. \`percent: { type: "number", options: [20, 40, 50, 80], default: 50 }\`. A \`default\` must be one of the options; without one the user has to choose. Text options can have a label: \`{ value: "pipe", label: "Pipes" }\`. For a quantity, give a list per unit and a default for each: \`{ type: "diameter", options: { mm: [100, 150], in: [4, 6] }, default: { mm: 150, in: 6 } }\`. Only text, numbers and quantities can have options.
- **Ask for one asset with \`asset\`**, such as the node to trace from, or a "from" and a "to": \`from: { type: "asset", label: "From", types: ["node"] }\` gives \`values.from\`, the node itself.
- **Ask for a group with \`assets\`** instead of reading \`selection\` when the script works on what the user picks: the form shows what it will run on, and a required one cannot be left empty. For "the selected pipes, or every pipe", make it optional and fall back: \`const pipes = values.pipes ?? network.pipes\`. The list is frozen: copy it before sorting, \`[...values.pipes].sort(...)\`.
- **Let the user pick from the project's libraries with \`curve\`, \`pattern\` and \`pipeMaterial\`** instead of asking for a label as text. The value is the item itself, as \`network.getCurve\`, \`getPattern\` or \`getPipeMaterial\` returns it; where an attribute takes a label, pass \`values.material.label\`. Give \`types\` the kind the script needs: \`{ type: "curve", label: "Pump curve", types: ["pump"] }\`. \`pipeMaterial\` lists the pipe library only, not every name pipes have in \`material\`.
- When the user asks for a threshold, a name or a switch they will want to change between runs, declare it as a parameter instead of hard-coding it.`,
};
