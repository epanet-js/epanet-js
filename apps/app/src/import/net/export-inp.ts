import {
  commentIndex,
  junctionProps,
  optionProps,
  pipeProps,
  pumpProps,
  reservoirProps,
  tagIndex,
  tankProps,
  valveProps,
} from "./net-project";
import type {
  NetCurve,
  NetJunction,
  NetLabel,
  NetLink,
  NetNode,
  NetPattern,
  NetProject,
} from "./net-project";

const missingCoordinate = -1e10;
const multipliersPerRow = 6;
const demandFieldSeparator = "\r";

export const exportInp = (netProject: NetProject): string => {
  const project = withoutUnconnectedLinks(netProject);

  return [
    ...section("TITLE", titleRows(project)),
    ...section("JUNCTIONS", project.junctions.map(junctionRow)),
    ...section("RESERVOIRS", project.reservoirs.map(reservoirRow)),
    ...section("TANKS", project.tanks.map(tankRow)),
    ...section("PIPES", project.pipes.map(pipeRow)),
    ...section("PUMPS", project.pumps.map(pumpRow)),
    ...section("VALVES", project.valves.map(valveRow)),
    ...section("TAGS", tagRows(project)),
    ...section("DEMANDS", project.junctions.flatMap(demandRows)),
    ...section("STATUS", statusRows(project)),
    ...section("PATTERNS", project.patterns.flatMap(patternRows)),
    ...section("CURVES", project.curves.flatMap(curveRows)),
    ...section("CONTROLS", project.simpleControls.filter(isPresent)),
    ...section("RULES", project.ruleBasedControls.filter(isPresent)),
    ...section("ENERGY", energyRows(project)),
    ...section("EMITTERS", emitterRows(project)),
    ...section("QUALITY", qualityRows(project)),
    ...section("SOURCES", sourceRows(project)),
    ...section("REACTIONS", reactionRows(project)),
    ...section("MIXING", mixingRows(project)),
    ...section("TIMES", timeRows(project.options)),
    ...section(
      "REPORT",
      setting("Status", project.options[optionProps.statusReport]),
    ),
    ...section("OPTIONS", optionRows(project.options)),
    ...section("COORDINATES", coordinateRows(project)),
    ...section("VERTICES", vertexRows(project)),
    ...section("LABELS", project.labels.map(labelRow)),
    "[END]",
    "",
  ].join("\n");
};

const withoutUnconnectedLinks = (project: NetProject): NetProject => ({
  ...project,
  pipes: project.pipes.filter(isConnected),
  pumps: project.pumps.filter(isConnected),
  valves: project.valves.filter(isConnected),
});

const isConnected = ({ startNodeId, endNodeId }: NetLink) =>
  startNodeId !== "" && endNodeId !== "";

const section = (name: string, rows: string[]): string[] =>
  rows.length ? [`[${name}]`, ...rows, ""] : [];

const titleRows = ({ title, notes }: NetProject): string[] =>
  [title, ...notes]
    .filter(isPresent)
    .map((line) => (line.trimStart().startsWith("[") ? `;${line}` : line));

const junctionRow = ({ id, data }: NetJunction) =>
  row(
    id,
    data[junctionProps.elevation],
    data[junctionProps.demand],
    data[junctionProps.pattern],
    comment(data[commentIndex]),
  );

const reservoirRow = ({ id, data }: NetNode) =>
  row(
    id,
    data[reservoirProps.head],
    data[reservoirProps.pattern],
    comment(data[commentIndex]),
  );

const tankRow = ({ id, data }: NetNode) => {
  const hasOverflow = isSameText(data[tankProps.overflow], "Yes");
  const minVolume = data[tankProps.minVolume];
  const volumeCurve = data[tankProps.volumeCurve];

  return row(
    id,
    data[tankProps.elevation],
    data[tankProps.initialLevel],
    data[tankProps.minLevel],
    data[tankProps.maxLevel],
    data[tankProps.diameter],
    isBlank(minVolume) ? "0" : minVolume,
    hasOverflow && isBlank(volumeCurve) ? "*" : volumeCurve,
    hasOverflow ? "Yes" : "",
    comment(data[commentIndex]),
  );
};

const pipeRow = ({ id, startNodeId, endNodeId, data }: NetLink) =>
  row(
    id,
    startNodeId,
    endNodeId,
    data[pipeProps.length],
    data[pipeProps.diameter],
    data[pipeProps.roughness],
    data[pipeProps.minorLoss],
    data[pipeProps.status],
    comment(data[commentIndex]),
  );

const pumpRow = ({ id, startNodeId, endNodeId, data }: NetLink) =>
  row(
    id,
    startNodeId,
    endNodeId,
    isBlank(data[pumpProps.headCurve])
      ? keyword("POWER", data[pumpProps.power])
      : keyword("HEAD", data[pumpProps.headCurve]),
    keyword("SPEED", data[pumpProps.speed]),
    keyword("PATTERN", data[pumpProps.pattern]),
    comment(data[commentIndex]),
  );

const valveRow = ({ id, startNodeId, endNodeId, data }: NetLink) =>
  row(
    id,
    startNodeId,
    endNodeId,
    data[valveProps.diameter],
    data[valveProps.type],
    data[valveProps.setting],
    data[valveProps.minorLoss],
    comment(data[commentIndex]),
  );

const tagRows = (project: NetProject): string[] => [
  ...allNodes(project).flatMap(({ id, data }) =>
    setting(row("NODE", id), data[tagIndex]),
  ),
  ...allLinks(project).flatMap(({ id, data }) =>
    setting(row("LINK", id), data[tagIndex]),
  ),
];

const demandRows = ({ id, demands }: NetJunction): string[] => {
  if (demands.length < 2) return [];

  return demands.map((demand) => {
    const [baseDemand, pattern, ...category] =
      demand.split(demandFieldSeparator);
    return row(id, baseDemand, pattern, comment(category.join(" ")));
  });
};

const statusRows = ({ pumps, valves }: NetProject): string[] => [
  ...pumps.flatMap(({ id, data }) => {
    const speed = toNumber(data[pumpProps.speed]);
    const hasSpeedSetting = !Number.isNaN(speed) && speed !== 1;
    const isClosed = data[pumpProps.status] === "Closed";

    return [
      ...(hasSpeedSetting ? [row(id, data[pumpProps.speed])] : []),
      ...(isClosed ? [row(id, "Closed")] : []),
    ];
  }),
  ...valves
    .filter(({ data }) => data[valveProps.status] !== "None")
    .flatMap(({ id, data }) => setting(id, data[valveProps.status])),
];

const patternRows = ({ id, comment, multipliers }: NetPattern): string[] => {
  const rows = isBlank(comment) ? [] : [`;${singleLine(comment)}`];
  for (let i = 0; i < multipliers.length; i += multipliersPerRow) {
    rows.push(row(id, ...multipliers.slice(i, i + multipliersPerRow)));
  }
  return rows;
};

const curveRows = ({
  id,
  type,
  comment,
  xValues,
  yValues,
}: NetCurve): string[] => [
  singleLine(`;${type}: ${comment}`),
  ...xValues.map((x, i) => row(id, x, yValues[i])),
];

const energyRows = ({ options, pumps }: NetProject): string[] => [
  ...setting("Global Efficiency", options[optionProps.efficiency]),
  ...setting("Global Price", options[optionProps.energyPrice]),
  ...setting("Global Pattern", options[optionProps.pricePattern]),
  ...setting("Demand Charge", options[optionProps.demandCharge]),
  ...pumps.flatMap(({ id, data }) => [
    ...setting(row("Pump", id, "Efficiency"), data[pumpProps.efficiencyCurve]),
    ...setting(row("Pump", id, "Price"), data[pumpProps.energyPrice]),
    ...setting(row("Pump", id, "Pattern"), data[pumpProps.pricePattern]),
  ]),
];

const emitterRows = ({ junctions }: NetProject): string[] =>
  junctions.flatMap(({ id, data }) => setting(id, data[junctionProps.emitter]));

const qualityRows = (project: NetProject): string[] =>
  nodeGroups(project).flatMap(({ nodes, props }) =>
    nodes.flatMap(({ id, data }) => setting(id, data[props.initialQuality])),
  );

const sourceRows = (project: NetProject): string[] =>
  nodeGroups(project).flatMap(({ nodes, props }) =>
    nodes
      .filter(({ data }) => toNumber(data[props.sourceQuality]) > 0)
      .map(({ id, data }) =>
        row(
          id,
          data[props.sourceType],
          data[props.sourceQuality],
          data[props.sourcePattern],
        ),
      ),
  );

const reactionRows = ({ pipes, tanks, options }: NetProject): string[] => [
  ...pipes.flatMap(({ id, data }) => [
    ...setting(row("Bulk", id), data[pipeProps.bulkCoefficient]),
    ...setting(row("Wall", id), data[pipeProps.wallCoefficient]),
  ]),
  ...tanks.flatMap(({ id, data }) =>
    setting(row("Tank", id), data[tankProps.bulkCoefficient]),
  ),
  ...setting("Order Bulk", options[optionProps.bulkOrder]),
  ...setting("Order Tank", options[optionProps.bulkOrder]),
  ...setting(
    "Order Wall",
    isSameText(options[optionProps.wallOrder], "Zero") ? "0" : "1",
  ),
  ...setting("Global Bulk", options[optionProps.globalBulk]),
  ...setting("Global Wall", options[optionProps.globalWall]),
  ...setting("Limiting Potential", options[optionProps.limitingPotential]),
  ...setting(
    "Roughness Correlation",
    options[optionProps.roughnessCorrelation],
  ),
];

const mixingRows = ({ tanks }: NetProject): string[] =>
  tanks
    .filter(
      ({ data }) =>
        !isBlank(data[tankProps.mixingModel]) &&
        !isSameText(data[tankProps.mixingModel], "Mixed"),
    )
    .map(({ id, data }) =>
      row(id, data[tankProps.mixingModel], data[tankProps.mixingFraction]),
    );

const timeRows = (options: string[]): string[] => [
  ...setting("Duration", options[optionProps.duration]),
  ...setting("Hydraulic Timestep", options[optionProps.hydraulicTimestep]),
  ...setting(
    "Quality Timestep",
    qualityTimestep(options[optionProps.qualityTimestep]),
  ),
  ...setting("Pattern Timestep", options[optionProps.patternTimestep]),
  ...setting("Pattern Start", options[optionProps.patternStart]),
  ...setting("Report Timestep", options[optionProps.reportTimestep]),
  ...setting("Report Start", options[optionProps.reportStart]),
  ...setting("Start ClockTime", options[optionProps.startClockTime]),
  ...setting("Statistic", options[optionProps.statistic]),
];

const optionRows = (options: string[]): string[] => {
  const isPressureDriven = isSameText(options[optionProps.demandModel], "PDA");
  const isTrace = isSameText(options[optionProps.qualityParameter], "Trace");

  return [
    ...setting("Units", options[optionProps.flowUnits]),
    ...setting("Headloss", options[optionProps.headlossFormula]),
    ...setting("Specific Gravity", options[optionProps.specificGravity]),
    ...setting("Viscosity", options[optionProps.viscosity]),
    ...setting("Trials", options[optionProps.trials]),
    ...setting("Accuracy", options[optionProps.accuracy]),
    ...setting("HEADERROR", positive(options[optionProps.headError])),
    ...setting("FLOWCHANGE", positive(options[optionProps.flowChange])),
    ...setting("CHECKFREQ", options[optionProps.checkFrequency]),
    ...setting("MAXCHECK", options[optionProps.maxCheck]),
    ...setting("DAMPLIMIT", options[optionProps.dampLimit]),
    ...setting(
      "Unbalanced",
      isSameText(options[optionProps.unbalanced], "Stop")
        ? "Stop"
        : "Continue 10",
    ),
    ...setting("Pattern", options[optionProps.globalPattern]),
    ...setting("Demand Multiplier", options[optionProps.demandMultiplier]),
    ...(isPressureDriven
      ? [
          ...setting("Demand Model", options[optionProps.demandModel]),
          ...setting("Minimum Pressure", options[optionProps.minimumPressure]),
          ...setting(
            "Required Pressure",
            options[optionProps.requiredPressure],
          ),
          ...setting(
            "Pressure Exponent",
            options[optionProps.pressureExponent],
          ),
        ]
      : []),
    ...setting("Emitter Exponent", options[optionProps.emitterExponent]),
    ...setting(
      "Quality",
      isTrace
        ? keyword("Trace", options[optionProps.traceNode])
        : row(
            options[optionProps.qualityParameter],
            options[optionProps.qualityUnits],
          ),
    ),
    ...setting("Diffusivity", options[optionProps.diffusivity]),
    ...setting("Tolerance", options[optionProps.qualityTolerance]),
  ];
};

const coordinateRows = (project: NetProject): string[] =>
  allNodes(project)
    .filter(({ x, y }) => x !== missingCoordinate && y !== missingCoordinate)
    .map(({ id, x, y }) => row(id, String(x), String(y)));

const vertexRows = (project: NetProject): string[] =>
  allLinks(project).flatMap(({ id, vertices }) =>
    vertices.map(({ x, y }) => row(id, String(x), String(y))),
  );

const labelRow = ({ text, x, y, anchorNodeId }: NetLabel) =>
  row(String(x), String(y), `"${text}"`, anchorNodeId);

const allNodes = ({ junctions, reservoirs, tanks }: NetProject): NetNode[] => [
  ...junctions,
  ...reservoirs,
  ...tanks,
];

const allLinks = ({ pipes, pumps, valves }: NetProject): NetLink[] => [
  ...pipes,
  ...pumps,
  ...valves,
];

const nodeGroups = ({ junctions, reservoirs, tanks }: NetProject) => [
  { nodes: junctions, props: junctionProps },
  { nodes: reservoirs, props: reservoirProps },
  { nodes: tanks, props: tankProps },
];

// Older projects hold this in minutes, which EPANET recognises as a timestep
// longer than an hour.
const qualityTimestep = (value = ""): string => {
  const legacyMinutes = parseHours(value);
  if (!(legacyMinutes > 1)) return value;

  const seconds = Math.round(legacyMinutes * 60);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}:${String(minutes).padStart(2, "0")}`;
};

const parseHours = (value: string): number => {
  const [hours, minutes = 0, seconds = 0] = value.split(":").map(Number);
  return hours + minutes / 60 + seconds / 3600;
};

const row = (...fields: (string | undefined)[]): string =>
  fields.map(singleLine).join("\t").trimEnd();

const setting = (name: string, value: string | undefined): string[] =>
  isBlank(value) ? [] : [row(name, value)];

const keyword = (name: string, value: string | undefined): string =>
  isBlank(value) ? "" : `${name} ${value}`;

const comment = (text: string | undefined): string =>
  isBlank(text) ? "" : `;${text}`;

const positive = (value: string | undefined): string | undefined =>
  toNumber(value) > 0 ? value : undefined;

const singleLine = (text = ""): string => text.replace(/\s*[\r\n]+\s*/g, " ");

const isBlank = (value: string | undefined): boolean =>
  value === undefined || value.trim() === "";

const isPresent = (value: string): boolean => !isBlank(value);

const isSameText = (value: string | undefined, expected: string): boolean =>
  value !== undefined && value.trim().toUpperCase() === expected.toUpperCase();

const toNumber = (value: string | undefined): number =>
  isBlank(value) ? NaN : Number(value);
