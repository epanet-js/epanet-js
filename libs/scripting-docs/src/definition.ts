import { SCRIPT_API_VERSION } from "./api-version";
import { exampleScripts, exampleSource } from "./example-scripts";
import { GLOBALS, INTERFACES } from "./interfaces";
import { SECTION as ASSETS } from "./sections/assets";
import { SECTION as COLLECTIONS } from "./sections/collections";
import { SECTION as EXPORT } from "./sections/export";
import { SECTION as CONTROLS_AND_ATTRIBUTES } from "./sections/controls-and-attributes";
import { SECTION as PIPE_LIBRARY } from "./sections/pipe-library";
import { SECTION as CUSTOM_ATTRIBUTES } from "./sections/custom-attributes";
import { SECTION as CURVES } from "./sections/curves";
import { SECTION as PATTERNS } from "./sections/patterns";
import { SECTION as DEMAND_ADJUSTMENTS } from "./sections/demand-adjustments";
import { SECTION as PARAMETERS } from "./sections/parameters";
import {
  COLLECTIONS_SECTION,
  CONSOLE_SECTION,
  ERRORS_SECTION,
  MAP_SECTION,
  SELECTION_SECTION,
  UI_SECTION,
} from "./sections/output";
import { SECTION as OVERVIEW } from "./sections/overview";
import {
  INTERFACES as RESULTS_INTERFACES,
  SECTION as RESULTS,
} from "./sections/results";
import { SECTION as REVIEW } from "./sections/review";
import { SECTION as SCRIPT_RUNS } from "./sections/script-runs";
import { SECTION as SPATIAL } from "./sections/spatial";
import { SECTION as TOPOLOGY } from "./sections/topology";
import { SECTION as ZONES } from "./sections/zones";
import { numberSections } from "./outline";
import { featuresOf, isShownWith, type ScriptingFeature } from "./features";
import type {
  Chapter,
  Markdown,
  ScriptingDocs,
  Section,
  SectionDef,
} from "./types";

const LISTED_EDITS =
  "Change assets only with `asset.set(...)` for the label and the attributes its `Changes` type lists, a customer point's label with `customerPoint.set(...)`, a zone's label with `zone.set(...)` and delete one with `zones.delete(...)`, custom attributes with `setCustom(...)`, the demands of a junction or customer point with `setDemands(...)`, a node's quality source with `setQualitySource(...)`, a tank's volume curve with `setVolumeCurve(...)`, a pump's definition with `setDefinition(...)` and its control with `setControl(...)`, and a valve's kind with `setKind(...)` and its control with `setControl(...)`. Add patterns with `network.addPattern(...)`, change one with `pattern.set(...)` and delete one with `network.deletePattern(...)`, and add curves with `network.addCurve(...)`, change one with `curve.set(...)` and delete one with `network.deleteCurve(...)`. Add pipe library materials with `network.addPipeMaterial(...)`, change one with `material.set(...)` and delete one with `network.deletePipeMaterial(...)`. Replace the `[CONTROLS]` lines with `network.setRawControls(...)` and the `[RULES]` blocks with `network.setRawRules(...)`. Define custom attributes with `network.addCustomAttribute(...)`, rename one with `attribute.set(...)` and delete one with `network.deleteCustomAttribute(...)`; all three are refused while the project has scenarios. Activate or deactivate a link with `link.setActive(...)`; its end nodes follow. Reverse a link with `link.reverse()`. Move a node with `node.moveTo(position)`; its link ends follow, it keeps its elevation, and it neither splits nor merges with what it lands on. Redraw a link with `link.redraw(from, to, { vertices })`, which keeps its label and attributes; pass the link's own node to keep an end, and split a pipe first to redraw onto it. Split a pipe with `pipe.split(node)`, which moves the node onto the pipe and returns the two pipes that replace it; to split with a new junction, add it first with `network.addJunction`. Delete an asset with `asset.delete()`; deleting a node deletes its links. Merge two nodes with `network.mergeNodes(source, target)`, which returns the node it keeps. Replace a node with another type with `node.replaceWith(type, { elevationFallback })`, which returns the new node under a new label; it keeps the node's elevation, takes `elevationFallback` only when the node has none, and a different elevation is set afterwards with `set`. Add a junction with `network.addJunction(position, { elevation, label })`, which returns it unconnected until a `pipe.split` takes it; `elevation: null` leaves it blank, and `label` is optional, so name it there rather than with `set` afterwards. Add a reservoir or a tank the same way with `network.addReservoir(position, { elevation, head })` and `network.addTank(position, { elevation, initialLevel, minLevel, maxLevel, diameter })`; the values they leave out are blank, and `network.validate()` reports them. Add a pipe with `network.addPipe(from, to, { vertices, label, diameter, roughness })`; each end is a node or a `[lng, lat]` position, and a position snaps to a node within 0.1 m, or else splits a pipe within 0.1 m, or else adds a junction with a blank elevation, so do not add junctions or split pipes first just to connect a pipe; leaving out diameter or roughness takes the project's pipe defaults. Add a pump with `network.addPump(from, to, { vertices, label, definition })`; it pumps from `from` to `to`, and `definition` takes what `pump.setDefinition` takes. Add a valve with `network.addValve(from, to, { vertices, label, kind, setting, diameter })`; it is a tcv unless `kind` says otherwise, and its curve and target node are set afterwards with `set`. The ends of a pump or valve snap as a pipe's do; to insert one in a pipe, pass two positions on a straight stretch of it, with no `vertices`, and it takes the place of the pipe between them. Look up the ground elevation at a position with `await network.elevationAt(position)`; it is `null` when the app's automatic elevations are off or no source covers the position. For many positions, collect them and call `await network.elevationsAt(positions)` once; never await `elevationAt` in a loop. After adding pipes, pumps or valves from positions, call `await network.fillElevations()` once, before simulating or validating, to set the ground elevation on every node left blank; it returns the nodes it filled. Connect a customer point to a pipe with `customerPoint.connectTo(pipe)`, disconnect one with `customerPoint.disconnect()` and delete one with `customerPoint.delete()`.";

const READ_ONLY_RULE =
  "Everything else is read-only. If the user asks for another change, say so — never assign to asset fields.";

const SIMULATE_RULE =
  "When the task needs simulation results, call `await network.simulate()` rather than checking `network.results` first: it returns the current results without running when nothing changed. Await each call before the next, never start two at once, and check the run's `status` before reading values. When the user wants the app to show results for the changed model, end the script with `await network.simulate()`: a change after the last run leaves the app's results as they were.";

const SWITCH_ADJUSTMENT_EDIT =
  "Switch the active demand adjustment with `network.setActiveDemandAdjustment(label)`, or `null` for the base demands; it changes no demands, only which adjustment simulations, `network.toInp()` and `adjustedDemands` use.";

const BASE_DEMAND_RULE =
  "Junction demand is `junction.demands` (categories with patterns) plus the demand of `junction.customerPoints`; `junction.baseDemand` is the categories only.";

const ADJUSTED_DEMAND_RULE =
  "`demands` and `baseDemand` are base demands, as the model stores them. Simulations and `network.toInp()` use them as the active demand adjustment (`network.activeDemandAdjustment`) changes them, scaled and possibly on another pattern; read `adjustedDemands` on junctions and customer points for the demands a run uses, and `demands` when the user asks about the model's own values.";

const ADJUSTMENT_EDITS =
  "Add demand adjustments with `network.addDemandAdjustment(...)`, change one's label or default factor with `adjustment.set(...)`, set or remove the rule for one pattern with `adjustment.setPatternRule(...)` and `adjustment.deletePatternRule(...)`, and delete one with `network.deleteDemandAdjustment(...)`. A pattern rule's `factor` and `appliedPattern` read what it does; `isFactorSet` tells a factor of its own from the `defaultFactor` it follows.";

const editsRule = (features: readonly ScriptingFeature[]): Markdown =>
  [
    LISTED_EDITS,
    SWITCH_ADJUSTMENT_EDIT,
    ...(features.includes("demandAdjustmentEdits") ? [ADJUSTMENT_EDITS] : []),
    READ_ONLY_RULE,
  ].join(" ");

const agentRules = (features: readonly ScriptingFeature[]): Markdown[] => [
  "Orient once: start the first script on an unfamiliar model with `console.log(network.stats)` and `console.log(network.units)`.",
  "Check `network.units` before hard-coding a threshold. A pipe diameter of 100 is 100 mm in one project and 100 in in another.",
  "Prefer `getNode`/`getLink` over `get`; never persist `uid`s; address assets by label.",
  editsRule(features),
  "No `Date.now()`, `new Date()` or `Math.random()`: they throw in this sandbox.",
  "`JSON.stringify(asset)` is `{}`. Map assets to plain objects of the fields you need before serialising.",
  "Use the app's own checks instead of re-implementing them: `network.validate()`, `findOrphanAssets()`, `findSubnetworks()`, `findProximityAnomalies({ distance })`, `findCrossingPipes()`, `trace`, `boundaryLinks`, `shortestPath`.",
  "Walk the pipes with `network.trace`, never with your own search over `junction.links`: `stopAt`, `maxDistance` and `maxHops` set where it stops, `stoppedAt` says where and why it stopped, `distance(node)` how far along the pipes a node is.",
  "`network.validate()`'s `findings[0]` is the worst problem; `code` is stable; `assets` names what to fix.",
  "Edits keep values that break the model's rules, such as curve points, pipe library entries and control levels, times and speeds; network review reports them. When it matters that the changed model is valid, call `network.validate()` once after the edits, not after each one, and fix what it reports.",
  "Read `pipe.appliedRoughness`, not `pipe.roughness`, for the value EPANET receives.",
  BASE_DEMAND_RULE,
  ADJUSTED_DEMAND_RULE,
  "Hand results back visually: `selection.set(...)` and `map.zoomTo(...)` for what to look at, `ui.attachFile` for data, `collections.saveSelectionSet` and `collections.saveBookmark` for a set or a view the user will want again, `console.table` for a summary.",
  "Leave `collections.saveSelectionSet` and `collections.saveBookmark` uncommitted: the user picks what is worth keeping from the run's output. Pass `{ commit: true }` only when the user asks for them to be saved to the project.",
  'When the user says "the selected …", start from `selection.*` and fail clearly when it is empty or the wrong type.',
  'When the user names a DMA or a zone, look in `zones` (the drawn polygons); `network.trace` is a different, connectivity-based "zone".',
];

const chaptersWith = (
  features: readonly ScriptingFeature[],
  chapters: Chapter[],
): Chapter[] =>
  chapters.filter(isShownWith(features)).map((chapter) => ({
    ...chapter,
    ...(chapter.subsections && {
      subsections: chapter.subsections.filter(isShownWith(features)),
    }),
  }));

const sectionWith =
  (features: readonly ScriptingFeature[]) =>
  ({ intro, ...section }: SectionDef & Pick<Section, "number">): Section => ({
    ...section,
    ...(intro && {
      intro: typeof intro === "function" ? intro(features) : intro,
    }),
    ...(section.types && {
      types: section.types.filter(isShownWith(features)),
    }),
    ...(section.members && {
      members: section.members.filter(isShownWith(features)),
    }),
  });

const buildDocs = (features: readonly ScriptingFeature[]): ScriptingDocs => ({
  title: "epanet-js scripting API",
  apiVersion: SCRIPT_API_VERSION,
  summary: `Sandboxed JavaScript scripting for epanet-js, a browser-based water network modelling app built on the EPANET engine. A script reads the open network — assets, patterns, curves, controls, the pipe library, settings — queries it spatially and topologically, reads the project's zones, runs the app's own review checks, reads the last simulation's results, exports it as INP, and hands results back as the map selection, a zoom, console output and attached files. Scripts can change asset attributes, asset, customer point and zone labels and pump controls, delete zones, add, change and delete patterns, add, change and delete curves, add, change and delete pipe library materials, replace the \`[CONTROLS]\` lines and \`[RULES]\` blocks, add, rename and delete custom attributes, activate, deactivate and reverse links, add junctions, reservoirs, tanks, pipes, pumps and valves, split pipes, redraw links, move nodes, replace nodes with another type, delete assets, merge nodes, and connect, disconnect and delete customer points${features.includes("demandAdjustmentEdits") ? ", and add, change and delete demand adjustments" : ""}; they cannot otherwise edit the model. Scripts can also run a simulation of the network as they have changed it and read its results.`,
  intro:
    "This is the complete surface a script sees. Everything below is injected into the sandbox; nothing else exists.",
  globals: GLOBALS.filter(isShownWith(features)),
  interfaces: [...INTERFACES, ...RESULTS_INTERFACES],
  sections: numberSections({
    preface: [SCRIPT_RUNS],
    chapters: chaptersWith(features, [
      {
        id: "network",
        title: "`network` — the model",
        subsections: [
          OVERVIEW,
          COLLECTIONS,
          ASSETS,
          PATTERNS,
          DEMAND_ADJUSTMENTS,
          CURVES,
          PIPE_LIBRARY,
          CONTROLS_AND_ATTRIBUTES,
          CUSTOM_ATTRIBUTES,
          SPATIAL,
          TOPOLOGY,
          REVIEW,
          EXPORT,
          RESULTS,
        ],
      },
      ZONES,
      SELECTION_SECTION,
      MAP_SECTION,
      CONSOLE_SECTION,
      UI_SECTION,
      COLLECTIONS_SECTION,
      PARAMETERS,
      ERRORS_SECTION,
    ]),
  }).map(sectionWith(features)),
  agentRules: [...agentRules(features), SIMULATE_RULE],
  exampleScripts: exampleScripts.map((example) => ({
    ...example,
    source: exampleSource(example, features),
  })),
});

export const scriptingDocs = buildDocs([]);

const docsByFeatures = new Map<string, ScriptingDocs>([["", scriptingDocs]]);

export const docsFor = (
  features: readonly ScriptingFeature[],
): ScriptingDocs => {
  const enabled = featuresOf(features);
  const key = enabled.join(",");
  const existing = docsByFeatures.get(key);
  if (existing) return existing;
  const docs = buildDocs(enabled);
  docsByFeatures.set(key, docs);
  return docs;
};
