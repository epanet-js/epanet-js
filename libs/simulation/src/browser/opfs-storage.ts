import { IKeyBufferStore, ISyncKeyBufferReader } from "../results-store";

const ROOT_DIR = "epanet-simulation";
const TEMP_ROOT_DIR = "epanet-temp";
const LEGACY_HEARTBEAT_KEY_PREFIX = "last-simulation-access:";

type SyncReadHandle = {
  read(buffer: Uint8Array, options: { at: number }): number;
  close(): void;
};

type SyncReadFileHandle = {
  createSyncAccessHandle(options: {
    mode: "read-only";
  }): Promise<SyncReadHandle>;
};

export class OPFSStorage implements IKeyBufferStore, ISyncKeyBufferReader {
  private readonly syncHandles = new Map<string, SyncReadHandle>();

  constructor(
    private readonly appId: string,
    private readonly scenarioKey?: string,
    private readonly runId?: string,
  ) {}

  async save(filename: string, data: ArrayBuffer): Promise<void> {
    const dir = await this.getAppDir();
    const fileHandle = await dir.getFileHandle(filename, { create: true });
    // @ts-expect-error createSyncAccessHandle is only available in Web Workers (lib.webworker.d.ts)
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment
    const accessHandle = await fileHandle.createSyncAccessHandle();
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      accessHandle.write(data);
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      accessHandle.close();
    }
  }

  async openSyncReads(filenames: string[]): Promise<void> {
    const dir = await this.getAppDir();
    try {
      for (const filename of filenames) {
        if (this.syncHandles.has(filename)) continue;
        let fileHandle: FileSystemFileHandle;
        try {
          fileHandle = await dir.getFileHandle(filename);
        } catch (error) {
          if (error instanceof Error && error.name === "NotFoundError")
            continue;
          throw error;
        }
        const handle = await (
          fileHandle as unknown as SyncReadFileHandle
        ).createSyncAccessHandle({ mode: "read-only" });
        this.syncHandles.set(filename, handle);
      }
    } catch (error) {
      this.closeSyncReads();
      throw error;
    }
  }

  closeSyncReads(): void {
    for (const handle of this.syncHandles.values()) handle.close();
    this.syncHandles.clear();
  }

  readSliceSync(filename: string, offset: number, length: number): ArrayBuffer {
    const handle = this.syncHandleOf(filename);
    const result = new ArrayBuffer(length);
    const bytesRead = handle.read(new Uint8Array(result), { at: offset });
    return bytesRead < length ? result.slice(0, bytesRead) : result;
  }

  readBlockSeriesSync(
    filename: string,
    baseOffset: number,
    readSize: number,
    blockSize: number,
    blockCount: number,
  ): ArrayBuffer {
    const handle = this.syncHandleOf(filename);
    const result = new ArrayBuffer(readSize * blockCount);
    for (let i = 0; i < blockCount; i++) {
      handle.read(new Uint8Array(result, i * readSize, readSize), {
        at: baseOffset + i * blockSize,
      });
    }
    return result;
  }

  async readSlice(
    filename: string,
    offset: number,
    length: number,
  ): Promise<ArrayBuffer> {
    if (this.syncHandles.has(filename)) {
      return this.readSliceSync(filename, offset, length);
    }
    const dir = await this.getAppDir();
    const fileHandle = await dir.getFileHandle(filename);
    const file = await fileHandle.getFile();
    const slice = file.slice(offset, offset + length);
    return await slice.arrayBuffer();
  }

  async readBlockSeries(
    filename: string,
    baseOffset: number,
    readSize: number,
    blockSize: number,
    blockCount: number,
  ): Promise<ArrayBuffer> {
    if (blockCount === 0) return new ArrayBuffer(0);
    if (this.syncHandles.has(filename)) {
      return this.readBlockSeriesSync(
        filename,
        baseOffset,
        readSize,
        blockSize,
        blockCount,
      );
    }

    // One large contiguous read is dramatically faster than many small slices,
    // but the strided range can be huge on big networks (blockSize = the full
    // per-timestep results record). We read it in chunks of at most
    // maxBlocksPerChunk blocks so the temporary buffer stays bounded. The
    // file handle is opened once and reused across chunks.
    const MAX_BYTES_PER_CHUNK = 64 * 1024 * 1024;
    const maxBlocksPerChunk = Math.max(
      1,
      Math.floor(MAX_BYTES_PER_CHUNK / blockSize),
    );

    const dir = await this.getAppDir();
    const fileHandle = await dir.getFileHandle(filename);
    const file = await fileHandle.getFile();

    type Chunk = { firstBlock: number; blocksInChunk: number };
    const chunks: Chunk[] = [];
    for (
      let firstBlock = 0;
      firstBlock < blockCount;
      firstBlock += maxBlocksPerChunk
    ) {
      chunks.push({
        firstBlock,
        blocksInChunk: Math.min(maxBlocksPerChunk, blockCount - firstBlock),
      });
    }

    const chunkBuffers = await Promise.all(
      chunks.map(({ firstBlock, blocksInChunk }) => {
        const chunkOffset = baseOffset + firstBlock * blockSize;
        const chunkLength = (blocksInChunk - 1) * blockSize + readSize;
        return file.slice(chunkOffset, chunkOffset + chunkLength).arrayBuffer();
      }),
    );

    const result = new ArrayBuffer(readSize * blockCount);
    const dst = new Uint8Array(result);
    for (let c = 0; c < chunks.length; c++) {
      const { firstBlock, blocksInChunk } = chunks[c];
      const chunk = new Uint8Array(chunkBuffers[c]);
      for (let i = 0; i < blocksInChunk; i++) {
        const srcOffset = i * blockSize;
        const dstOffset = (firstBlock + i) * readSize;
        dst.set(chunk.subarray(srcOffset, srcOffset + readSize), dstOffset);
      }
    }

    return result;
  }

  async getFile(filename: string): Promise<File> {
    const dir = await this.getAppDir();
    const fileHandle = await dir.getFileHandle(filename);
    return fileHandle.getFile();
  }

  async getSize(filename: string): Promise<number> {
    const dir = await this.getAppDir();
    const fileHandle = await dir.getFileHandle(filename);
    const file = await fileHandle.getFile();
    return file.size;
  }

  async clear(): Promise<void> {
    await clearApp(this.appId);
  }

  // Failures propagate so the caller can tell an already-cleaned run (project
  // init, cleanupStaleOPFS, a prior dispose) apart from a delete that failed.
  async clearRun(): Promise<void> {
    if (!this.runId) return;
    const root = await getRootDir();
    const appDir = await root.getDirectoryHandle(this.appId);
    const parentDir = this.scenarioKey
      ? await appDir.getDirectoryHandle(this.scenarioKey)
      : appDir;
    await parentDir.removeEntry(this.runId, { recursive: true });
  }

  private syncHandleOf(filename: string): SyncReadHandle {
    const handle = this.syncHandles.get(filename);
    if (!handle) {
      throw new Error(`No sync read is open for "${filename}"`);
    }
    return handle;
  }

  private async getAppDir(): Promise<FileSystemDirectoryHandle> {
    const root = await getRootDir();
    const appDir = await root.getDirectoryHandle(this.appId, { create: true });
    if (!this.scenarioKey) return appDir;
    const scenarioDir = await appDir.getDirectoryHandle(this.scenarioKey, {
      create: true,
    });
    if (!this.runId) return scenarioDir;
    return await scenarioDir.getDirectoryHandle(this.runId, { create: true });
  }
}

// DOMException names thrown when OPFS is reachable (the root dir opens) but a
// specific file operation still can't complete for environmental reasons: the
// file is gone, its cached handle state was invalidated out-of-band (e.g. an
// antivirus scan or cloud-sync touching the backing file), the read failed, or
// access was blocked. These are not app bugs, so they should degrade with a
// warning rather than crash or be captured as errors.
export const opfsUnavailableErrors: string[] = [
  "NotFoundError",
  "InvalidStateError",
  "NotReadableError",
  "SecurityError",
];

export async function isOPFSAvailable(): Promise<boolean> {
  try {
    await navigator.storage.getDirectory();
    return true;
  } catch {
    return false;
  }
}

export async function getAvailableStorageBytes(): Promise<number> {
  try {
    if (!navigator.storage?.estimate) return 0;
    const { quota, usage } = await navigator.storage.estimate();
    if (quota === undefined) return 0;
    return quota - (usage ?? 0);
  } catch {
    return 0;
  }
}

export async function createTempFile(
  appId: string,
  filename: string,
): Promise<FileSystemFileHandle> {
  const tempRoot = await getTempRootDir();
  const appDir = await tempRoot.getDirectoryHandle(appId, { create: true });
  return await appDir.getFileHandle(filename, { create: true });
}

export async function cleanupStaleOPFS(
  currentAppId: string,
  isAppInUse: (appId: string) => Promise<boolean>,
): Promise<void> {
  if (!(await isOPFSAvailable())) return;
  removeLegacyHeartbeats();
  await removeUnusedAppDirs(ROOT_DIR, currentAppId, isAppInUse);
  await removeUnusedAppDirs(TEMP_ROOT_DIR, currentAppId, isAppInUse);
}

export async function listSimulationAppIds(): Promise<string[]> {
  try {
    const root = await navigator.storage.getDirectory();
    const rootDir = await root.getDirectoryHandle(ROOT_DIR);
    const appIds: string[] = [];
    for await (const [name, handle] of rootDir.entries()) {
      if (handle.kind === "directory") appIds.push(name);
    }
    return appIds;
  } catch {
    return [];
  }
}

export const measureSimulationBytes = (...path: string[]): Promise<number> =>
  measureOpfsBytes(ROOT_DIR, ...path);

export async function measureOpfsBytes(...path: string[]): Promise<number> {
  try {
    let dir = await navigator.storage.getDirectory();
    for (const name of path) dir = await dir.getDirectoryHandle(name);
    return await directoryBytes(dir);
  } catch {
    return 0;
  }
}

async function directoryBytes(dir: FileSystemDirectoryHandle): Promise<number> {
  let total = 0;
  for await (const [, handle] of dir.entries()) {
    total +=
      handle.kind === "file"
        ? (await handle.getFile()).size
        : await directoryBytes(handle);
  }
  return total;
}

async function getRootDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return await root.getDirectoryHandle(ROOT_DIR, { create: true });
}

async function getTempRootDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return await root.getDirectoryHandle(TEMP_ROOT_DIR, { create: true });
}

async function removeUnusedAppDirs(
  rootName: string,
  currentAppId: string,
  isAppInUse: (appId: string) => Promise<boolean>,
): Promise<void> {
  let rootDir: FileSystemDirectoryHandle;
  const appIds: string[] = [];
  try {
    const root = await navigator.storage.getDirectory();
    rootDir = await root.getDirectoryHandle(rootName);
    for await (const appId of rootDir.keys()) {
      if (appId !== currentAppId) appIds.push(appId);
    }
  } catch {
    return;
  }

  for (const appId of appIds) {
    try {
      if (await isAppInUse(appId)) continue;
      await rootDir.removeEntry(appId, { recursive: true });
    } catch {
      // Directory may already be gone
    }
  }
}

async function clearApp(appId: string): Promise<void> {
  try {
    const root = await getRootDir();
    await root.removeEntry(appId, { recursive: true });
  } catch {
    // Directory may not exist
  }
}

function removeLegacyHeartbeats(): void {
  if (typeof localStorage === "undefined") return;
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(LEGACY_HEARTBEAT_KEY_PREFIX)) keys.push(key);
  }
  for (const key of keys) localStorage.removeItem(key);
}
