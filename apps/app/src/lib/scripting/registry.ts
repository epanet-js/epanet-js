import type {
  AssetId,
  CurveType,
  CustomerPointId,
  DemandAdjustment,
  DemandAdjustments,
  HeadlossFormula,
  ModelFactories,
  PatternId,
  PatternType,
} from "@epanet-js/hydraulic-model";
import type { ScriptingFeature } from "@epanet-js/scripting-docs";
import type { UnitsSpec } from "@epanet-js/project-settings";
import type { Projection } from "@epanet-js/projections";
import type { Unit } from "@epanet-js/quantity";
import type { SimulationInp, SimulationSettings } from "@epanet-js/simulation";
import type { HydraulicModel } from "src/hydraulic-model";

export type ScriptConsoleLevel = "log" | "warn" | "error";

export type ScriptEvent =
  | { type: "console"; level: ScriptConsoleLevel; text: string }
  | { type: "console-table"; columns: string[]; rows: string[][] }
  | { type: "progress"; fraction: number; message: string | null };

export type ScriptAttachment = { name: string; content: string };

export type ScriptSelectionSet = { label: string; targets: ScriptTargets };

export type ScriptOutputSelectionSet = ScriptSelectionSet & { commit: boolean };

export type ScriptDemandAdjustmentChanges = {
  edited: DemandAdjustment[] | null;
  switchedTo: string | null;
};

export type ScriptBBox = [
  minLng: number,
  minLat: number,
  maxLng: number,
  maxLat: number,
];

export type ScriptBookmark = { label: string; bbox: ScriptBBox };

export type ScriptOutputBookmark = ScriptBookmark & { commit: boolean };

export type ScriptViewport = {
  bounds: ScriptBBox;
  center: [lng: number, lat: number];
  zoom: number;
};

export type ScriptTargets = {
  assetIds: AssetId[];
  customerPointIds: CustomerPointId[];
};

export type ScriptProject = {
  name: string;
  fileName: string | null;
  source: "project" | "inp" | "new";
  isDemo: boolean;
  unitSystem: string;
  headlossFormula: HeadlossFormula;
};

export type ScriptSimulationSettings = {
  version: string;
  duration: number;
  hydraulicTimestep: number;
  reportTimestep: number;
  patternTimestep: number;
  qualityTimestep: number | null;
  ruleTimestep: number | null;
  globalDemandMultiplier: number;
  demandModel: "DDA" | "PDA";
  minimumPressure: number;
  requiredPressure: number;
  pressureExponent: number;
  emitterExponent: number;
  backflowAllowed: boolean;
  trials: number;
  accuracy: number;
  unbalancedMode: "STOP" | "CONTINUE";
  unbalancedExtraTrials: number;
  headError: number;
  flowChange: number;
  checkFreq: number;
  maxCheck: number;
  dampLimit: number;
  viscosity: number;
  specificGravity: number;
  quality: "none" | "chemical" | "age" | "trace";
  qualityChemicalName: string;
  qualityMassUnit: "mg/L" | "ug/L";
  qualityTraceNodeId: AssetId | null;
  tolerance: number;
  diffusivity: number;
  reactionBulkOrder: number;
  reactionWallOrder: number;
  reactionTankOrder: number;
  reactionGlobalBulk: number;
  reactionGlobalWall: number;
  reactionLimitingPotential: number;
  reactionRoughnessCorrelation: number;
  reportEnergy: boolean;
  energyGlobalEfficiency: number;
  energyGlobalPrice: number;
  energyGlobalPatternId: PatternId | null;
  energyDemandCharge: number;
  statusReport: "YES" | "NO" | "FULL";
};

export type ScriptSimulationStatus =
  | "success"
  | "warning"
  | "failure"
  | "stopped";

export type ScriptResultsLocation = {
  appId: string;
  scenarioKey: string;
  runId: string;
};

export type ScriptSimulationRun = {
  runId: string;
  status: ScriptSimulationStatus;
  report: string;
  location: ScriptResultsLocation | null;
};

export type ScriptLastResults = {
  status: ScriptSimulationStatus;
  report: string;
  isStale: boolean;
  currentStep: number;
  location: ScriptResultsLocation | null;
};

export type ScriptRunOutcome =
  | {
      status: "success";
      edits: Uint8Array | null;
      currentRunId: string | null;
      demandAdjustments: ScriptDemandAdjustmentChanges;
      selection: ScriptTargets | null;
      zoomTo:
        | ((
            | { type: "targets"; targets: ScriptTargets }
            | { type: "bbox"; bbox: ScriptBBox }
          ) & { maxZoom: number | null })
        | null;
      attachments: ScriptAttachment[];
      selectionSets: ScriptOutputSelectionSet[];
      bookmarks: ScriptOutputBookmark[];
      usage: string[];
    }
  | {
      status: "error";
      error: { name: string; message: string; line: number | null };
      usage: string[];
    }
  | { status: "cancelled" };

export type ScriptRunHandle = {
  finished: Promise<ScriptRunOutcome>;
  cancel: () => void;
};

export type ScriptTargetType =
  | "junction"
  | "reservoir"
  | "tank"
  | "pipe"
  | "pump"
  | "valve"
  | "customerPoint";

export type ScriptParameter =
  | {
      key: string;
      type: "boolean";
      label: string;
      description: string | null;
      default: boolean;
    }
  | {
      key: string;
      type: "text";
      label: string;
      description: string | null;
      default: string | null;
      options: { value: string; label: string }[] | null;
      optional: boolean;
    }
  | {
      key: string;
      type: "number";
      label: string;
      description: string | null;
      default: number | null;
      options: number[] | null;
      optional: boolean;
    }
  | {
      key: string;
      type:
        | "diameter"
        | "tankDiameter"
        | "length"
        | "elevation"
        | "level"
        | "head"
        | "unitHeadloss"
        | "pressure"
        | "velocity"
        | "flow"
        | "demand"
        | "volume"
        | "area"
        | "power"
        | "chemicalConcentration";
      label: string;
      description: string | null;
      default: number | null;
      options: number[] | null;
      unit: Unit;
      optional: boolean;
    }
  | {
      key: string;
      type: "asset" | "assets";
      label: string;
      description: string | null;
      types: ScriptTargetType[];
      startsFromSelection: boolean;
      optional: boolean;
    }
  | {
      key: string;
      type: "curve";
      label: string;
      description: string | null;
      itemTypes: CurveType[] | null;
      optional: boolean;
    }
  | {
      key: string;
      type: "pattern";
      label: string;
      description: string | null;
      itemTypes: PatternType[] | null;
      optional: boolean;
    }
  | {
      key: string;
      type: "pipeMaterial";
      label: string;
      description: string | null;
      optional: boolean;
    };

export type ScriptParameterValue =
  | boolean
  | string
  | number
  | ScriptTargets
  | null;

export type ScriptParametersReading =
  | { status: "none" }
  | { status: "valid"; parameters: ScriptParameter[] }
  | { status: "invalid"; message: string; line: number }
  | { status: "unparseable" };

export type ExampleScript = {
  id: string;
  name: string;
  source: string;
  paid: boolean;
};

export type Scripting = {
  startScriptRun: (input: {
    source: string;
    model: HydraulicModel;
    factories: ModelFactories;
    units: UnitsSpec;
    selected: ScriptTargets;
    selectionSets: ScriptSelectionSet[];
    bookmarks: ScriptBookmark[];
    viewport: ScriptViewport | null;
    project: ScriptProject;
    simulation: ScriptSimulationSettings;
    inp: {
      simulationSettings: SimulationSettings;
      projection: Projection;
      isInpBufferOn: boolean;
      demandAdjustments?: DemandAdjustments;
    };
    lastResults: ScriptLastResults | null;
    hasScenarios: boolean;
    isDeleteZoneOn: boolean;
    features: ScriptingFeature[];
    editsBlockedReason: string | null;
    pipeDefaults: { diameter: number | null; roughness: number | null };
    parameterValues: Record<string, ScriptParameterValue>;
    simulate: (inp: SimulationInp) => Promise<ScriptSimulationRun>;
    fetchElevations: (
      positions: [number, number][],
    ) => Promise<(number | null)[]>;
    onEvent: (event: ScriptEvent) => void;
  }) => ScriptRunHandle;
  exampleScripts: ExampleScript[];
  readScriptParameters: (
    source: string,
    units: UnitsSpec,
  ) => ScriptParametersReading;
};

let scripting: Scripting | null = null;

export const registerScripting = (implementation: Scripting): void => {
  scripting = implementation;
};

export const getScripting = (): Scripting | null => scripting;
