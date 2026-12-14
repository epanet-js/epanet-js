import { CURRENT_OR_NEW_RESULTS, INFER_FROM_NEAREST } from "./example-parts";

export const sourcesWithParameters: Readonly<Record<string, string>> = {
  "select-small-pipes": `const { maxDiameter } = parameters({
  maxDiameter: {
    type: "diameter",
    label: "Maximum diameter",
    description: "Selects the pipes of this diameter or smaller",
    default: { mm: 100, in: 4 },
  },
});

const small = network.pipes.filter((p) => p.diameter <= maxDiameter);
console.log(\`\${small.length} of \${network.pipes.length} pipes at or below \${maxDiameter} \${network.units.diameter}\`);
if (small.length === 0) throw new Error("Nothing matched — raise the maximum diameter");

// Selection is how a script hands results back: selected assets render
// purple on the map when the run finishes.
selection.set(small);
map.zoomTo(small);
`,

  "pipe-length-by-diameter": `const values = parameters({
  pipes: {
    type: "assets",
    label: "Pipes",
    description: "Leave empty to use every pipe",
    types: ["pipe"],
    optional: true,
  },
});
const pipes = values.pipes ?? network.pipes;
if (pipes.length === 0) throw new Error("This network has no pipes");

const byDiameter = new Map();
for (const p of pipes) {
  const row = byDiameter.get(p.diameter) ?? { diameter: p.diameter, pipes: 0, length: 0 };
  row.pipes += 1;
  row.length += p.length;
  byDiameter.set(p.diameter, row);
}

console.log(\`\${pipes.length} pipes · diameter in \${network.units.diameter}, length in \${network.units.length}\`);
console.table(
  [...byDiameter.values()]
    .sort((a, b) => a.diameter - b.diameter)
    .map((row) => ({ ...row, length: Math.round(row.length) })),
);
`,

  "scale-demands": `const { percent, points } = parameters({
  percent: {
    type: "number",
    label: "Change (%)",
    description: "10 raises every demand by 10%, -10 lowers it by 10%",
    default: 10,
  },
  points: {
    type: "assets",
    label: "Junctions and customer points",
    description: "Leave empty to scale all of them",
    types: ["junction", "customerPoint"],
    optional: true,
  },
});

const junctions = points ? points.filter((p) => p.type === "junction") : network.junctions;
const customerPoints = points ? points.filter((p) => p.type === "customerPoint") : network.customerPoints;
if (junctions.length + customerPoints.length === 0) {
  throw new Error("This network has no junctions or customer points");
}

const factor = 1 + percent / 100;
const scaled = (demands) => demands.map((d) => ({ ...d, base: d.base * factor }));
const round = (n) => Math.round(n * 1000) / 1000;
const totals = () => ({
  junctions: round(junctions.reduce((sum, j) => sum + j.baseDemand, 0)),
  customerPoints: round(customerPoints.reduce((sum, cp) => sum + cp.demand, 0)),
});

const before = totals();
for (const junction of junctions) junction.setDemands(scaled(junction.demands));
for (const point of customerPoints) point.setDemands(scaled(point.demands));

// A change reads back straight away, and the whole run is one step to undo.
console.table([
  { when: "before", ...before },
  { when: "after", ...totals() },
]);
`,

  "count-by-custom-attribute": `const { type, attribute } = parameters({
  type: {
    type: "text",
    label: "Asset type",
    options: [
      { value: "pipe", label: "Pipes" },
      { value: "junction", label: "Junctions" },
      { value: "valve", label: "Valves" },
      { value: "pump", label: "Pumps" },
      { value: "tank", label: "Tanks" },
      { value: "reservoir", label: "Reservoirs" },
    ],
    default: "pipe",
  },
  attribute: {
    type: "text",
    label: "Custom attribute",
    description: "Its name, as in the asset panel",
  },
});

const assets = network.assets.filter((a) => a.type === type);
const counts = new Map();
const missing = [];
for (const asset of assets) {
  const value = asset.getCustom(attribute);
  if (value === null) missing.push(asset);
  const key = value ?? "(empty)";
  counts.set(key, (counts.get(key) ?? 0) + 1);
}
if (missing.length === assets.length) {
  throw new Error(\`No \${type} has a value for "\${attribute}" — check the name\`);
}

console.log(\`\${assets.length} \${type}s · \${missing.length} without "\${attribute}"\`);
console.table([...counts].map(([value, count]) => ({ [attribute]: value, count })));

// Selects the ones still missing a value, so they can be filled in.
if (missing.length > 0) selection.set(missing);
`,

  "expand-selection": `const { start } = parameters({
  start: { type: "assets", label: "Assets to expand from" },
});

const expanded = new Set(start);
for (const asset of start) {
  const links = asset.isNode ? asset.links : [asset];
  for (const link of links) {
    expanded.add(link);
    expanded.add(link.startNode);
    expanded.add(link.endNode);
  }
}

const counts = {};
for (const asset of expanded) {
  counts[asset.type] = (counts[asset.type] ?? 0) + 1;
}
console.log(\`\${start.length} → \${expanded.size} assets\`);
console.table(Object.entries(counts).map(([type, count]) => ({ type, count })));

selection.set([...expanded]);
map.zoomTo([...expanded]);
`,

  "trace-zone": `const { start, mainDiameter } = parameters({
  start: { type: "assets", label: "Start from" },
  mainDiameter: {
    type: "diameter",
    label: "Smallest main",
    description: "Stops at pipes of this diameter or larger",
    default: { mm: 300, in: 12 },
  },
});

// The Trace tool's boundary mode stops at tanks, reservoirs, pumps, closed
// links and valves other than open TCVs. The function in stopAt adds the
// mains, so the zone is the area fed through the smaller pipes around the
// start. A function can stop on any field: material, age, a custom
// attribute.
const zone = network.trace(start, {
  stopAt: [
    "tanks",
    "reservoirs",
    "pumps",
    "controlValves",
    (asset) => asset.type === "pipe" && asset.diameter >= mainDiameter,
  ],
});
console.log(\`\${zone.nodes.length} nodes · \${zone.links.length} links · \${zone.boundaryLinks.length} on the edge\`);
console.table(
  zone.boundaryLinks.map((b) => ({
    link: b.link,
    type: b.link.type,
    inside: b.inside,
    outside: b.outside,
  })),
);

const assets = [...zone.nodes, ...zone.links];
selection.set(assets);
map.zoomTo(assets);
`,

  "tag-assets-by-zone": `const { zoneAttribute, demandAttribute } = parameters({
  zoneAttribute: {
    type: "text",
    label: "Attribute for the zone",
    description: "On junctions and pipes. Added if it does not exist",
    default: "Zone",
  },
  demandAttribute: {
    type: "text",
    label: "Attribute for the demand",
    description: "On zones: the total base demand inside each one. Added if it does not exist",
    default: "Base demand",
  },
});

if (zones.count === 0) throw new Error("Import zones first: File › Import › Zones");

const define = (type, name, valueType) => {
  const exists = network.customAttributes(type).some((a) => a.name.toLowerCase() === name.toLowerCase());
  if (!exists) network.addCustomAttribute(type, { name, type: valueType });
};
define("junction", zoneAttribute, "text");
define("pipe", zoneAttribute, "text");
define("zone", demandAttribute, "number");

// A pipe is in a zone only when the whole line is, so one crossing a boundary is left empty.
const assets = [...network.junctions, ...network.pipes];
const demands = new Map(zones.list.map((zone) => [zone, 0]));
const outside = [];
for (const [i, asset] of assets.entries()) {
  ui.progress(i / assets.length);
  const [zone] = zones.at(asset);
  asset.setCustom(zoneAttribute, zone?.label ?? null);
  if (!zone) outside.push(asset);
  else if (asset.type === "junction") demands.set(zone, demands.get(zone) + asset.baseDemand);
}
ui.progress(1);

for (const [zone, demand] of demands) zone.setCustom(demandAttribute, demand);

console.table([...demands].map(([zone, demand]) => ({ zone, [demandAttribute]: Math.round(demand * 1000) / 1000 })));
console.log(\`\${assets.length - outside.length} assets tagged · \${outside.length} outside every zone, selected on the map\`);
selection.set(outside);
`,

  "network-review": `const { proximity } = parameters({
  proximity: {
    type: "length",
    label: "Distance to a pipe",
    description: "Reports nodes this close or closer to a pipe they are not connected to",
    default: { m: 0.5, ft: 1.5 },
  },
});

// The Network Review panel's checks in one pass: the checks behind Run
// (orphans, areas with no reservoir or tank, attribute rules), then pipes
// that cross without a junction and nodes close to a pipe they are not
// connected to. Each finding is saved as a selection set in Collections.
const report = network.validate();
const crossings = network.findCrossingPipes();
const anomalies = network.findProximityAnomalies({ distance: proximity });

const findings = report.findings.map((finding) => ({
  severity: finding.severity,
  check: finding.code,
  assets: finding.details
    ? [...finding.details.nodes, ...finding.details.links]
    : finding.assets,
}));
if (crossings.length > 0) {
  findings.push({
    severity: "info",
    check: "Crossing pipes",
    assets: [...new Set(crossings.flatMap(({ pipe1, pipe2 }) => [pipe1, pipe2]))],
  });
}
if (anomalies.length > 0) {
  findings.push({
    severity: "info",
    check: "Nodes close to pipes",
    assets: anomalies.map((anomaly) => anomaly.node),
  });
}
if (findings.length === 0) {
  console.log("No issues found");
} else {
  const { errors, warnings } = report.counts;
  console.warn(\`\${errors} errors · \${warnings} warnings · \${findings.length} findings\`);
  console.table(
    findings.map((f, i) => ({ "#": i + 1, severity: f.severity, check: f.check, assets: f.assets.length })),
  );

  const rows = ["finding,severity,check,type,label"];
  for (const [i, f] of findings.entries()) {
    collections.saveSelectionSet(\`\${i + 1}. \${f.check}\`, f.assets);
    for (const asset of f.assets) {
      rows.push([i + 1, f.severity, f.check, asset.type, asset.label].join(","));
    }
  }
  ui.attachFile("network-review.csv", rows.join("\\n"));

  // Findings come worst first.
  selection.set(findings[0].assets);
  map.zoomTo(findings[0].assets);
}
`,

  "upsize-fastest-pipes": `const values = parameters({
  pipes: {
    type: "assets",
    label: "Pipes to upsize",
    description: "Leave empty to upsize the fastest pipes in the network",
    types: ["pipe"],
    optional: true,
  },
  count: {
    type: "number",
    label: "How many of the fastest",
    description: "Used when no pipe is chosen",
    default: 5,
  },
});
const SIZES = network.units.diameter === "mm"
  ? [50, 80, 100, 150, 200, 250, 300, 350, 400, 500, 600, 700, 800, 900, 1000, 1200]
  : [2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24, 30, 36, 42, 48];

${CURRENT_OR_NEW_RESULTS}

const peakVelocity = (pipe) =>
  (pipe.results?.series("velocity") ?? []).reduce((peak, v) => Math.max(peak, Math.abs(v)), 0);

const byVelocity = (pipes) =>
  pipes
    .map((pipe) => ({ pipe, velocity: peakVelocity(pipe) }))
    .filter(({ velocity }) => velocity > 0)
    .sort((a, b) => b.velocity - a.velocity);

// The chosen pipes that carry water, or else the fastest in the network.
const chosen = byVelocity(values.pipes ?? []);
if (values.pipes && chosen.length === 0) {
  console.warn("The chosen pipes carry no flow, so this uses the fastest pipes in the network");
}
const fastest = chosen.length > 0 ? chosen : byVelocity(network.pipes).slice(0, values.count);
if (fastest.length === 0) throw new Error("No pipe has flow in the results");

const upsized = [];
for (const { pipe, velocity } of fastest) {
  const size = SIZES.find((s) => s > pipe.diameter);
  if (size === undefined) continue;
  upsized.push({ pipe, from: pipe.diameter, velocity });
  pipe.set({ diameter: size });
}

// Runs the simulation again on the upsized network: the table shows the real
// change, and the app shows these results when the script ends.
const after = upsized.length > 0 ? await network.simulate() : before;
const hasAfter = after.stepCount > 0;
if (!hasAfter) console.warn(\`The simulation after upsizing did not run: \${after.report}\`);

const round = (value) => Math.round(value * 100) / 100;
console.log(\`\${upsized.length} pipes upsized · diameter in \${network.units.diameter}, velocity in \${network.units.velocity}\`);
console.table(
  upsized.map(({ pipe, from, velocity }) => ({
    pipe,
    from,
    to: pipe.diameter,
    "peak velocity before": round(velocity),
    after: hasAfter ? round(peakVelocity(pipe)) : null,
  })),
);
selection.set(upsized.map(({ pipe }) => pipe));
map.zoomTo(upsized.map(({ pipe }) => pipe));
`,

  "close-pipes-impact": `const values = parameters({
  pipes: { type: "assets", label: "Pipes to close", types: ["pipe"] },
  count: {
    type: "number",
    label: "Nodes to list",
    description: "How many of the most affected nodes to list and select",
    default: 10,
  },
});
const pipes = values.pipes.filter((pipe) => pipe.status !== "closed");
if (pipes.length === 0) throw new Error("These pipes are already closed");

${CURRENT_OR_NEW_RESULTS}
const lowestBefore = before.minValues("pressure");

// Closes the pipes and runs the simulation again: the table shows the impact,
// and the app shows these results when the script ends. Run it in a scenario
// to keep the pipes open in Main.
for (const pipe of pipes) pipe.set({ status: "closed" });
const after = await network.simulate();
if (after.stepCount === 0) throw new Error(after.report);
const lowestAfter = after.minValues("pressure");

const round = (value) => Math.round(value * 100) / 100;
const affected = [...lowestAfter]
  .filter(([node]) => lowestBefore.has(node))
  .map(([node, pressure]) => ({ node, before: lowestBefore.get(node), after: pressure }))
  .filter(({ before, after }) => after < before)
  .sort((a, b) => b.before - b.after - (a.before - a.after))
  .slice(0, values.count);

console.log(\`Closing \${pipes.length} pipes · lowest pressure over the run, in \${network.units.pressure}\`);
if (affected.length === 0) {
  console.log("No node loses pressure");
} else {
  console.table(
    affected.map(({ node, before, after }) => ({
      node,
      before: round(before),
      after: round(after),
      drop: round(before - after),
    })),
  );
}
const assets = [...pipes, ...affected.map(({ node }) => network.getNode(node))];
selection.set(assets);
map.zoomTo(assets);
`,

  "water-source": `const { node } = parameters({
  node: { type: "asset", label: "Node", types: ["node"] },
});

// The path from each reservoir and tank to the node. weightBy makes a pipe
// cost length / diameter⁵, roughly how its headloss grows, so the path
// follows the large pipes the water would take rather than the shortest
// line. Pumps and valves cost nothing; a pipe with no diameter is never
// crossed.
const sources = [...network.reservoirs, ...network.tanks];
if (sources.length === 0) throw new Error("This network has no reservoir or tank");

const preferLargePipes = (link) => {
  if (link.type !== "pipe") return 0;
  return link.diameter > 0 ? link.length / link.diameter ** 5 : Infinity;
};

const rows = [];
const paths = [];
for (const source of sources) {
  const path = network.shortestPath(source, node, { weightBy: preferLargePipes });
  if (path === null) continue;
  const pipes = path.links.filter((link) => link.type === "pipe");
  const smallest = pipes.reduce((min, p) => (min === null || p.diameter < min.diameter ? p : min), null);
  rows.push({
    source,
    length: Math.round(path.totalLength),
    pipes: pipes.length,
    smallestPipe: smallest ?? "",
    diameter: smallest?.diameter ?? "",
  });
  paths.push(...path.nodes, ...path.links);
}
if (rows.length === 0) throw new Error(\`No reservoir or tank reaches \${node.label}\`);

console.log(\`\${rows.length} sources reach \${node.label} · length in \${network.units.length}, diameter in \${network.units.diameter}\`);
console.table(rows);

const assets = [...new Set(paths)];
selection.set(assets);
map.zoomTo(assets);
`,

  "renew-oldest-pipes": `const values = parameters({
  pipes: {
    type: "assets",
    label: "Pipes to renew",
    description: "Leave empty to renew the oldest pipes in the network",
    types: ["pipe"],
    optional: true,
  },
  count: {
    type: "number",
    label: "How many of the oldest",
    description: "Used when no pipe is chosen",
    default: 20,
  },
  material: { type: "pipeMaterial", label: "New material" },
  year: { type: "number", label: "Renewal year", default: 2026 },
});
const newMaterial = values.material.label;

// The chosen pipes, or the oldest ones that have an install year.
const pipes = values.pipes ??
  network.pipes
    .filter((pipe) => pipe.year !== null)
    .sort((a, b) => a.year - b.year)
    .slice(0, values.count);
if (pipes.length === 0) throw new Error("No pipe has an install year — choose the pipes to renew");

// The lowest pressure at any junction over the run, to compare before and after.
const lowestPressure = (results) => {
  if (results.stepCount === 0) return null;
  let lowest = Infinity;
  for (const [label, pressure] of results.minValues("pressure")) {
    if (network.getNode(label).type === "junction") lowest = Math.min(lowest, pressure);
  }
  return lowest === Infinity ? null : lowest;
};

// Runs a simulation, or returns the app's results when they are current.
const before = await network.simulate();
const lowestBefore = lowestPressure(before);

const rows = new Map();
for (const pipe of pipes) {
  const material = pipe.material ?? "(none)";
  const before = pipe.appliedRoughness;
  // A new material and year, and no roughness of its own: the library sets the rest.
  pipe.set({ material: newMaterial, year: values.year, roughness: null });
  const row = rows.get(material) ?? { material, pipes: 0, length: 0, before: 0, after: 0 };
  row.pipes += 1;
  row.length += pipe.length;
  row.before += before ?? pipe.appliedRoughness;
  row.after += pipe.appliedRoughness;
  rows.set(material, row);
}

// Runs the simulation on the renewed network: the app shows these results when the script ends.
const after = await network.simulate();
const lowestAfter = lowestPressure(after);

console.log(\`\${pipes.length} pipes renewed as \${newMaterial} · length in \${network.units.length}\`);
console.table(
  [...rows.values()].map(({ material, pipes, length, before, after }) => ({
    material,
    pipes,
    length: Math.round(length),
    "mean roughness before": Math.round(before / pipes),
    "mean roughness after": Math.round(after / pipes),
  })),
);
if (lowestBefore === null || lowestAfter === null) {
  console.warn(\`The simulation did not run, so there is no pressure to compare: \${(lowestBefore === null ? before : after).report}\`);
} else {
  const round = (value) => Math.round(value * 100) / 100;
  console.log(\`Lowest junction pressure: \${round(lowestBefore)} → \${round(lowestAfter)} \${network.units.pressure}\`);
}
selection.set(pipes);
map.zoomTo(pipes);
`,

  "reverse-backward-pipes": `const { minVelocity } = parameters({
  minVelocity: {
    type: "velocity",
    label: "Minimum velocity",
    description: "Slower than this, either way, the water is standing and its direction is noise",
    default: { "m/s": 0.01, "ft/s": 0.03 },
  },
});

${CURRENT_OR_NEW_RESULTS}

// The direction of the flow at each timestep where the water moves: 1 along the
// pipe, -1 against it. Timesteps slower than the minimum velocity are left out.
const directionsOf = (pipe) => {
  if (!pipe.results) return [];
  const velocities = pipe.results.series("velocity");
  return pipe.results
    .series("flow")
    .filter((_, step) => Math.abs(velocities[step]) >= minVelocity)
    .map(Math.sign);
};
const isBackwards = (pipe) => {
  const directions = directionsOf(pipe);
  return directions.length > 0 && directions.every((direction) => direction < 0);
};
const changesDirection = (pipe) => {
  const directions = directionsOf(pipe);
  return directions.includes(-1) && directions.includes(1);
};
const isStanding = (pipe) => pipe.results !== null && directionsOf(pipe).length === 0;

// The pipes whose water runs against their drawn direction for the whole run.
// Check-valve pipes are left as drawn: reversing one changes the hydraulics.
const pipes = network.pipes.filter((pipe) => pipe.status !== "cv");
const backwards = pipes.filter(isBackwards);
if (backwards.length === 0) throw new Error("No pipe flows against its direction for the whole run");
const changing = pipes.filter(changesDirection);
const standing = pipes.filter(isStanding).length;

for (const pipe of backwards) pipe.reverse();

// Runs the simulation again: the hydraulics are the same, but every reversed
// pipe now reads a positive flow, and the app shows these results when the script ends.
const after = await network.simulate();
if (after.stepCount === 0) throw new Error(after.report);

console.log(\`\${backwards.length} pipes reversed to follow the flow\`);
console.log(\`\${changing.length} pipes change direction during the run and stay as drawn\`);
console.log(\`\${standing} pipes never reach \${minVelocity} \${network.units.velocity} and stay as drawn: with water that still, their direction can flip from one run to the next\`);
console.table([
  { when: "before", "pipes flowing backwards": backwards.length },
  { when: "after", "pipes flowing backwards": pipes.filter(isBackwards).length },
]);
collections.saveSelectionSet("Reversed pipes", backwards);
if (changing.length > 0) collections.saveSelectionSet("Pipes that change direction", changing);
selection.set(backwards);
map.zoomTo(backwards);
`,

  "infer-pipe-attributes": `// Infer missing pipe attributes from the nearest pipe that has a value.
//
// For each attribute, every pipe with a value is a donor. A pipe without one
// takes the value of the nearest donor, measured along the run of empty pipes
// between them. A direct neighbour is at distance 0, so it always qualifies.
// Donors are always the whole network, whichever pipes are chosen.

const values = parameters({
  pipes: {
    type: "assets",
    label: "Pipes to fill in",
    description: "Leave empty to check every pipe",
    types: ["pipe"],
    optional: true,
  },
  diameter: { type: "boolean", label: "Infer diameter", default: true },
  material: { type: "boolean", label: "Infer material", default: true },
  year: { type: "boolean", label: "Infer year", default: true },
  maxDistance: {
    type: "length",
    label: "Maximum distance",
    description: "How far to carry a value through pipes that have none. 0 fills direct neighbours only. Leave empty for no limit",
    optional: true,
  },
  crossValves: {
    type: "boolean",
    label: "Carry values across valves",
    description: "Valves count as zero length. Pumps are never crossed",
    default: true,
  },
});
const MAX_DISTANCE = values.maxDistance ?? Infinity;
const CROSS_VALVES = values.crossValves;

// Values to treat as empty, on top of a blank. Material ignores case,
// e.g. material: ["", "UNKNOWN", "UNK"].
const ALSO_MISSING = { diameter: [0], material: [""], year: [0] };

// ---------------------------------------------------------------------------

const attributes = ["diameter", "material", "year"].filter((attribute) => values[attribute]);
if (attributes.length === 0) throw new Error("Nothing to infer: turn on diameter, material or year");
if (!(MAX_DISTANCE >= 0)) throw new Error("The maximum distance must be 0 or more");

const scope = values.pipes ? new Set(values.pipes) : null;
${INFER_FROM_NEAREST}`,
};
