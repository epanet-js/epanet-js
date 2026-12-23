import type { Position } from "geojson";
import type {
  HeadlossFormula,
  PipeStatus,
  PumpStatus,
  ValveKind,
  ValveStatus,
} from "@epanet-js/hydraulic-model";
import type {
  FlowUnit,
  LengthUnit,
  PressureUnit,
  VolumeUnit,
} from "@epanet-js/quantity";

export type SourceUnits = {
  flow?: FlowUnit;
  pressure?: PressureUnit;
  elevation?: LengthUnit;
  level?: LengthUnit;
  diameter?: LengthUnit;
  tankDiameter?: LengthUnit;
  length?: LengthUnit;
  volume?: VolumeUnit;
  customerDemand?: FlowUnit;
};

export type SourceCrs =
  | { type: "epsg"; code: number }
  | { type: "xy-grid" }
  | { type: "unknown" };

export type CustomAttributeType = "text" | "number";

export type CustomAttributeData = {
  ref: string;
  name: string;
  type: CustomAttributeType;
};

export type CustomAttributeValues = Record<string, string | number>;

export type NodeData = {
  ref: string;
  label?: string;
  coordinates: Position;
  elevation?: number;
  customAttributes?: CustomAttributeValues;
};

export type DemandData = {
  baseDemand: number;
  patternRef?: string;
};

export type JunctionData = NodeData & {
  demands?: DemandData[];
};

export type ReservoirData = NodeData & {
  head?: number;
  headPatternRef?: string;
};

export type TankData = NodeData & {
  initialLevel?: number;
  minLevel?: number;
  maxLevel?: number;
  diameter?: number;
  minVolume?: number;
  volumeCurveRef?: string;
  overflow?: boolean;
};

export type LinkData = {
  ref: string;
  label?: string;
  startNodeRef: string;
  endNodeRef: string;
  vertices?: Position[];
  isActive?: boolean;
  customAttributes?: CustomAttributeValues;
};

export type PipeData = LinkData & {
  length?: number;
  diameter?: number;
  roughness?: number;
  minorLoss?: number;
  material?: string;
  year?: number;
  initialStatus?: PipeStatus;
};

export type SourceValveKind = ValveKind | "unknown";

export type ValveData = LinkData & {
  kind: SourceValveKind;
  diameter?: number;
  setting?: number;
  minorLoss?: number;
  initialStatus?: ValveStatus;
  targetNodeRef?: string;
  curveRef?: string;
};

export type PumpData = LinkData & {
  speed?: number;
  speedPatternRef?: string;
  initialStatus?: PumpStatus;
  curveRef?: string;
  efficiencyCurveRef?: string;
};

export type CurvePointData = { x: number; y: number };

export type PipeMaterialEntryData = { age: number; roughness: number };

export type PipeMaterialData = {
  label: string;
  entries: PipeMaterialEntryData[];
};

export type CurveData = {
  ref: string;
  label?: string;
  points: CurvePointData[];
};

export type PatternData = {
  ref: string;
  label?: string;
  multipliers: number[];
};

export type ZoneData = {
  ref: string;
  label?: string;
  polygons: Position[][][];
  customAttributes?: CustomAttributeValues;
};

export type SelectionSetGroupData = {
  ref: string;
  label: string;
  parentRef?: string;
};

export type SelectionSetData = {
  ref: string;
  label?: string;
  groupRef?: string;
  nodeRefs: string[];
  linkRefs: string[];
};

export type ScriptData = {
  name: string;
  script: string;
};

export type RuleOperator = "<" | "<=" | "=" | ">=" | ">" | "!=";

export type RuleNodeQuantity = "pressure" | "head" | "level" | "demand";

export type RulePremiseData =
  | {
      subject: "node";
      node: ControlNodeRef;
      quantity: RuleNodeQuantity;
      operator: RuleOperator;
      value: number;
    }
  | {
      subject: "linkFlow";
      link: ControlLinkRef;
      operator: RuleOperator;
      value: number;
    }
  | { subject: "linkStatus"; link: ControlLinkRef; status: "open" | "closed" }
  | {
      subject: "clockTime" | "elapsedTime";
      operator: RuleOperator;
      value: number;
    };

export type RuleActionData = { link: ControlLinkRef } & ControlAction;

export type RuleData = {
  name: string;
  premises: RulePremiseData[];
  actions: RuleActionData[];
  priority?: number;
};

export type CustomerPointConnectionData = {
  pipeRef: string;
  nodeRef: string;
  snapPoint?: Position;
};

export type CustomerPointData = {
  ref: string;
  label?: string;
  coordinates: Position;
  demands?: DemandData[];
  connection?: CustomerPointConnectionData;
  customAttributes?: CustomAttributeValues;
};

export type ControlLinkKind = "pipe" | "pump" | "valve";
export type ControlNodeKind = "junction" | "reservoir" | "tank";

export type ControlLinkRef = { kind: ControlLinkKind; ref: string };
export type ControlNodeRef = { kind: ControlNodeKind; ref: string };

export type ControlAction = { setting: number } | { status: "open" | "closed" };

export type TankLevelControlData = {
  type: "tankLevel";
  link: ControlLinkRef;
  tankRef: string;
  on: { level: number } & ({ setting: number } | { status: "open" });
  off: { level: number };
};

export type TimedSettingStepData = { time: number } & ControlAction;

export type TimedSettingControlData = {
  type: "timedSetting";
  link: ControlLinkRef;
  steps: TimedSettingStepData[];
};

export type TankFloatControlData = {
  type: "tankFloat";
  link: ControlLinkRef;
  tankRef: string;
  minLevel: number;
  closeLevel?: number;
  continuousRegulation?: boolean;
};

export type VariableSpeedPumpQuantity = "pressure" | "level" | "flow";

export type VariableSpeedPumpScheduleStepData = {
  time: number;
  target: number;
};

export type VariableSpeedPumpTankLevelsData = {
  tankRef: string;
  onLevel: number;
  offLevel: number;
};

export type VariableSpeedPumpControlData = {
  type: "variableSpeedPump";
  link: ControlLinkRef;
  quantity: VariableSpeedPumpQuantity;
  target: ControlNodeRef | ControlLinkRef;
  value: number;
  minSpeed: number;
  maxSpeed: number;
  laggedPumpRefs: string[];
  schedule: VariableSpeedPumpScheduleStepData[];
  tankLevels?: VariableSpeedPumpTankLevelsData;
};

export type FlowModulatedSetpointInterpolation = "linear" | "step";

export type FlowModulatedSetpointPointData = {
  flow: number;
  pressure: number;
};

export type FlowModulatedSetpointControlData = {
  type: "flowModulatedSetpoint";
  link: ControlLinkRef;
  source: ControlLinkRef;
  points: FlowModulatedSetpointPointData[];
  interpolation: FlowModulatedSetpointInterpolation;
};

export type ControlData =
  | TankLevelControlData
  | TimedSettingControlData
  | TankFloatControlData
  | VariableSpeedPumpControlData
  | FlowModulatedSetpointControlData;

export type NetworkData = {
  junctions: JunctionData[];
  reservoirs: ReservoirData[];
  tanks: TankData[];
  pipes: PipeData[];
  pumps: PumpData[];
  valves: ValveData[];
  curves: CurveData[];
  patterns: PatternData[];
  controls: ControlData[];
  rules: RuleData[];
  customAttributes: CustomAttributeData[];
  zones: ZoneData[];
  selectionSetGroups: SelectionSetGroupData[];
  selectionSets: SelectionSetData[];
  customerPoints: CustomerPointData[];
  scripts: ScriptData[];
  pipeMaterials?: PipeMaterialData[];
  patternTimeStep?: number;
  simulationDuration?: number;
  qualityTimeStep?: number;
  ruleTimeStep?: number;
  viscosity?: number;
  trials?: number;
  headError?: number;
  flowChange?: number;
  rqtol?: number;
  headlossFormula?: HeadlossFormula;
  units: SourceUnits;
  crs: SourceCrs;
};

export const emptyNetworkData = (): NetworkData => ({
  junctions: [],
  reservoirs: [],
  tanks: [],
  pipes: [],
  pumps: [],
  valves: [],
  curves: [],
  patterns: [],
  controls: [],
  rules: [],
  customAttributes: [],
  zones: [],
  selectionSetGroups: [],
  selectionSets: [],
  customerPoints: [],
  scripts: [],
  units: {},
  crs: { type: "unknown" },
});
