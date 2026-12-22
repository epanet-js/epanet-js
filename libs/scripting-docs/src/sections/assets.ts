import { memberOf, propertyOf } from "../members";
import type { Markdown, Member, SectionDef, TypeDef } from "../types";

const PUMP_DEFINITION = `
  | { type: "power"; power: number | null }
  | { type: "designPointCurve"; designPoint: { flow: number; head: number } }
  | {
      type: "standardCurve";
      /** 3 points: shutoff, design, max flow; left out, the current curve is converted */
      curvePoints?: { flow: number; head: number }[];
    }
  | {
      type: "curveId";
      /** the label of a pump curve */
      curve: string | null;
    }`;

const asset = propertyOf("Asset");
const node = propertyOf("NodeAsset");
const junction = propertyOf("Junction");
const reservoir = propertyOf("Reservoir");
const tank = propertyOf("Tank");
const link = propertyOf("LinkAsset");
const pipe = propertyOf("Pipe");
const pump = propertyOf("Pump");
const valve = propertyOf("Valve");
const customerPoint = propertyOf("CustomerPoint");

const QUALITY = `/** when the run had that water quality analysis */
  waterAge?: number;
  waterTrace?: number;
  chemicalConcentration?: number;`;

const QUALITY_SERIES = '"waterAge" | "waterTrace" | "chemicalConcentration"';

const STATUS_WARNING =
  'statusWarning: "cannot-deliver-flow" | "cannot-deliver-pressure" | "cannot-deliver-head" | null;';

const resultsType = (
  name: string,
  kind: string,
  values: string,
  series: string,
  runWide: string,
  summary: string,
  stringSeries: [string, string][] = [],
): TypeDef => ({
  name,
  definition: `interface ${name} {
  ${values}
  ${QUALITY}
  /** this ${kind} at another timestep; a negative index counts from the end */
  at(index: number): ${name} | null;${stringSeries.map(([property, type]) => `\n  /** \`${property}\` at each entry of network.results.timesteps */\n  series(property: "${property}"): (${type})[] | null;`).join("")}
  /** one value per entry of network.results.timesteps */
  series(property: ${series} | ${QUALITY_SERIES}): number[] | null;${runWide ? `\n  ${runWide}` : ""}
}`,
  summary,
});

const NODE_EXTREMES = `/** lowest and highest over the run and when each first happened, in seconds from the start; the same at every timestep */
  extremes(property: "pressure" | "head"): { min: { value: number; time: number }; max: { value: number; time: number } };
  /** Deprecated: use \`extremes\`, which also says when. Lowest and highest over the run; the same at every timestep */
  readonly stats: { minPressure: number; maxPressure: number; minHead: number; maxHead: number } | null;`;

const nodeResultsType = (
  name: string,
  kind: string,
  values: string,
  series: string,
  summary: string,
): TypeDef => resultsType(name, kind, values, series, NODE_EXTREMES, summary);

const RESULTS_TYPES: TypeDef[] = [
  nodeResultsType(
    "JunctionResults",
    "junction",
    "pressure: number;\n  head: number;\n  demand: number;\n  leakage: number;",
    '"pressure" | "head" | "demand" | "leakage"',
    "A junction's simulation results at one timestep.",
  ),
  nodeResultsType(
    "ReservoirResults",
    "reservoir",
    "pressure: number;\n  head: number;\n  netFlow: number;",
    '"pressure" | "head" | "netFlow"',
    "A reservoir's simulation results at one timestep.",
  ),
  nodeResultsType(
    "TankResults",
    "tank",
    "pressure: number;\n  head: number;\n  level: number;\n  volume: number;\n  netFlow: number;",
    '"pressure" | "head" | "level" | "volume" | "netFlow"',
    "A tank's simulation results at one timestep.",
  ),
  resultsType(
    "PipeResults",
    "pipe",
    'flow: number;\n  velocity: number;\n  headloss: number;\n  unitHeadloss: number;\n  leakage: number;\n  status: "open" | "closed";',
    '"flow" | "velocity" | "headloss" | "unitHeadloss" | "leakage"',
    "",
    "A pipe's simulation results at one timestep.",
    [["status", '"open" | "closed"']],
  ),
  resultsType(
    "PumpResults",
    "pump",
    `flow: number;\n  head: number;\n  setting: number;\n  status: "on" | "off";\n  ${STATUS_WARNING}`,
    '"flow" | "head" | "setting"',
    "/** energy use over the run, as EPANET reports it; the same at every timestep */\n  readonly energy: { utilization: number; averageEfficiency: number; averageKwPerFlowUnit: number; averageKw: number; peakKw: number; averageCostPerDay: number; demandCharge: number } | null;",
    "A pump's simulation results at one timestep.",
    [
      ["status", '"on" | "off"'],
      ["statusWarning", '"cannot-deliver-flow" | "cannot-deliver-head" | null'],
    ],
  ),
  resultsType(
    "ValveResults",
    "valve",
    `flow: number;\n  velocity: number;\n  headloss: number;\n  setting: number;\n  status: "active" | "open" | "closed";\n  ${STATUS_WARNING}`,
    '"flow" | "velocity" | "headloss" | "setting"',
    "",
    "A valve's simulation results at one timestep.",
    [
      ["status", '"active" | "open" | "closed"'],
      [
        "statusWarning",
        '"cannot-deliver-flow" | "cannot-deliver-pressure" | null',
      ],
    ],
  ),
];

const EXTREMES_UNITS =
  "`extremes` gives its values in `network.units[property]` and its times in seconds, as `network.results.timesteps` does. The engine tracks them at every hydraulic step, including the ones between reported timesteps — when a control fires or a tank fills — so a value can be beyond anything `series` shows and its time missing from `timesteps`. `stats` is deprecated: it still works and has the same values, without the times.";

const FLOW_DIRECTION =
  "A positive `flow` runs from the start node to the end node.";

const resultsOf = (
  owner: string,
  kind: string,
  units: string,
  code: string,
): Member =>
  memberOf(owner)({
    name: "results",
    signature: `readonly results: ${owner}Results | null`,
    summary: `This ${kind}'s simulation results at the timestep the user had selected in the app when the script started.`,
    description: `\`at\` reads another timestep and \`series\` one property across the run. \`null\` when there is no simulation, the run has no timesteps, or it did not include this ${kind} — inactive, or added since. Check \`network.results.isStale\` before trusting the numbers. ${units}`,
    throws: [
      "`at` with an index outside the run",
      "`series` with a property it does not list",
      "`The simulation results are no longer available; run the simulation again` when a newer run has replaced the stored results",
    ],
    examples: [{ code }],
  });

const nodeResultsOf = (
  owner: string,
  kind: string,
  units: string,
  code: string,
): Member => {
  const member = resultsOf(owner, kind, `${units} ${EXTREMES_UNITS}`, code);
  return {
    ...member,
    throws: [
      "`extremes` with a property other than `pressure` or `head`",
      ...(member.throws ?? []),
    ],
  };
};

const junctionResults = nodeResultsOf(
  "Junction",
  "junction",
  `Values are in \`network.units[name]\`, except \`demand\`, which is in \`units.actualDemand\`, and \`leakage\`, which is in \`units.flow\`: the flow lost through leaks in the pipes around the junction, \`0\` when there are none. \`demand\` already includes it.`,
  `const low = network.junctions.filter((junction) => junction.results?.pressure <= 20);
console.log(low.length, "junctions at or below 20", network.units.pressure, "at the selected timestep");
const j1 = network.getNode("J1").results;
if (j1) {
  const { min } = j1.extremes("pressure");
  console.log("J1:", j1.pressure, "now,", min.value, "at its lowest,", min.time / 3600, "h into the run");
}`,
);

const reservoirResults = nodeResultsOf(
  "Reservoir",
  "reservoir",
  "Values are in `network.units[name]`.",
  `for (const reservoir of network.reservoirs) {
  console.log(reservoir.label, reservoir.results?.netFlow, network.units.netFlow);
}`,
);

const tankResults = nodeResultsOf(
  "Tank",
  "tank",
  "Values are in `network.units[name]`.",
  `for (const tank of network.tanks) {
  const levels = tank.results?.series("level") ?? [];
  console.log(tank.label, "runs from", Math.min(...levels), "to", Math.max(...levels), network.units.level);
}`,
);

const pipeResults = resultsOf(
  "Pipe",
  "pipe",
  `Values are in \`network.units[name]\`, except \`leakage\`, which is in \`units.flow\`: the flow lost through the pipe's leaks, \`0\` when it has none. ${FLOW_DIRECTION}`,
  `const closed = network.pipes.filter((pipe) => pipe.results?.status === "closed");
console.log(closed.length, "pipes closed at the selected timestep");
const flows = network.getLink("P1").results?.series("flow") ?? [];
console.log("P1 peaks at", Math.max(...flows.map(Math.abs)), network.units.flow);`,
);

const pumpResults = resultsOf(
  "Pump",
  "pump",
  `Values are in \`network.units[name]\`, except \`head\`, which is in \`units.actualHead\`. \`setting\` is the relative speed the engine ran the pump at, like \`pump.speed\`. ${FLOW_DIRECTION} \`energy\` has \`utilization\` and \`averageEfficiency\` in \`units.efficiency\`, \`averageKw\` and \`peakKw\` in \`units.power\`, \`averageKwPerFlowUnit\` in \`units.averageKwPerFlowUnit\`; \`averageCostPerDay\` and \`demandCharge\` are in the project's currency. \`demandCharge\` is the network's, the same for every pump. \`energy\` is \`null\` when the run reported none.`,
  `for (const pump of network.pumps) {
  const energy = pump.results?.energy;
  if (energy) console.log(pump.label, pump.results.status, energy.averageKw, network.units.power, "on", energy.utilization, network.units.efficiency, "of the time");
}`,
);

const valveResults = resultsOf(
  "Valve",
  "valve",
  `Values are in \`network.units[name]\`. \`setting\` is the setting the engine applied, in the unit its kind uses, like \`valve.setting\`. ${FLOW_DIRECTION}`,
  `const struggling = network.valves.filter((valve) => valve.results?.statusWarning);
console.log(struggling.map((valve) => \`\${valve.label}: \${valve.results.statusWarning}\`));`,
);

const READS: SectionDef = {
  id: "assets",
  title: "Assets",
  intro:
    "Every asset is an object of getters. A value the model has not set reads as `null`. Every asset also changes through `set`.",
  types: [
    {
      name: "AssetType",
      definition:
        'type AssetType = "junction" | "reservoir" | "tank" | "pipe" | "pump" | "valve";',
      summary: "The six asset types.",
    },
    {
      name: "Demand",
      definition: "interface Demand { base: number; pattern?: string }",
      summary:
        "One demand category: a base demand and the label of its pattern, absent when it has none.",
    },
    {
      name: "PumpControl",
      definition: `type PumpControl =
  | {
      type: "timed-setting";
      steps: { time: number; status: "on" | "off"; setting: number }[];
    }
  | {
      type: "level-setting";
      tank: Tank;
      on: { level: number; setting: number };
      off: { level: number };
    }
  | {
      type: "variable-speed-pump";
      quantity: "pressure" | "level" | "flow";
      targetAsset: Asset;
      target: number;
      minSpeed: number;
      maxSpeed: number;
      laggedPumps: Pump[];
      schedule: { time: number; target: number }[];
      tankLevels: { tank: Tank; onLevel: number; offLevel: number } | null;
    };`,
      summary:
        "A pump's structured control from the app. Times are in seconds.",
    },
    {
      name: "ValveControl",
      definition: `type ValveControl =
  | {
      type: "flow-modulating-valve";
      sensorLink: LinkAsset;
      controlNode: NodeAsset;
      interpolate: boolean;
      points: { flow: number; pressure: number }[];
    }
  | {
      type: "level-opening";
      tank: Tank;
      level: { open: number; close: number };
      continuous: boolean;
    }
  | {
      type: "valve-timed-setting";
      steps: { time: number; status: "active" | "open" | "closed" | null; setting: number }[];
    };`,
      summary:
        "A valve's structured control from the app. A PRV's is `flow-modulating-valve`: the pressure it holds at `controlNode` for the flow through `sensorLink`, with flows in `units.flow` and pressures in `units.pressure`. A PCV's is `level-opening`: it opens fully when `tank` falls below `level.open` and closes when it rises above `level.close`, keeping its state in between; with `continuous`, its opening instead follows the level, from 100 % at `level.open` down to 0 % at `level.close`. Levels are in `units.level`. A valve of any kind but GPV can instead hold `valve-timed-setting`: from each step's `time`, in seconds from the start of the simulation, the valve takes that step's `setting`, in the unit its kind uses; a `status` of `open` or `closed` fixes the valve fully open or closed from then on instead, and `active` or `null` puts it back to regulating at `setting`. On a PRV with a `targetNode`, only the settings apply, as the pressure to hold at that node, and each `status` is ignored.",
    },
    ...RESULTS_TYPES,
  ],
  members: [
    asset(
      "uid",
      "number",
      "An internal number. Never persist it; address assets by label.",
    ),
    asset(
      "label",
      "string",
      "The name shown in the app and written to INP files.",
    ),
    asset("type", "AssetType", "The asset's type."),
    asset("isNode", "boolean", "Whether it is a junction, reservoir or tank."),
    asset("isLink", "boolean", "Whether it is a pipe, pump or valve."),
    asset(
      "isActive",
      "boolean",
      "Whether it takes part in the simulation, the INP and the review checks.",
    ),
    asset(
      "isSelected",
      "boolean",
      "Whether it is in the user's selection, or the script's after `selection.set`.",
    ),
    asset(
      "geometry",
      "GeoJSON.Point | GeoJSON.LineString",
      "The asset's geometry.",
    ),
    memberOf("Asset")({
      name: "getCustom",
      signature: "getCustom(name: string): string | number | null",
      summary: "A custom attribute's value by its name, or `null`.",
      description:
        "`network.customAttributes(type)` lists the attributes defined for each type.",
    }),
    memberOf("Asset")({
      name: "delete",
      signature: "delete(): void",
      summary: "Deletes the asset, as the app's delete action does.",
      description:
        "Deleting a node deletes the links connected to it. The customer points connected to a deleted junction or pipe stay in the network, disconnected; a deleted junction's demands, the controls that name a deleted asset, and the `[CONTROLS]` lines and `[RULES]` blocks that name one go with it. A node left with only inactive links becomes inactive, and one left with no links active. The asset leaves the network's lists and lookups straight away, and the change reaches the network with the other changes. Reading or changing an asset after deleting it throws, and so does deleting a link its node already took with it.",
      examples: [
        {
          code: `const short = network.pipes.filter((pipe) => pipe.length <= 0.5);
for (const pipe of short) pipe.delete();
console.log(\`Deleted \${short.length} pipes\`);`,
        },
      ],
    }),
    memberOf("Network")({
      name: "addJunction",
      signature:
        "addJunction(position: Position, options: { elevation: number | null; label?: string }): Junction",
      summary:
        "Adds a junction at a position, as drawing one in the app does, and returns it.",
      description: [
        "The junction takes `label` when given, and otherwise the next free label, which a given label leaves free. It has no links, demands or other attributes; set them on the junction it returns. It is not connected to anything, even on a pipe: split the pipe with it through `pipe.split(junction)`.",
        "`elevation` is in `units.elevation`; `null` leaves it blank, as the app does when it has no elevation for the position. To use the ground elevation, look it up first with `network.elevationsAt` and pass each value as it comes back.",
        "The junction joins the network's lists, lookups and spatial queries straight away, and the change reaches the network with the other changes.",
      ].join(" "),
      throws: [
        "`TypeError` when `position` is not a `[lng, lat]` position, `options.elevation` is not a number or `null`, or `options.label` is not a valid name or a node has it already.",
      ],
      examples: [
        {
          title: "Junctions at the ground elevation",
          code: `const positions = [[-4.2, 40.1], [-4.21, 40.1]];
const ground = await network.elevationsAt(positions);
const added = positions.map((position, i) => network.addJunction(position, { elevation: ground[i] }));
console.log(added.map((j) => [j.label, j.elevation].join(": ")).join(", "));`,
        },
      ],
    }),
    memberOf("Network")({
      name: "addReservoir",
      signature:
        "addReservoir(position: Position, options: { elevation: number | null; label?: string; head?: number | null }): Reservoir",
      summary:
        "Adds a reservoir at a position, as drawing one in the app does, and returns it.",
      description:
        "It takes `elevation` and `label` as `network.addJunction` does. `head` is in `units.head`; left out or `null`, it is blank, as when the app draws a reservoir, and `network.validate()` reports it until it is set. The reservoir is not connected to anything; connect it with `network.addPipe` or `pipe.split`.",
      throws: [
        "`TypeError` when `position` is not a `[lng, lat]` position, `options` has a key it does not take, `elevation` or `head` is not a number or `null`, or `label` is not a valid name or a node has it already.",
      ],
      examples: [
        {
          code: `const source = network.addReservoir([-4.2, 40.1], { elevation: 610, head: 640, label: "SOURCE" });
network.addPipe(source, network.getNode("J1"), { diameter: 400 });`,
        },
      ],
    }),
    memberOf("Network")({
      name: "addTank",
      signature:
        "addTank(position: Position, options: { elevation: number | null; label?: string; initialLevel?: number | null; minLevel?: number | null; maxLevel?: number | null; diameter?: number | null }): Tank",
      summary:
        "Adds a tank at a position, as drawing one in the app does, and returns it.",
      description:
        "It takes `elevation` and `label` as `network.addJunction` does. The levels are in `units.level` above the tank's elevation and the diameter in `units.tankDiameter`; any left out or `null` is blank, as when the app draws a tank, and `network.validate()` reports it until it is set. It does not overflow and is fully mixed. It is not connected to anything; connect it with `network.addPipe` or `pipe.split`.",
      throws: [
        "`TypeError` when `position` is not a `[lng, lat]` position, `options` has a key it does not take, `elevation` or a level or the diameter is not a number or `null`, or `label` is not a valid name or a node has it already.",
      ],
      examples: [
        {
          code: `const tank = network.addTank([-4.21, 40.1], { elevation: 650, initialLevel: 3, minLevel: 1, maxLevel: 6, diameter: 20 });
console.log(tank.label, network.validate().status);`,
        },
      ],
    }),
    memberOf("Network")({
      name: "addPipe",
      signature:
        "addPipe(from: NodeAsset | Position, to: NodeAsset | Position, options?: { vertices?: Position[]; label?: string; diameter?: number | null; roughness?: number | null }): Pipe",
      summary:
        "Adds a pipe between two nodes or positions, as drawing one in the app does, and returns it.",
      description: [
        "An end given as a position snaps to what is within 0.1 m of it, whatever the project's units: to the nearest node, or else onto the nearest pipe, which it splits with a new junction. With neither there, it adds a junction at the position. The junctions it adds have the next free label and a blank elevation; call `await network.fillElevations()` once after adding everything to give them the ground elevation, or reach them through the pipe's `startNode` and `endNode`. A split replaces the pipe, as `pipe.split` does, so read it from the network again afterwards. Only the ends snap, not the vertices, and an end given as a node stays on that node.",
        "`vertices` are the bends between the two ends; the line always starts and ends on the nodes, so between two nodes, passing the whole line, ends included, gives the same pipe. With positions, pass only the bends. Its `length` is measured along the line.",
        "The pipe takes `label` when given, and otherwise the next free label. `diameter` and `roughness` default to the project's pipe defaults, not the values in the app's drawing toolbar; `null` leaves them blank, and a blank roughness comes from the pipe library. Set anything else on the pipe it returns.",
        "An inactive node at either end becomes active. The pipe joins the network's lists, lookups and spatial queries straight away, and the change reaches the network with the other changes.",
      ].join(" "),
      throws: [
        "`TypeError` when `from` or `to` is neither a node from the network nor a `[lng, lat]` position, both ends are the same node or a new end is within 0.1 m of the other, `options` has a key it does not take, `vertices` is not an array of `[lng, lat]` positions, `diameter` or `roughness` is not a number or `null`, or `label` is not a valid name or a link has it already.",
      ],
      examples: [
        {
          title: "A branch from the middle of a pipe",
          code: `const pipe = network.getLink("P1");
const middle = pipe.pointAt(pipe.geometryLength / 2);
const branch = network.addPipe(middle, [middle[0], middle[1] + 0.001], { diameter: 100 });
console.log(branch.startNode.links.map((link) => link.label).join(", "));`,
        },
        {
          title: "Pipes from lines, connected where they meet",
          code: `const lines = [
  [[-4.2, 40.1], [-4.205, 40.102], [-4.21, 40.1]],
  [[-4.21, 40.1], [-4.22, 40.1]],
];
for (const line of lines) {
  network.addPipe(line[0], line[line.length - 1], { vertices: line.slice(1, -1), diameter: 150 });
}`,
        },
      ],
    }),
    memberOf("Network")({
      name: "addPump",
      signature: `addPump(from: NodeAsset | Position, to: NodeAsset | Position, options?: { vertices?: Position[]; label?: string; definition?:${PUMP_DEFINITION} }): Pump`,
      summary:
        "Adds a pump between two nodes or positions, as drawing one in the app does, and returns it. It pumps from `from` to `to`.",
      description: [
        "An end given as a position snaps as on `network.addPipe`. When both ends are on one pipe, with no bend between them and no `vertices`, the pump takes the place of the stretch of pipe between them. Customer points connected to that stretch are left disconnected. Otherwise the stretch stays, in parallel with the pump; delete it if the flow must not go around.",
        "`vertices` and `label` work as on `network.addPipe`. `definition` takes what `pump.setDefinition` takes, with the same checks. Left out, the pump has a blank design point, as when the app draws one, and `network.validate()` reports it until it is set.",
        "The pump is on, with no speed, patterns or energy settings; set them on the pump it returns. An inactive node at either end becomes active, and the change reaches the network with the other changes.",
      ].join(" "),
      throws: [
        "`TypeError` when `from` or `to` is neither a node from the network nor a `[lng, lat]` position, both ends are the same node or a new end is within 0.1 m of the other, `options` has a key it does not take, `vertices` is not an array of `[lng, lat]` positions, `definition` is not one `pump.setDefinition` takes, or `label` is not a valid name or a link has it already.",
      ],
      examples: [
        {
          title: "A booster pump on a pipe",
          code: `const pipe = network.getLink("P1");
const [suction, discharge] = [0.45, 0.55].map((f) => pipe.pointAt(pipe.geometryLength * f));
const pump = network.addPump(suction, discharge, { definition: { type: "designPointCurve", designPoint: { flow: 20, head: 40 } } });
console.log(pump.label, pump.startNode.label, pump.endNode.label);`,
        },
      ],
    }),
    memberOf("Network")({
      name: "addValve",
      signature:
        'addValve(from: NodeAsset | Position, to: NodeAsset | Position, options?: { vertices?: Position[]; label?: string; kind?: "prv" | "psv" | "fcv" | "pbv" | "tcv" | "gpv" | "pcv"; setting?: number | null; diameter?: number | null }): Valve',
      summary:
        "Adds a valve between two nodes or positions, as drawing one in the app does, and returns it. For a prv, psv or fcv, `from` to `to` is the direction of the flow it controls.",
      description: [
        "An end given as a position snaps as on `network.addPipe`. When both ends are on one pipe, with no bend between them and no `vertices`, the valve takes the place of the stretch of pipe between them and, unless `diameter` is given, its diameter. Customer points connected to that stretch are left disconnected. Otherwise the stretch stays, in parallel with the valve; delete it if the flow must not go around.",
        "`vertices` and `label` work as on `network.addPipe`. `kind` defaults to a tcv, as when the app draws a valve. `setting` is read in the kind's unit, as with `set`, and `diameter` is in `units.diameter`; either left out or `null` is blank, except a diameter left out when the valve takes the place of a pipe, and `network.validate()` reports it until it is set.",
        "The valve's status is active. Set its status, minor loss, curve and target node on the valve it returns. An inactive node at either end becomes active, and the change reaches the network with the other changes.",
      ].join(" "),
      throws: [
        "`TypeError` when `from` or `to` is neither a node from the network nor a `[lng, lat]` position, both ends are the same node or a new end is within 0.1 m of the other, `options` has a key it does not take, `vertices` is not an array of `[lng, lat]` positions, `kind` is not a valve kind, `setting` or `diameter` is not a number or `null`, or `label` is not a valid name or a link has it already.",
      ],
      examples: [
        {
          title: "A PRV on a pipe",
          code: `const pipe = network.getLink("P1");
const [upstream, downstream] = [0.45, 0.55].map((f) => pipe.pointAt(pipe.geometryLength * f));
const prv = network.addValve(upstream, downstream, { kind: "prv", setting: 40 });
console.log(prv.label, prv.kind, prv.setting, prv.diameter);`,
        },
      ],
    }),
    memberOf("Network")({
      name: "mergeNodes",
      signature: "mergeNodes(source: NodeAsset, target: NodeAsset): NodeAsset",
      summary:
        "Merges two nodes into one at the target's place, as dropping a node on another in the app does, and returns the node that is kept.",
      description: [
        "A tank or reservoir is kept over a junction; otherwise `source` is kept. The kept node keeps its label and attributes, and takes the target's coordinates and elevation; the other node is deleted, and reading it afterwards throws.",
        "The links of both nodes end at the kept node, and their `length` is measured again along the line, replacing a length that was set by hand.",
        "Two junctions' demands are joined on the kept one; a junction merged into a tank or reservoir loses its demands. Customer points on the moved pipes snap to them again, and controls that name the deleted node name the kept one; the `[CONTROLS]` lines and `[RULES]` blocks that name it go, as when deleting it.",
        "The change reaches the network with the other changes.",
      ].join(" "),
      throws: [
        "`TypeError` when `source` or `target` is not a node from the network, they are the same node, or a link joins them.",
      ],
      examples: [
        {
          title: "A tank is kept over a junction",
          code: `const kept = network.mergeNodes(network.getNode("J2"), network.getNode("T1"));
console.log(kept.label, kept.type, kept.links.length);`,
        },
      ],
    }),

    node("coordinates", "Position", "Where the node is."),
    node("elevation", "number | null", "The node's elevation."),
    node("initialQuality", "number | null", "The initial water quality."),
    node(
      "chemicalSourceType",
      '"concen" | "mass" | "flowpaced" | "setpoint" | null',
      "The kind of quality source at the node.",
    ),
    node(
      "chemicalSourceStrength",
      "number | null",
      "The quality source's strength.",
    ),
    node(
      "chemicalSourcePattern",
      "string | null",
      "The label of the quality source's pattern.",
    ),
    node("links", "LinkAsset[]", "The links connected to the node."),
    memberOf("NodeAsset")({
      name: "moveTo",
      signature: "moveTo(position: Position): void",
      summary: "Moves the node to a position, as dragging it in the app does.",
      description: [
        "The ends of its links follow it, their other vertices stay where they are, and their `length` is measured along the new lines. Customer points on those pipes move to the nearest point on the new lines and connect to their nearer junction.",
        "The node keeps its elevation; to use the ground elevation at the new position, look it up with `network.elevationAt` and set it. It does not split a pipe it lands on or merge with a node it lands on: use `pipe.split(node)` or `network.mergeNodes`.",
        "The node reads its new position straight away, spatial queries find it there, and the change reaches the network with the other changes.",
      ].join(" "),
      throws: ["`TypeError` when `position` is not a `[lng, lat]` position."],
      examples: [
        {
          title: "Move a node and take the ground elevation there",
          code: `const node = network.getNode("J1");
const [lng, lat] = node.coordinates;
const position = [lng + 0.001, lat];
node.moveTo(position);
node.set({ elevation: await network.elevationAt(position) });
console.log(JSON.stringify(node.coordinates), node.elevation);`,
        },
      ],
    }),
    memberOf("NodeAsset")({
      name: "replaceWith",
      signature:
        'replaceWith(type: "junction" | "reservoir" | "tank", options?: { elevationFallback?: number | null }): NodeAsset',
      summary:
        "Replaces the node with one of another type at the same place, as drawing a node on top of it in the app does, and returns the new node.",
      description: [
        "The new node takes the next free label for its type, the node's elevation and active state, and its links, customer points and controls; a level control on a tank that becomes something else goes. Its other attributes start blank or at the type's defaults, as when the app draws one, and `network.validate()` reports the blank ones until they are set. A junction's demands and custom attribute values go with it.",
        "`elevationFallback` is in `units.elevation` and is the new node's elevation only when the node has none, as the app uses the ground elevation when drawing on a node without one. To give the new node a different elevation, set it afterwards with `set`.",
        "The node is deleted, and reading it afterwards throws. The change reaches the network with the other changes.",
      ].join(" "),
      throws: [
        "`TypeError` when `type` is not a node type, or `options` has a key other than `elevationFallback` or an `elevationFallback` that is not a number or `null`.",
        "`Error` when the node is of that type already.",
      ],
      examples: [
        {
          title: "Turn a junction into a tank",
          code: `const tank = network.getNode("J1").replaceWith("tank");
tank.set({ initialLevel: 2, minLevel: 0, maxLevel: 5, diameter: 20 });
console.log(tank.label, tank.elevation, tank.links.map((l) => l.label));`,
        },
      ],
    }),

    junction("emitterCoefficient", "number | null", "The emitter coefficient."),
    junction("demands", "Demand[]", "The demand categories."),
    junction(
      "adjustedDemands",
      "Demand[]",
      "The demand categories with the active demand adjustment applied, as a run uses them.",
      "The categories after `network.activeDemandAdjustment` is applied: each `base` multiplied by the factor for the category's pattern, and `pattern` replaced when the adjustment's rule for it applies another one. When no adjustment is active (`network.activeDemandAdjustment` is `null`), it equals `demands`. Change demands through `setDemands`, which writes base demands.",
    ),
    junction(
      "baseDemand",
      "number",
      "The sum of the categories' `base`. Demand from customer points is not included.",
    ),
    junction(
      "customerPoints",
      "CustomerPoint[]",
      "The customer points allocated to the junction.",
    ),
    junctionResults,

    reservoir("head", "number | null", "The reservoir's head."),
    reservoir("headPattern", "string | null", "The label of the head pattern."),
    reservoirResults,

    tank("initialLevel", "number | null", "The initial level."),
    tank("minLevel", "number | null", "The minimum level."),
    tank("maxLevel", "number | null", "The maximum level."),
    tank(
      "diameter",
      "number | null",
      "The tank's diameter, in `units.tankDiameter`.",
    ),
    tank("minVolume", "number | null", "The minimum volume."),
    tank("overflow", "boolean", "Whether the tank can overflow."),
    tank(
      "mixingModel",
      '"mixed" | "2comp" | "fifo" | "lifo"',
      "The mixing model.",
    ),
    tank("mixingFraction", "number | null", "The mixing fraction."),
    tank(
      "bulkReactionCoeff",
      "number | null",
      "The bulk reaction coefficient.",
    ),
    tank("volumeCurve", "string | null", "The label of the volume curve."),
    tankResults,

    link(
      "startNode",
      "NodeAsset",
      "The start node. Positive flow runs start → end.",
    ),
    link("endNode", "NodeAsset", "The end node."),
    link("length", "number", "The stored length, in `units.length`."),
    link(
      "geometryLength",
      "number",
      "The length measured along the drawn line, in `units.length`.",
    ),
    link("vertices", "Position[]", "The intermediate points of the line."),
    memberOf("LinkAsset")({
      name: "pointAt",
      signature: "pointAt(distance: number): Position",
      summary: "The point that far along the line, in the project length unit.",
    }),
    memberOf("LinkAsset")({
      name: "setActive",
      signature: "setActive(isActive: boolean): void",
      summary:
        "Activates or deactivates the link, as the app's activate and deactivate actions do.",
      description:
        "Its end nodes follow: activating a link activates both of them, and deactivating one deactivates each end node left with no other active link. Nodes have no `setActive`; they change only through their links. The link and its nodes read the new state straight away, and the change reaches the network with the other changes.",
      throws: ["`TypeError` when `isActive` is not a boolean."],
      examples: [
        {
          code: `const pipe = network.getLink("P1");
pipe.setActive(false);
console.log(pipe.isActive, pipe.startNode.isActive);`,
        },
      ],
    }),
    memberOf("LinkAsset")({
      name: "reverse",
      signature: "reverse(): void",
      summary:
        "Swaps the link's start and end nodes and reverses its line, as the app's reverse action does.",
      description:
        "Positive flow then runs from the new start node to the new end node, so a pump, a check-valve pipe or a valve works the other way round. A valve's flow-modulating control goes back to sensing the valve itself and holding pressure at its new end node. The link reads the new ends straight away, and the change reaches the network with the other changes.",
      examples: [
        {
          code: `const pump = network.getLink("PU1");
pump.reverse();
console.log(pump.startNode.label, pump.endNode.label);`,
        },
      ],
    }),
    memberOf("LinkAsset")({
      name: "redraw",
      signature:
        "redraw(from: NodeAsset, to: NodeAsset, options?: { vertices?: Position[] }): LinkAsset",
      summary:
        "Draws the link again between two nodes, as the app's redraw action does, and returns it.",
      description: [
        "The link keeps its label and attributes, and runs from `from` through `vertices` to `to`; left out, `vertices` draws a straight line. To keep an end where it is, pass the link's own node, as `link.redraw(link.startNode, node)` does; swapping the ends reverses the link. A pipe's `length` is measured along the new line.",
        "It does not split a pipe an end lands on: split it with `pipe.split(node)` first and redraw onto that node. The nodes the link leaves stay in the network, and a node left with only inactive links becomes inactive. Customer points on a pipe move to the nearest point on the new line and connect to its nearer junction, or are disconnected when neither end is a junction.",
        "The link reads its new ends and line straight away, and the change reaches the network with the other changes.",
      ].join(" "),
      throws: [
        "`TypeError` when `from` or `to` is not a node from the network, both are the same node, `options` has a key other than `vertices`, or `vertices` is not an array of `[lng, lat]` positions.",
      ],
      examples: [
        {
          title: "Move a pipe's end to a new junction",
          code: `const pipe = network.getLink("P1");
const [lng, lat] = pipe.endNode.coordinates;
const end = network.addJunction([lng + 0.001, lat], { elevation: pipe.endNode.elevation });
pipe.redraw(pipe.startNode, end);
console.log(pipe.endNode.label, pipe.length);`,
        },
      ],
    }),

    pipe(
      "diameter",
      "number | null",
      "The pipe's diameter, in `units.diameter`.",
    ),
    pipe(
      "roughness",
      "number | null",
      "The pipe's own roughness, often `null`. Not what the engine gets: read `appliedRoughness`.",
    ),
    pipe(
      "appliedRoughness",
      "number | null",
      "What EPANET receives: the pipe's own value, else the pipe library's for its material and age, else `null`.",
      "When both this and `roughness` are `null` the INP carries `MISSING`.",
    ),
    pipe(
      "roughnessSource",
      '"pipe" | "library" | null',
      "Where `appliedRoughness` came from.",
    ),
    pipe("minorLoss", "number | null", "The minor loss coefficient."),
    pipe(
      "leakArea",
      "number | null",
      "The area of leak openings, in mm² per 100 m of pipe (per 100 ft with US units). `null` or `0` is no leak.",
    ),
    pipe(
      "leakExpansion",
      "number | null",
      "How much the leak area grows per unit of pressure head, in mm² per m of head (per ft with US units). `null` or `0` keeps it fixed.",
    ),
    pipe("status", '"open" | "closed" | "cv"', "The initial status."),
    pipe("material", "string | null", "The pipe's material."),
    pipe("year", "number | null", "The year the pipe was installed."),
    pipe(
      "bulkReactionCoeff",
      "number | null",
      "The bulk reaction coefficient.",
    ),
    pipe(
      "wallReactionCoeff",
      "number | null",
      "The wall reaction coefficient.",
    ),
    pipe(
      "customerPoints",
      "CustomerPoint[]",
      "The customer points connected to the pipe.",
    ),
    memberOf("Pipe")({
      name: "split",
      signature: "split(node: NodeAsset): [Pipe, Pipe]",
      summary:
        "Splits the pipe with a node, moving the node to the point on the pipe nearest to it, as dropping a node on a pipe in the app does, and returns the two pipes.",
      description: [
        "The node keeps its label, elevation and attributes; its own links follow it to the new place. To split with a new junction, add it first with `network.addJunction`.",
        "The pipe is replaced by two: `pipes[0]` runs from its start node to the node and keeps its label, and `pipes[1]` runs on to its end node under a new label. Both keep its attributes and active state, and their `length` is measured along the line. The split pipe is deleted, and reading it afterwards throws.",
        "Customer points on the pipe connect to the nearer of the two, and controls that name the pipe name `pipes[0]`. The change reaches the network with the other changes.",
      ].join(" "),
      throws: [
        "`TypeError` when `node` is not a node from the network.",
        "`Error` when the node is an end of the pipe, or its nearest point on the pipe is an end; join it to that end with `network.mergeNodes` instead.",
      ],
      examples: [
        {
          title: "A tee at the middle of a pipe, at the ground elevation",
          code: `const pipe = network.getLink("P1");
const middle = pipe.pointAt(pipe.geometryLength / 2);
const [ground] = await network.elevationsAt([middle]);
const tee = network.addJunction(middle, { elevation: ground, label: "TEE" });
const pipes = pipe.split(tee);
console.log(tee.label, pipes.map((p) => p.label));`,
        },
      ],
    }),
    pipeResults,

    pump("status", '"on" | "off"', "The initial status."),
    pump(
      "definitionType",
      '"power" | "designPointCurve" | "standardCurve" | "curveId"',
      "How the pump is defined.",
    ),
    pump("power", "number | null", "The pump's power, for a power pump."),
    pump(
      "curvePoints",
      "{ flow: number; head: number }[] | null",
      "The pump curve's points, however the pump is defined.",
    ),
    pump(
      "designPoint",
      "{ flow: number; head: number } | null",
      "The single point of a one-point curve, else `null`.",
    ),
    pump(
      "curve",
      "string | null",
      'The library curve\'s label when `definitionType === "curveId"`, else `null`.',
    ),
    pump("speed", "number | null", "The relative speed."),
    pump("speedPattern", "string | null", "The label of the speed pattern."),
    pump(
      "efficiencyCurve",
      "string | null",
      "The label of the efficiency curve.",
    ),
    pump("energyPrice", "number | null", "The energy price."),
    pump(
      "energyPricePattern",
      "string | null",
      "The label of the energy price pattern.",
    ),
    pump(
      "control",
      "PumpControl | null",
      "The pump's structured control from the app.",
      "Pump controls are here, not in `network.rawControls`. Read both before judging why a pump is off.",
    ),
    pumpResults,

    valve(
      "kind",
      '"prv" | "psv" | "fcv" | "pbv" | "tcv" | "gpv" | "pcv"',
      "The valve's kind.",
    ),
    valve(
      "setting",
      "number | null",
      "The setting, in the unit its kind uses.",
    ),
    valve(
      "diameter",
      "number | null",
      "The valve's diameter, in `units.diameter`.",
    ),
    valve("minorLoss", "number | null", "The minor loss coefficient."),
    valve("status", '"active" | "open" | "closed"', "The initial status."),
    valve("curve", "string | null", "The label of the valve's curve."),
    valve(
      "targetNode",
      "NodeAsset | null",
      "A PRV's remote set-point node, or `null`.",
    ),
    valve(
      "control",
      "ValveControl | null",
      "The valve's structured control from the app.",
      "Valve controls are here, not in `network.rawControls`. A valve holds one control. Every kind but GPV takes a `valve-timed-setting` control; a PRV can take a `flow-modulating-valve` one instead and a PCV a `level-opening` one. A GPV takes none.",
    ),
    valveResults,

    customerPoint("uid", "number", "An internal number. Never persist it."),
    customerPoint("label", "string", "The customer point's label."),
    customerPoint("type", '"customerPoint"', 'Always `"customerPoint"`.'),
    customerPoint("isSelected", "boolean", "Whether it is in the selection."),
    customerPoint("coordinates", "Position", "Where the customer is."),
    customerPoint("geometry", "GeoJSON.Point", "The point's geometry."),
    customerPoint("demands", "Demand[]", "The demand categories."),
    customerPoint(
      "adjustedDemands",
      "Demand[]",
      "The demand categories with the active demand adjustment applied, as a run uses them.",
      "The categories after `network.activeDemandAdjustment` is applied: each `base` multiplied by the factor for the category's pattern, and `pattern` replaced when the adjustment's rule for it applies another one. When no adjustment is active (`network.activeDemandAdjustment` is `null`), it equals `demands`.",
    ),
    customerPoint(
      "demand",
      "number",
      "The sum of the categories' `base`, in `units.customerDemand`.",
    ),
    customerPoint(
      "isConnected",
      "boolean",
      "Whether it is allocated to a pipe. A disconnected point contributes no demand.",
    ),
    customerPoint("pipe", "Pipe | null", "The pipe it is allocated to."),
    customerPoint(
      "junction",
      "Junction | null",
      "The junction its demand goes to.",
    ),
    customerPoint(
      "snapPoint",
      "Position | null",
      "The point on the pipe it connects at.",
    ),
    memberOf("CustomerPoint")({
      name: "connectTo",
      signature: "connectTo(pipe: Pipe): void",
      summary:
        "Connects the customer point to a pipe, at the point on the pipe nearest to it, as the app's connect action does.",
      description:
        "Its demand goes to the nearer of the pipe's junction ends; a pipe with one junction end sends it there. A point that is already connected moves to the new pipe. The point reads the new `pipe`, `junction` and `snapPoint` straight away, and the change reaches the network with the other changes.",
      throws: [
        "`TypeError` when `pipe` is not a pipe from the network, or neither of its ends is a junction.",
      ],
      examples: [
        {
          code: `const point = network.getCustomerPoint("CP2");
point.connectTo(network.getLink("P2"));
console.log(point.pipe.label, point.junction.label, point.snapPoint);`,
        },
      ],
    }),
    memberOf("CustomerPoint")({
      name: "disconnect",
      signature: "disconnect(): void",
      summary:
        "Disconnects the customer point from its pipe, as the app's disconnect action does.",
      description:
        "The point keeps its place and its demands, which reach no junction until it is connected again. Disconnecting a point that is not connected changes nothing. The point reads the change straight away, and the change reaches the network with the other changes.",
      examples: [
        {
          code: `const point = network.getCustomerPoint("CP1");
point.disconnect();
console.log(point.isConnected, point.junction);`,
        },
      ],
    }),
    memberOf("CustomerPoint")({
      name: "delete",
      signature: "delete(): void",
      summary:
        "Deletes the customer point and its demands, as the app's delete action does.",
      description:
        "The point leaves the network's lists and lookups straight away, and the change reaches the network with the other changes. Reading or changing it after deleting it throws.",
      examples: [
        {
          code: `for (const point of network.customerPoints) {
  if (!point.isConnected) point.delete();
}`,
        },
      ],
    }),
    memberOf("CustomerPoint")({
      name: "getCustom",
      signature: "getCustom(name: string): string | number | null",
      summary: "A custom attribute's value by its name, or `null`.",
    }),
  ],
};

const CLEARS = "null clears it";

const EMPTIES = "null leaves it empty, which network review reports";

const BY_CURVE = "refused while the tank has a volume curve";

const NODE_CHANGES = `  /** ${EMPTIES} */
  elevation?: number | null;
  /** ${CLEARS} */
  initialQuality?: number | null;`;

const BY_LABEL =
  "Patterns and curves are named by label, and must be of the type the attribute takes.";

const LABEL_RULE =
  "A label is unique among the nodes or among the links, ignoring case, and is up to 64 bytes of Latin-1 characters with no spaces or semicolons. The old label stops finding the asset straight away; to swap two labels, go through a third.";

const setOf = (
  owner: string,
  changes: string,
  example: string,
  notes: Markdown[] = [],
): Member =>
  memberOf(owner)({
    name: "set",
    signature: `set(changes: {
  label?: string;
${changes}
}): void`,
    summary: `Changes the ${owner.toLowerCase()}'s attributes, in the same units its getters read them.`,
    description: [
      "The asset reads the new values straight away. The changes reach the network when the script finishes, as one change the user can undo; if the script throws, none of them do. Leave out an attribute to keep its value.",
      LABEL_RULE,
      ...notes,
    ].join(" "),
    throws: [
      "`TypeError` when `changes` names an attribute it cannot set, or gives a value of the wrong type. For an attribute another method changes, the message names that method.",
      "`TypeError` when `label` is not a valid label, or another asset has it.",
    ],
    examples: [{ code: example }],
  });

const QUALITY_SOURCE_BY =
  "The quality source changes through `setQualitySource`.";

const setQualitySourceOf = (owner: string, label: string): Member =>
  memberOf(owner)({
    name: "setQualitySource",
    signature: `setQualitySource(source: {
  type: "concen" | "mass" | "flowpaced" | "setpoint";
  /** left out, the source has no strength */
  strength?: number | null;
  /** the label of a qualitySourceStrength pattern; left out, the source has none */
  pattern?: string | null;
} | null): void`,
    summary: `Replaces the ${owner.toLowerCase()}'s quality source as a whole, or removes it with \`null\`.`,
    description:
      'What `source` leaves out is cleared, not kept: `{ type: "concen" }` drops the strength and pattern it had. The new source reads straight away through `chemicalSourceType`, `chemicalSourceStrength` and `chemicalSourcePattern`, and reaches the network with the other changes.',
    throws: [
      "`TypeError` when `source` has no `type`, names a field it does not take, or gives a value of the wrong type.",
    ],
    examples: [
      {
        code: `network.getNode("${label}").setQualitySource({ type: "concen", strength: 1.5 });
network.getNode("${label}").setQualitySource(null);`,
      },
    ],
  });

const SET_VOLUME_CURVE: Member = memberOf("Tank")({
  name: "setVolumeCurve",
  signature: "setVolumeCurve(label: string | null): void",
  summary:
    "Gives the tank a volume curve by its label, or removes it with `null`.",
  description:
    "The curve must be a volume curve with points. The tank takes `minLevel` and `maxLevel` from the curve's first and last depths, and `minVolume` from its first volume. While the tank has a curve, `set` refuses those three and `diameter`, as the curve decides them. With `null` the tank keeps the values and is sized by its `diameter` again.",
  throws: [
    "`TypeError` when `label` is not the label of a volume curve, or the curve has no points.",
  ],
  examples: [
    {
      code: `const tank = network.getNode("T1");
tank.setVolumeCurve("VOLUME");
console.log(tank.minLevel, tank.maxLevel, tank.minVolume);`,
    },
  ],
});

const SET_DEFINITION: Member = memberOf("Pump")({
  name: "setDefinition",
  signature: `setDefinition(definition:${PUMP_DEFINITION}
): void`,
  summary:
    "Changes how the pump is defined, as the pump type selector in the app does.",
  description:
    "Each type takes its own data, in the same units the getters read it. `type` takes the values `definitionType` reads. A `standardCurve` without `curvePoints` converts a design point the way the app does — shutoff at 1.33 times the design head, max flow at twice the design flow — and otherwise keeps the points the pump has. A library curve stops applying once the pump uses another type. A curve with problems, such as heads that do not fall, is kept and reported by network review.",
  throws: [
    "`TypeError` when `type` is not one of the four, the data the type needs is missing, a field belongs to another type, or a value has the wrong shape.",
  ],
  examples: [
    {
      code: `const pump = network.getLink("PU2");
pump.setDefinition({ type: "standardCurve" });
console.log(pump.curvePoints);
network.getLink("PU3").setDefinition({ type: "designPointCurve", designPoint: { flow: 20, head: 40 } });`,
    },
  ],
});

const SET_CONTROL: Member = memberOf("Pump")({
  name: "setControl",
  signature: `setControl(control:
  | {
      type: "timed-setting";
      /** times in seconds from 0, each later than the one before */
      steps: { time: number; status: "on" | "off"; setting: number }[];
    }
  | {
      type: "level-setting";
      tank: Tank;
      /** levels in units.level, on below off */
      on: { level: number; setting: number };
      off: { level: number };
    }
  | {
      type: "variable-speed-pump";
      /** a node, a pipe, or this pump */
      targetAsset: Asset;
      /** left out, it follows targetAsset: "level" for a tank, "pressure" for another node, "flow" for a pipe or this pump */
      quantity?: "pressure" | "level" | "flow";
      target: number;
      minSpeed: number;
      maxSpeed: number;
      /** other pumps; left out, none */
      laggedPumps?: Pump[];
      /** times in seconds from 0, each later than the one before; left out, none */
      schedule?: { time: number; target: number }[];
      /** the target tank when targetAsset is a tank; left out or null, none */
      tankLevels?: { tank: Tank; onLevel: number; offLevel: number } | null;
    }
  | null
): void`,
  summary:
    "Replaces the pump's control as a whole, or removes it with `null`, as the controls section in the app does.",
  description:
    "Takes the shape `control` reads, so a script can read the control, change it and write it back. Assets are passed as the objects the network hands out. Like the app, setting a control clears `speedPattern`; removing one leaves it. Levels should lie between the tank's `minLevel` and `maxLevel` when it has them. Times out of order, a negative setting, levels out of range, an on level not below the off level, and speeds out of range are kept and reported by network review. The new control reads straight away and reaches the network with the other changes.",
  throws: [
    "`TypeError` when `type` is not one of the three, a field belongs to another type, an asset is not of the kind the field takes, or `quantity` does not match `targetAsset`.",
  ],
  examples: [
    {
      code: `const pump = network.getLink("PU1");
pump.setControl({ type: "level-setting", tank: network.getNode("T1"), on: { level: 1, setting: 1 }, off: { level: 4 } });
const booster = network.getLink("PU3");
if (booster.control?.type === "variable-speed-pump") {
  booster.setControl({ ...booster.control, maxSpeed: 1.1 });
}`,
    },
  ],
});

const setDemandsOf = (owner: string, unit: string, example: string): Member =>
  memberOf(owner)({
    name: "setDemands",
    signature: `setDemands(demands: {
  /** in ${unit} */
  base: number;
  /** the label of a demand pattern; left out or null, the demand has none */
  pattern?: string | null;
}[]): void`,
    summary: `Replaces every demand category of the ${owner === "CustomerPoint" ? "customer point" : owner.toLowerCase()}, or removes them all with \`[]\`.`,
    description:
      "Takes the same shape `demands` reads, so a script can read the categories, change them and write them back. The new categories read straight away and reach the network with the other changes.",
    throws: [
      "`TypeError` when `demands` is not a list, a category is not an object, `base` is not a number, `pattern` is not the label of a demand pattern, or a category has another field.",
    ],
    examples: [{ code: example }],
  });

export const setCustomOf = (owner: string, example: string): Member =>
  memberOf(owner)({
    name: "setCustom",
    signature: "setCustom(name: string, value: string | number | null): void",
    summary:
      "Sets a custom attribute's value by its name, the way `getCustom` reads it.",
    description:
      'A number attribute takes a number and a text attribute a string; `null` clears either, and so does `""` for text. The value reads straight away and reaches the network with the other changes.',
    throws: [
      "`TypeError` when no custom attribute of this type has that name, or the value does not match the attribute's type.",
    ],
    examples: [{ code: example }],
  });

const SET_CUSTOMER_POINT: Member = memberOf("CustomerPoint")({
  name: "set",
  signature: `set(changes: {
  label?: string;
}): void`,
  summary: "Changes the customer point's label.",
  description:
    "A label is unique among the customer points, ignoring case, and is up to 64 characters. The customer point reads the new label straight away and the old one stops finding it; the change reaches the network with the other changes.",
  throws: [
    "`TypeError` when `changes` names anything else, `label` is not a valid label, or another customer point has it.",
  ],
  examples: [
    { code: `network.getCustomerPoint("CP1").set({ label: "CP-NORTH" });` },
  ],
});

const EDITS_AFTER: [owner: string, name: string, added: Member][] = [
  ["CustomerPoint", "getCustom", SET_CUSTOMER_POINT],
  [
    "Asset",
    "getCustom",
    setCustomOf(
      "Asset",
      `const junction = network.getNode("J1");
junction.setCustom("Zone", "NORTH");
console.log(junction.getCustom("Zone"));`,
    ),
  ],
  [
    "CustomerPoint",
    "getCustom",
    setCustomOf(
      "CustomerPoint",
      `network.getCustomerPoint("CP1").setCustom("Use", "RESIDENTIAL");`,
    ),
  ],
  [
    "CustomerPoint",
    "getCustom",
    setDemandsOf(
      "CustomerPoint",
      "units.customerDemand",
      `network.getCustomerPoint("CP1").setDemands([{ base: 0.3 }]);`,
    ),
  ],
];

const editsAfter = (member: Member): Member[] =>
  EDITS_AFTER.filter(
    ([owner, name]) => member.owner === owner && member.name === name,
  ).map(([, , added]) => added);

const SET_KIND: Member = memberOf("Valve")({
  name: "setKind",
  signature:
    'setKind(kind: "prv" | "psv" | "fcv" | "pbv" | "tcv" | "gpv" | "pcv"): void',
  summary: "Changes the valve's kind.",
  description:
    "The valve drops its curve when the new kind takes a different one: a gpv takes a headloss curve, a pcv a valve curve, the others none. `setting` keeps its number, which the new kind reads in its own unit, and a target node only applies while the valve is a prv. Set the curve or setting afterwards with `set`.",
  throws: ["`TypeError` when `kind` is not a valve kind."],
  examples: [
    {
      code: `const valve = network.getLink("V1");
valve.setKind("fcv");
valve.set({ setting: 12 });`,
    },
  ],
});

const SET_VALVE_CONTROL: Member = memberOf("Valve")({
  name: "setControl",
  signature: `setControl(control:
  | {
      type: "flow-modulating-valve";
      /** left out, this valve */
      sensorLink?: LinkAsset;
      /** left out, the end node of the valve */
      controlNode?: NodeAsset;
      /** left out, true: the pressure between two points follows the line between them; false, it holds the last point reached */
      interpolate?: boolean;
      /** at least two; flows in units.flow from 0, each higher than the one before; pressures in units.pressure, above 0 */
      points: { flow: number; pressure: number }[];
    }
  | {
      type: "level-opening";
      tank: Tank;
      /** levels in units.level, within minLevel and maxLevel of the tank, open below close */
      level: { open: number; close: number };
      /** left out, false: fully open below level.open, closed above level.close; true, the opening follows the level between the two */
      continuous?: boolean;
    }
  | {
      type: "valve-timed-setting";
      /** times in seconds from 0, each later than the one before; status left out or null, none; settings in the unit of the valve kind, not negative */
      steps: { time: number; status?: "active" | "open" | "closed" | null; setting: number }[];
    }
  | null
): void`,
  summary:
    "Replaces a valve's control as a whole, or removes it with `null`, as the controls section in the app does.",
  description:
    "Every kind but GPV takes `valve-timed-setting`; a PRV also takes `flow-modulating-valve` and a PCV `level-opening`. A valve holds one control, so the new one replaces whichever it had. Takes the shape `control` reads, so a script can read the control, change it and write it back. Assets are passed as the objects the network hands out. `setting` and `targetNode` keep their values, though a continuous `level-opening` control drives the PCV's opening in the simulation instead of `setting`. Points that break the rule in `points`, levels out of the tank's range, an open level not below the close level, and steps with times out of order or a negative setting are kept and reported by network review. The new control reads straight away and reaches the network with the other changes.",
  throws: [
    "`TypeError` when the valve is a gpv, `type` is not one its kind takes, a field is not one it sets, `sensorLink` is not a link, `controlNode` is not a node, `tank` is not a tank, or a step is not `{ time, status, setting }`.",
  ],
  examples: [
    {
      code: `const valve = network.getLink("V1");
valve.setKind("prv");
valve.setControl({ type: "flow-modulating-valve", points: [{ flow: 0, pressure: 25 }, { flow: 40, pressure: 35 }] });
valve.setControl({ ...valve.control, controlNode: network.getNode("J1") });`,
    },
    {
      code: `const inlet = network.getLink("V1");
inlet.setKind("pcv");
inlet.setControl({ type: "level-opening", tank: network.getNode("T1"), level: { open: 1, close: 4 } });
inlet.setControl({ ...inlet.control, continuous: true });`,
    },
    {
      code: `const valve = network.getLink("V1");
valve.setControl({ type: "valve-timed-setting", steps: [{ time: 0, setting: 30 }, { time: 6 * 3600, setting: 45 }, { time: 22 * 3600, status: "closed", setting: 45 }] });`,
    },
  ],
});

const EDITS_BEFORE = new Map<Member, Member[]>([
  [
    junctionResults,
    [
      setOf(
        "Junction",
        `${NODE_CHANGES}
  /** ${CLEARS} */
  emitterCoefficient?: number | null;`,
        `network.getNode("J1").set({ elevation: 12, emitterCoefficient: null });`,
        ["The demands change through `setDemands`.", QUALITY_SOURCE_BY],
      ),
      setDemandsOf(
        "Junction",
        "units.baseDemand",
        `network.getNode("J1").setDemands([{ base: 5 }, { base: 2 }]);`,
      ),
      setQualitySourceOf("Junction", "J1"),
    ],
  ],
  [
    reservoirResults,
    [
      setOf(
        "Reservoir",
        `${NODE_CHANGES}
  /** ${EMPTIES} */
  head?: number | null;
  /** the label of a reservoirHead pattern; ${CLEARS} */
  headPattern?: string | null;`,
        `network.getNode("R1").set({ head: 60 });`,
        [BY_LABEL, QUALITY_SOURCE_BY],
      ),
      setQualitySourceOf("Reservoir", "R1"),
    ],
  ],
  [
    tankResults,
    [
      setOf(
        "Tank",
        `${NODE_CHANGES}
  /** ${EMPTIES} */
  initialLevel?: number | null;
  /** ${BY_CURVE}; ${EMPTIES} */
  minLevel?: number | null;
  /** ${BY_CURVE}; ${EMPTIES} */
  maxLevel?: number | null;
  /** in units.tankDiameter; ${BY_CURVE}; ${EMPTIES} */
  diameter?: number | null;
  /** ${BY_CURVE}; ${CLEARS} */
  minVolume?: number | null;
  overflow?: boolean;
  mixingModel?: "mixed" | "2comp" | "fifo" | "lifo";
  /** ${CLEARS} */
  mixingFraction?: number | null;
  /** ${CLEARS} */
  bulkReactionCoeff?: number | null;`,
        `network.getNode("T1").set({ initialLevel: 2, overflow: true });`,
        [
          "The volume curve changes through `setVolumeCurve`.",
          QUALITY_SOURCE_BY,
        ],
      ),
      SET_VOLUME_CURVE,
      setQualitySourceOf("Tank", "T1"),
    ],
  ],
  [
    pipeResults,
    [
      setOf(
        "Pipe",
        `  /** in units.diameter; ${EMPTIES} */
  diameter?: number | null;
  /** in units.length; ${EMPTIES} */
  length?: number | null;
  /** null drops the value set on the pipe, so the pipe library applies */
  roughness?: number | null;
  /** ${CLEARS} */
  minorLoss?: number | null;
  /** in mm² per 100 m of pipe (100 ft with US units); ${CLEARS} */
  leakArea?: number | null;
  /** in mm² per m of head (ft with US units); ${CLEARS} */
  leakExpansion?: number | null;
  status?: "open" | "closed" | "cv";
  /** ${CLEARS} */
  bulkReactionCoeff?: number | null;
  /** ${CLEARS} */
  wallReactionCoeff?: number | null;
  /** the pipe library applies its roughness when the pipe has none; ${CLEARS} */
  material?: string | null;
  /** a whole number; ${CLEARS} */
  year?: number | null;`,
        `const pipe = network.getLink("P1");
pipe.set({ diameter: 150, status: "closed" });
console.log(pipe.diameter, network.units.diameter, pipe.status);`,
      ),
    ],
  ],
  [
    pumpResults,
    [
      setOf(
        "Pump",
        `  status?: "on" | "off";
  /** ${CLEARS} */
  speed?: number | null;
  /** the label of a pumpSpeed pattern; ${CLEARS} */
  speedPattern?: string | null;
  /** the label of an efficiency curve; ${CLEARS} */
  efficiencyCurve?: string | null;
  /** ${CLEARS} */
  energyPrice?: number | null;
  /** the label of an energyPrice pattern; ${CLEARS} */
  energyPricePattern?: string | null;`,
        `network.getLink("PU1").set({ status: "off" });`,
        [
          BY_LABEL,
          "The definition changes through `setDefinition`, the control through `setControl`.",
        ],
      ),
      SET_DEFINITION,
      SET_CONTROL,
    ],
  ],
  [
    valveResults,
    [
      setOf(
        "Valve",
        `  /** in units.diameter; ${EMPTIES} */
  diameter?: number | null;
  /** in the unit of the valve kind; ${EMPTIES} */
  setting?: number | null;
  /** ${CLEARS} */
  minorLoss?: number | null;
  status?: "active" | "open" | "closed";
  /** the label of a headloss curve for a gpv, or a valve curve for a pcv; ${CLEARS} */
  curve?: string | null;
  /** a prv only: a node from targetNodeOptions(); ${CLEARS} */
  targetNode?: NodeAsset | null;`,
        `network.getLink("V1").set({ setting: 45 });`,
        [
          BY_LABEL,
          "The kind changes through `setKind`, the control through `setControl`.",
        ],
      ),
      SET_KIND,
      SET_VALVE_CONTROL,
    ],
  ],
]);

export const SECTION: SectionDef = {
  ...READS,
  members: (READS.members ?? []).flatMap((member) => [
    ...(EDITS_BEFORE.get(member) ?? []),
    member,
    ...editsAfter(member),
  ]),
};
