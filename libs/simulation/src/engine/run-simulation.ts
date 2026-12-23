import {
  CountType,
  InitHydOption,
  LinkProperty,
  LinkType,
  NodeProperty,
  NodeType,
  TimeParameter,
  Project,
} from "epanet-js";
import { Workspace } from "epanet-js/slim";
import { EpanetEngine as EpanetEngineWithLsx } from "epanet-js/engines/v2.3.5-lsx";
import type { SimulationStatus } from "../result";
import type { SimulationInp } from "../build-inp";
import { PROLOG_SIZE, EPILOG_SIZE } from "../simulation-metadata";
import {
  type IKeyBufferStore,
  RESULTS_OUT_KEY,
  TANK_VOLUMES_KEY,
  PUMP_STATUS_KEY,
  NODE_STATS_KEY,
  LINK_LEAKAGE_KEY,
  NODE_LEAKAGE_KEY,
} from "../results-store";

export type EPSSimulationResult = {
  status: SimulationStatus;
  report: string;
  metadata: ArrayBuffer;
  jsError?: string;
  errorKind?: "oom" | "storage" | "quota";
  simulationStats?: { nodeCount: number; linkCount: number; stepCount: number };
};

export type SimulationProgress = {
  currentTime: number;
  totalDuration: number;
  phase: "hydraulic" | "quality" | "finalizing";
};

export type ProgressCallback = (progress: SimulationProgress) => void;

export type EngineProgressCallback = (
  progress: SimulationProgress,
) => boolean | void | Promise<boolean | void>;

const LEAK_AREA = 26 as LinkProperty;
const LEAK_EXPANSION = 27 as LinkProperty;
const LINK_LEAKAGE = 28 as LinkProperty;
const NODE_LEAKAGE = 30 as NodeProperty;

let sharedWorkspace: Workspace | null = null;

export const warmupSimulationEngine = async (): Promise<void> => {
  await getSharedWorkspace();
};

export const resetSimulationWorkerForTest = (): void => {
  sharedWorkspace = null;
};

const getSharedWorkspace = async (): Promise<Workspace> => {
  if (!sharedWorkspace) {
    sharedWorkspace = new Workspace();
    await sharedWorkspace.loadModuleVersion(EpanetEngineWithLsx);
  }
  return sharedWorkspace;
};

const disposeSharedWorkspace = (): void => {
  sharedWorkspace = null;
};

const workspaceFiles = ["net.inp", "report.rpt", "results.out"];

const cleanupWorkspaceFiles = (ws: Workspace): void => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
  const fs = ws.instance.FS as { unlink: (path: string) => void };
  for (const file of workspaceFiles) {
    try {
      fs.unlink(file);
    } catch {
      // File may not exist if the run failed before creating it
    }
  }
};

export const runSimulation = async (
  inp: SimulationInp,
  {
    store,
    onProgress,
    flags = {},
  }: {
    store: IKeyBufferStore;
    onProgress: EngineProgressCallback;
    flags?: Record<string, boolean>;
  },
): Promise<EPSSimulationResult> => {
  // eslint-disable-next-line no-console
  if (Object.keys(flags).length) console.log("Running with flags", flags);

  const ws = await getSharedWorkspace();

  const model = new Project(ws);
  ws.writeFile("net.inp", inp);

  let timestepCount = 0;
  let nodeCount = 0;
  let linkCount = 0;
  let stopped = false;
  try {
    model.open("net.inp", "report.rpt", "results.out");
    nodeCount = model.getCount(CountType.NodeCount);
    linkCount = model.getCount(CountType.LinkCount);

    const missingDataAccumulator = new MissingSimulationDataAccumulator(model);
    const totalDuration = model.getTimeParameter(TimeParameter.Duration);
    const reportStart = model.getTimeParameter(TimeParameter.ReportStart);
    const reportStep = model.getTimeParameter(TimeParameter.ReportStep);
    const isReportingTime = (time: number) =>
      time >= reportStart && (time - reportStart) % reportStep === 0;

    model.openH();
    model.initH(InitHydOption.SaveAndInit);
    do {
      timestepCount++;
      const currentTime = model.runH();
      missingDataAccumulator.appendNodeStats(model, currentTime);
      if (isReportingTime(currentTime)) {
        missingDataAccumulator.appendReportingStep(model);
      }
      const keepGoing = await onProgress({
        currentTime,
        totalDuration,
        phase: "hydraulic",
      });
      if (keepGoing === false) {
        stopped = true;
        break;
      }
    } while (model.nextH() > 0);

    model.closeH();
    try {
      model.saveH();
    } catch (e) {
      if (!stopped) throw e;
    }

    if (flags.runQuality && !stopped) {
      model.openQ();
      model.initQ(InitHydOption.Save);
      do {
        const currentTime = model.runQ();
        const keepGoing = await onProgress({
          currentTime,
          totalDuration,
          phase: "quality",
        });
        if (keepGoing === false) {
          stopped = true;
          break;
        }
      } while (model.nextQ() > 0);
      model.closeQ();
    }

    await onProgress({
      currentTime: totalDuration,
      totalDuration,
      phase: "finalizing",
    });

    model.close();
    const report = ws.readFile("report.rpt");

    if (stopped) {
      return {
        status: "stopped",
        report: curateReport(report),
        metadata: new ArrayBuffer(PROLOG_SIZE + EPILOG_SIZE),
      };
    }

    const { resultsBuffer, metadata } = extractResultsData(ws);

    try {
      await store.save(RESULTS_OUT_KEY, resultsBuffer);
      await store.save(TANK_VOLUMES_KEY, missingDataAccumulator.tankVolumes());
      await store.save(PUMP_STATUS_KEY, missingDataAccumulator.pumpStatus());
      await store.save(NODE_STATS_KEY, missingDataAccumulator.nodeStats());
      await store.save(LINK_LEAKAGE_KEY, missingDataAccumulator.linkLeakage());
      await store.save(NODE_LEAKAGE_KEY, missingDataAccumulator.nodeLeakage());
    } catch (error) {
      // The simulation succeeded; only persisting results to the store failed.
      await store.clearRun().catch(() => {});
      return {
        status: "failure",
        report: curateReport(report),
        metadata: new ArrayBuffer(PROLOG_SIZE + EPILOG_SIZE),
        jsError: (error as Error).message,
        errorKind:
          (error as Error).name === "QuotaExceededError" ? "quota" : "storage",
        simulationStats: { nodeCount, linkCount, stepCount: timestepCount },
      };
    }

    return {
      status: report.includes("WARNING") ? "warning" : "success",
      report: curateReport(report),
      metadata,
    };
  } catch (error) {
    try {
      model.close();
    } catch {
      // WASM memory may be corrupted, ignore cleanup errors
    }

    let report = "";
    try {
      report = ws.readFile("report.rpt");
    } catch {
      // Report file may not be readable if WASM memory is corrupted
    }

    const errorMessage = (error as Error).message;
    const isWasmMemoryError =
      error instanceof WebAssembly.RuntimeError ||
      errorMessage.includes("memory access out of bounds");
    const isJsHeapOom =
      error instanceof RangeError &&
      errorMessage.includes("Array buffer allocation failed");
    const isOutOfMemory = isWasmMemoryError || isJsHeapOom;
    const isEpanetError = /EPANET Error|^Error \d+/.test(errorMessage);

    if (isOutOfMemory) {
      disposeSharedWorkspace();
    }

    const displayMessage = isOutOfMemory
      ? `The simulation ran out of memory at timestep ${timestepCount}. The network may be too large for the current engine. (${errorMessage})`
      : errorMessage;
    const oomReason = isWasmMemoryError
      ? "WASM memory access out of bounds"
      : "Array buffer allocation failed";

    return {
      status: "failure",
      report: report.length > 0 ? curateReport(report) : displayMessage,
      metadata: new ArrayBuffer(PROLOG_SIZE + EPILOG_SIZE),
      jsError: isEpanetError
        ? undefined
        : isOutOfMemory
          ? oomReason
          : displayMessage,
      errorKind: isOutOfMemory ? "oom" : undefined,
      simulationStats: { nodeCount, linkCount, stepCount: timestepCount },
    };
  } finally {
    if (sharedWorkspace) {
      cleanupWorkspaceFiles(sharedWorkspace);
    }
  }
};

const curateReport = (input: string): string => {
  const errorOnlyOncePerLine = /(Error [A-Za-z0-9]+:)(?=.*\1)/g;
  return input.replace(errorOnlyOncePerLine, "");
};

const extractResultsData = (ws: Workspace) => {
  const resultsOutBinary = ws.readFile("results.out", "binary");
  const fileSize = resultsOutBinary.byteLength;
  const metadata = new ArrayBuffer(PROLOG_SIZE + EPILOG_SIZE);
  const metadataView = new Uint8Array(metadata);
  metadataView.set(new Uint8Array(resultsOutBinary.buffer, 0, PROLOG_SIZE), 0);
  metadataView.set(
    new Uint8Array(
      resultsOutBinary.buffer,
      fileSize - EPILOG_SIZE,
      EPILOG_SIZE,
    ),
    PROLOG_SIZE,
  );

  return {
    resultsBuffer: resultsOutBinary.buffer as ArrayBuffer,
    metadata,
  };
};

class MissingSimulationDataAccumulator {
  private nodeCount: number;
  private linkCount: number;
  private supplySourcesCount: number;
  private pumpCount: number;
  private supplySourceIndices: number[] = [];
  private pumpIndices: number[] = [];
  private tankVolumesPerTimestep: number[][] = [];
  private pumpStatusPerTimestep: number[][] = [];
  private hasLeakage = false;
  private linkLeakagePerTimestep: number[][] = [];
  private nodeLeakagePerTimestep: number[][] = [];
  private readonly _nodeStats: {
    headMin: Float32Array;
    headMax: Float32Array;
    pressureMin: Float32Array;
    pressureMax: Float32Array;
    headMinTime: Uint32Array;
    headMaxTime: Uint32Array;
    pressureMinTime: Uint32Array;
    pressureMaxTime: Uint32Array;
  };

  constructor(model: Project) {
    this.nodeCount = model.getCount(CountType.NodeCount);
    this.linkCount = model.getCount(CountType.LinkCount);
    this._nodeStats = {
      headMin: new Float32Array(this.nodeCount).fill(Infinity),
      headMax: new Float32Array(this.nodeCount).fill(-Infinity),
      pressureMin: new Float32Array(this.nodeCount).fill(Infinity),
      pressureMax: new Float32Array(this.nodeCount).fill(-Infinity),
      headMinTime: new Uint32Array(this.nodeCount),
      headMaxTime: new Uint32Array(this.nodeCount),
      pressureMinTime: new Uint32Array(this.nodeCount),
      pressureMaxTime: new Uint32Array(this.nodeCount),
    };

    for (let i = 1; i <= this.nodeCount; i++) {
      const nodeType = model.getNodeType(i);
      if (nodeType === NodeType.Tank || nodeType === NodeType.Reservoir) {
        this.supplySourceIndices.push(i);
      }
    }
    this.supplySourcesCount = this.supplySourceIndices.length;

    for (let i = 1; i <= this.linkCount; i++) {
      const linkType = model.getLinkType(i);
      if (linkType === LinkType.Pump) {
        this.pumpIndices.push(i);
      }
      if (
        !this.hasLeakage &&
        (linkType === LinkType.Pipe || linkType === LinkType.CVPipe) &&
        (model.getLinkValue(i, LEAK_AREA) > 0 ||
          model.getLinkValue(i, LEAK_EXPANSION) > 0)
      ) {
        this.hasLeakage = true;
      }
    }
    this.pumpCount = this.pumpIndices.length;
  }

  appendNodeStats(model: Project, currentTime: number) {
    const stats = this._nodeStats;
    const heads = model.getNodeValues(NodeProperty.Head);
    for (let i = 0; i < this.nodeCount; i++) {
      const h = Math.fround(heads[i]);
      if (h < stats.headMin[i]) {
        stats.headMin[i] = h;
        stats.headMinTime[i] = currentTime;
      }
      if (h > stats.headMax[i]) {
        stats.headMax[i] = h;
        stats.headMaxTime[i] = currentTime;
      }
    }

    const pressures = model.getNodeValues(NodeProperty.Pressure);
    for (let i = 0; i < this.nodeCount; i++) {
      const p = Math.fround(pressures[i]);
      if (p < stats.pressureMin[i]) {
        stats.pressureMin[i] = p;
        stats.pressureMinTime[i] = currentTime;
      }
      if (p > stats.pressureMax[i]) {
        stats.pressureMax[i] = p;
        stats.pressureMaxTime[i] = currentTime;
      }
    }
  }

  appendReportingStep(model: Project) {
    if (this.supplySourcesCount > 0) {
      const volumes: number[] = [];
      for (const nodeIndex of this.supplySourceIndices) {
        const volume = model.getNodeValue(nodeIndex, NodeProperty.TankVolume);
        volumes.push(volume);
      }
      this.tankVolumesPerTimestep.push(volumes);
    }

    if (this.pumpCount > 0) {
      const statuses: number[] = [];
      for (const linkIndex of this.pumpIndices) {
        const status = model.getLinkValue(linkIndex, LinkProperty.PumpState);
        statuses.push(status);
      }
      this.pumpStatusPerTimestep.push(statuses);
    }

    if (this.hasLeakage) {
      this.linkLeakagePerTimestep.push(model.getLinkValues(LINK_LEAKAGE));
      this.nodeLeakagePerTimestep.push(model.getNodeValues(NODE_LEAKAGE));
    }
  }

  tankVolumes(): ArrayBuffer {
    if (this.supplySourcesCount === 0) return new ArrayBuffer(0);

    const tankVolumesBinary = new Float32Array(
      this.tankVolumesPerTimestep.flat(),
    );
    return tankVolumesBinary.buffer;
  }

  pumpStatus(): ArrayBuffer {
    if (this.pumpCount === 0) return new ArrayBuffer(0);

    const pumpStatusBinary = new Float32Array(
      this.pumpStatusPerTimestep.flat(),
    );
    return pumpStatusBinary.buffer;
  }

  linkLeakage(): ArrayBuffer {
    if (!this.hasLeakage) return new ArrayBuffer(0);

    return new Float32Array(this.linkLeakagePerTimestep.flat()).buffer;
  }

  nodeLeakage(): ArrayBuffer {
    if (!this.hasLeakage) return new ArrayBuffer(0);

    return new Float32Array(this.nodeLeakagePerTimestep.flat()).buffer;
  }

  nodeStats(): ArrayBuffer {
    const N = this.nodeCount;
    const out = new Float32Array(N * 8);
    for (let i = 0; i < N; i++) {
      out[i] = this._nodeStats.headMin[i]; // block 0: min head
      out[N + i] = this._nodeStats.headMax[i]; // block 1: max head
      out[2 * N + i] = this._nodeStats.pressureMin[i]; // block 2: min pressure
      out[3 * N + i] = this._nodeStats.pressureMax[i]; // block 3: max pressure
    }
    const times = new Uint32Array(
      out.buffer,
      N * 4 * Float32Array.BYTES_PER_ELEMENT,
    );
    times.set(this._nodeStats.headMinTime, 0); // block 4: min head time
    times.set(this._nodeStats.headMaxTime, N); // block 5: max head time
    times.set(this._nodeStats.pressureMinTime, 2 * N); // block 6: min pressure time
    times.set(this._nodeStats.pressureMaxTime, 3 * N); // block 7: max pressure time
    return out.buffer;
  }
}
