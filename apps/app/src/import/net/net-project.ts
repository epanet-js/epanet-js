export type NetPattern = {
  id: string;
  comment: string;
  multipliers: string[];
};

export type NetCurve = {
  id: string;
  comment: string;
  type: string;
  xValues: string[];
  yValues: string[];
};

export type NetNode = {
  id: string;
  x: number;
  y: number;
  data: string[];
};

export type NetJunction = NetNode & {
  demands: string[];
};

export type NetVertex = {
  x: number;
  y: number;
};

export type NetLink = {
  id: string;
  startNodeId: string;
  endNodeId: string;
  vertices: NetVertex[];
  data: string[];
};

export type NetLabel = {
  text: string;
  x: number;
  y: number;
  anchorNodeId: string;
  fontName: string;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
  meterType: number;
  meterId: string;
};

export type NetProject = {
  title: string;
  notes: string[];
  options: string[];
  isAutoLengthOn: boolean;
  patterns: NetPattern[];
  curves: NetCurve[];
  junctions: NetJunction[];
  reservoirs: NetNode[];
  tanks: NetNode[];
  pipes: NetLink[];
  pumps: NetLink[];
  valves: NetLink[];
  simpleControls: string[];
  ruleBasedControls: string[];
  labels: NetLabel[];
};

export const commentIndex = 0;
export const tagIndex = 1;

export const junctionProps = {
  elevation: 2,
  demand: 3,
  pattern: 4,
  emitter: 6,
  initialQuality: 7,
  sourceQuality: 8,
  sourcePattern: 9,
  sourceType: 10,
};

export const reservoirProps = {
  head: 2,
  pattern: 3,
  initialQuality: 4,
  sourceQuality: 5,
  sourcePattern: 6,
  sourceType: 7,
};

export const tankProps = {
  elevation: 2,
  initialLevel: 3,
  minLevel: 4,
  maxLevel: 5,
  diameter: 6,
  minVolume: 7,
  volumeCurve: 8,
  mixingModel: 9,
  mixingFraction: 10,
  bulkCoefficient: 11,
  initialQuality: 12,
  sourceQuality: 13,
  sourcePattern: 14,
  sourceType: 15,
  overflow: 16,
};

export const pipeProps = {
  length: 2,
  diameter: 3,
  roughness: 4,
  minorLoss: 5,
  status: 6,
  bulkCoefficient: 7,
  wallCoefficient: 8,
};

export const pumpProps = {
  headCurve: 2,
  power: 3,
  speed: 4,
  pattern: 5,
  status: 6,
  efficiencyCurve: 7,
  energyPrice: 8,
  pricePattern: 9,
};

export const valveProps = {
  diameter: 2,
  type: 3,
  setting: 4,
  minorLoss: 5,
  status: 6,
};

export const optionProps = {
  flowUnits: 0,
  headlossFormula: 1,
  specificGravity: 2,
  viscosity: 3,
  trials: 4,
  accuracy: 5,
  unbalanced: 6,
  globalPattern: 7,
  demandMultiplier: 8,
  emitterExponent: 9,
  statusReport: 10,
  qualityParameter: 11,
  qualityUnits: 12,
  diffusivity: 13,
  traceNode: 14,
  qualityTolerance: 15,
  bulkOrder: 17,
  wallOrder: 18,
  globalBulk: 19,
  globalWall: 20,
  limitingPotential: 21,
  roughnessCorrelation: 22,
  duration: 23,
  hydraulicTimestep: 24,
  qualityTimestep: 25,
  patternTimestep: 26,
  patternStart: 27,
  reportTimestep: 28,
  reportStart: 29,
  startClockTime: 30,
  statistic: 31,
  efficiency: 32,
  energyPrice: 33,
  pricePattern: 34,
  demandCharge: 35,
  checkFrequency: 36,
  maxCheck: 37,
  dampLimit: 38,
  headError: 39,
  flowChange: 40,
  demandModel: 41,
  minimumPressure: 42,
  requiredPressure: 43,
  pressureExponent: 44,
};
