import { createStore } from "jotai";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { SessionHistory } from "src/lib/persistence/session-history";
import { selectionAtom } from "src/state/selection";
import {
  FileInfo,
  inpFileInfoAtom,
  recentFilesStoreAtom,
} from "src/state/file-system";
import { RecentFilesStore } from "src/lib/recent-files";
import { InMemoryKeyValueStore } from "src/infra/storage";
import { basemapAtom, defaultBasemapState, type Basemap } from "src/state/map";
import { modeAtom } from "src/state/mode";
import {
  SimulationFinished,
  SimulationState,
  initialSimulationState,
  simulationStepAtom,
} from "src/state/simulation";
import { Store } from "src/state";
import type { ResultsReader } from "@epanet-js/simulation";
import { Mode } from "src/state/mode";
import { Asset, HydraulicModel } from "src/hydraulic-model";
import { ExportOptions } from "src/types/export";
import { ILayerConfig } from "src/types";
import type { Sel } from "src/selection";
import { USelection } from "src/selection";
import { nanoid } from "nanoid";
import {
  LinkSymbology,
  NodeSymbology,
  nullSymbologySpec,
} from "src/map/symbology";
import type { SimulationSettings } from "src/simulation/simulation-settings";
import {
  RangeColorRule,
  nullRangeColorRule,
} from "src/map/symbology/range-color-rule";
import { linkSymbologyAtom, nodeSymbologyAtom } from "src/state/map-symbology";
import { LabelRule } from "src/map/symbology/symbology-types";
import { Locale } from "@epanet-js/i18n/locale";
import { localeAtom } from "src/state/locale";
import { branchStateAtom } from "src/state/branch-state";
import {
  markProjectUnsavedAtom,
  resetProjectRevision,
} from "src/state/project-revision";
import { worktreeAtom } from "src/state/scenarios";
import { LabelManager } from "@epanet-js/hydraulic-model";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";

export const setInitialState = (
  args: {
    store?: Store;
    hydraulicModel?: HydraulicModel;
    sessionHistory?: SessionHistory;
    selection?: Sel;
    fileInfo?: FileInfo | null;
    basemap?: Basemap;
    nodeSymbology?: NodeSymbology;
    linkSymbology?: LinkSymbology;
    locale?: Locale;
    mode?: Mode;
    simulation?: SimulationState;
    simulationStep?: number | null;
    simulationResults?: ResultsReader | null;
    simulationSettings?: SimulationSettings;
    isProjectSaved?: boolean;
    labelManager?: LabelManager;
  } = {},
): Store => {
  const {
    store = createStore(),
    hydraulicModel = HydraulicModelBuilder.with().build(),
    sessionHistory = new SessionHistory(hydraulicModel.version),
    selection = USelection.none(),
    fileInfo = null,
    basemap = { ...defaultBasemapState, visible: false },
    nodeSymbology = nullSymbologySpec.node,
    linkSymbology = nullSymbologySpec.link,
    locale = "en",
    mode = Mode.NONE,
    simulation = initialSimulationState,
    simulationStep = null,
    simulationResults = null,
    simulationSettings,
    isProjectSaved = true,
    labelManager = new LabelManager(),
  } = args;
  const simulationStepWasExplicit = "simulationStep" in args;
  const recentFilesKv = new InMemoryKeyValueStore();
  recentFilesKv.defineStore("recent-files", "id");
  store.set(recentFilesStoreAtom, new RecentFilesStore(recentFilesKv));

  store.set(selectionAtom, selection);
  store.set(simulationStepAtom, simulationStep);
  store.set(inpFileInfoAtom, fileInfo);
  store.set(basemapAtom, basemap);
  store.set(nodeSymbologyAtom, nodeSymbology);
  store.set(linkSymbologyAtom, linkSymbology);
  store.set(localeAtom, locale);
  store.set(modeAtom, { mode });
  if (simulationResults) {
    if (!simulationStepWasExplicit) {
      store.set(simulationStepAtom, 0);
    }
  }
  const branchSimulation: SimulationState =
    simulationResults && !("epsResultsReader" in simulation)
      ? ({
          status: "success",
          report: "",
          modelVersion: hydraulicModel.version,
          settingsVersion: "",
          epsResultsReader: {
            timestepCount: 1,
            getResultsForTimestep: () => Promise.resolve(simulationResults),
            getHeadRangesForNodes: (ids: unknown[]) =>
              ids.map(() => [Infinity, -Infinity] as [number, number]),
          },
        } as unknown as SimulationState)
      : simulation;

  const branchStates = new Map([
    [
      "main",
      {
        version: hydraulicModel.version,
        hydraulicModel,
        labelManager,
        sessionHistory,
        simulation: branchSimulation,
        simulationSourceId: "main",
        simulationSettings: simulationSettings ?? defaultSimulationSettings,
      },
    ],
  ]);
  store.set(branchStateAtom, branchStates);

  resetProjectRevision(store.set, store.get(worktreeAtom), branchStates);
  if (!isProjectSaved) {
    store.set(markProjectUnsavedAtom);
  }

  return store;
};

export const aLayerConfig = (
  data: Partial<ILayerConfig> = {},
): ILayerConfig => {
  const defaults: ILayerConfig = {
    id: nanoid(),
    name: "NAME",
    type: "MAPBOX",
    token: "TOKEN",
    url: "URL",
    opacity: 1,
    isBasemap: false,
    at: "a0",
    tms: false,
    visibility: true,
    labelVisibility: true,
  };
  return { ...defaults, ...data } as ILayerConfig;
};

export const aFileInfo = (data: Partial<FileInfo> | null) => {
  const defaults = {
    name: "NAME",
    handle: undefined,
    isMadeByApp: true,
    isDemoNetwork: false,
    options: { type: "inp" } as ExportOptions,
  };
  return { ...defaults, ...data };
};

export const aSimulationSuccess = ({
  report = "CONTENT",
  modelVersion = "1",
} = {}): SimulationFinished => {
  return {
    status: "success",
    report,
    modelVersion,
    settingsVersion: "",
  };
};

export const aSimulationFailure = ({
  report = "CONTENT",
  modelVersion = "1",
} = {}): SimulationFinished => {
  return {
    status: "failure",
    report,
    modelVersion,
    settingsVersion: "",
  };
};

export const aSingleSelection = ({ id = 1 }: { id?: Asset["id"] } = {}): Sel =>
  USelection.singleAsset(id);

export const aNodeSymbology = ({
  colorRule: partialColorRule = {},
  labelRule = null,
}: {
  colorRule?: Partial<RangeColorRule>;
  labelRule?: LabelRule;
}): NodeSymbology => {
  const colorRule = aRangeColorRule(partialColorRule);
  return {
    ...nullSymbologySpec.node,
    colorRule,
    labelRule,
  };
};

export const aLinkSymbology = ({
  colorRule: partialColorRule = {},
  labelRule = null,
}: {
  colorRule?: Partial<RangeColorRule>;
  labelRule?: LabelRule;
}): LinkSymbology => {
  const colorRule = aRangeColorRule({ property: "flow", ...partialColorRule });
  return {
    ...nullSymbologySpec.link,
    colorRule,
    labelRule,
  };
};

const anyColor = "#f12345";
export const aRangeColorRule = (
  symbology: Partial<RangeColorRule>,
): RangeColorRule => {
  const defaults: RangeColorRule = {
    ...nullRangeColorRule,
    property: "pressure",
    unit: "m",
    interpolate: "step",
    rampName: "Temps",
    mode: "equalIntervals",
    absValues: false,
    fallbackEndpoints: [0, 100],
    breaks: [20, 30],
    colors: [anyColor, anyColor, anyColor],
  };

  const breaks = symbology.breaks || defaults.breaks;
  const colors = symbology.colors || defaults.colors;

  return {
    ...defaults,
    ...symbology,
    breaks,
    colors,
  };
};

export const aMultiSelection = ({
  ids = [],
}: { ids?: Asset["id"][] } = {}): Sel => USelection.fromAssetIds(ids);

export const nullSelection: Sel = USelection.none();

export type SimulationData = {
  pipes?: Record<
    number,
    Partial<{
      flow: number;
      velocity: number;
      headloss: number;
      unitHeadloss: number;
      leakage: number | null;
      status: "open" | "closed";
      waterAge: number | null;
      waterTrace: number | null;
      chemicalConcentration: number | null;
    }>
  >;
  junctions?: Record<
    number,
    Partial<{
      pressure: number;
      head: number;
      demand: number;
      leakage: number | null;
      minPressure: number;
      maxPressure: number;
      waterAge: number | null;
      waterTrace: number | null;
      chemicalConcentration: number | null;
    }>
  >;
  pumps?: Record<
    number,
    Partial<{
      flow: number;
      head: number;
      status: "on" | "off";
      statusWarning: "cannot-deliver-flow" | "cannot-deliver-head" | null;
      waterAge: number | null;
      waterTrace: number | null;
      chemicalConcentration: number | null;
    }>
  >;
  valves?: Record<
    number,
    Partial<{
      flow: number;
      velocity: number;
      headloss: number;
      status: "active" | "open" | "closed";
      statusWarning: "cannot-deliver-flow" | "cannot-deliver-pressure" | null;
      waterAge: number | null;
      waterTrace: number | null;
      chemicalConcentration: number | null;
    }>
  >;
  tanks?: Record<
    number,
    Partial<{
      pressure: number;
      head: number;
      netFlow: number;
      level: number;
      volume: number;
      minPressure: number;
      maxPressure: number;
      waterAge: number | null;
      waterTrace: number | null;
      chemicalConcentration: number | null;
    }>
  >;
  reservoirs?: Record<
    number,
    Partial<{
      pressure: number;
      head: number;
      netFlow: number;
      minPressure: number;
      maxPressure: number;
      waterAge: number | null;
      waterTrace: number | null;
      chemicalConcentration: number | null;
    }>
  >;
};

export const createMockResultsReader = (
  data: SimulationData = {},
): ResultsReader => ({
  getPipe: (id) => {
    const sim = data.pipes?.[id];
    if (!sim) return null;
    return {
      type: "pipe",
      flow: sim.flow ?? 0,
      velocity: sim.velocity ?? 0,
      headloss: sim.headloss ?? 0,
      unitHeadloss: sim.unitHeadloss ?? 0,
      leakage: sim.leakage ?? null,
      status: sim.status ?? "open",
      waterAge: sim.waterAge ?? null,
      waterTrace: sim.waterTrace ?? null,
      chemicalConcentration: sim.chemicalConcentration ?? null,
    };
  },
  getJunction: (id) => {
    const sim = data.junctions?.[id];
    if (!sim) return null;
    const pressure = sim.pressure ?? 0;
    return {
      type: "junction",
      pressure,
      head: sim.head ?? 0,
      demand: sim.demand ?? 0,
      leakage: sim.leakage ?? null,
      minPressure: sim.minPressure ?? pressure,
      maxPressure: sim.maxPressure ?? pressure,
      waterAge: sim.waterAge ?? null,
      waterTrace: sim.waterTrace ?? null,
      chemicalConcentration: sim.chemicalConcentration ?? null,
    };
  },
  getPump: (id) => {
    const sim = data.pumps?.[id];
    if (!sim) return null;
    return {
      type: "pump",
      flow: sim.flow ?? 0,
      head: sim.head ?? 0,
      status: sim.status ?? "on",
      statusWarning: sim.statusWarning ?? null,
      waterAge: sim.waterAge ?? null,
      waterTrace: sim.waterTrace ?? null,
      chemicalConcentration: sim.chemicalConcentration ?? null,
    };
  },
  getValve: (id) => {
    const sim = data.valves?.[id];
    if (!sim) return null;
    return {
      type: "valve",
      flow: sim.flow ?? 0,
      velocity: sim.velocity ?? 0,
      headloss: sim.headloss ?? 0,
      status: sim.status ?? "active",
      statusWarning: sim.statusWarning ?? null,
      waterAge: sim.waterAge ?? null,
      waterTrace: sim.waterTrace ?? null,
      chemicalConcentration: sim.chemicalConcentration ?? null,
    };
  },
  getTank: (id) => {
    const sim = data.tanks?.[id];
    if (!sim) return null;
    const pressure = sim.pressure ?? 0;
    return {
      type: "tank",
      pressure,
      head: sim.head ?? 0,
      netFlow: sim.netFlow ?? 0,
      level: sim.level ?? 0,
      volume: sim.volume ?? 0,
      minPressure: sim.minPressure ?? pressure,
      maxPressure: sim.maxPressure ?? pressure,
      waterAge: sim.waterAge ?? null,
      waterTrace: sim.waterTrace ?? null,
      chemicalConcentration: sim.chemicalConcentration ?? null,
    };
  },
  getReservoir: (id) => {
    const sim = data.reservoirs?.[id];
    if (!sim) return null;
    const pressure = sim.pressure ?? 0;
    return {
      type: "reservoir",
      pressure,
      head: sim.head ?? 0,
      netFlow: sim.netFlow ?? 0,
      minPressure: sim.minPressure ?? pressure,
      maxPressure: sim.maxPressure ?? pressure,
      waterAge: sim.waterAge ?? null,
      waterTrace: sim.waterTrace ?? null,
      chemicalConcentration: sim.chemicalConcentration ?? null,
    };
  },
  getAllValues: (property) => {
    const junctions = Object.values(data.junctions ?? {});
    const pipes = Object.values(data.pipes ?? {});
    const finite = (values: number[]) =>
      Float32Array.from(values.filter(Number.isFinite));
    switch (property) {
      case "pressure":
        return finite(junctions.map((j) => j.pressure ?? 0));
      case "head":
        return finite(junctions.map((j) => j.head ?? 0));
      case "actualDemand":
        return finite(junctions.map((j) => j.demand ?? 0));
      case "flow":
        return finite(pipes.map((p) => p.flow ?? 0));
      case "velocity":
        return finite(pipes.map((p) => p.velocity ?? 0));
      default:
        return new Float32Array();
    }
  },
  getPumpEnergy: () => null,
  getLinkSetting: () => null,
});
