/* eslint-disable @typescript-eslint/no-unsafe-call */
import {
  OPFSStorage,
  cleanupStaleOPFS,
  createTempFile,
  getAvailableStorageBytes,
  isOPFSAvailable,
  listSimulationAppIds,
  measureSimulationBytes,
} from "./opfs-storage";

describe("OPFSStorage", () => {
  let mockAppDir: {
    getFileHandle: ReturnType<typeof vi.fn>;
    getDirectoryHandle: ReturnType<typeof vi.fn>;
    removeEntry: ReturnType<typeof vi.fn>;
  };
  let mockSimulationDir: {
    getDirectoryHandle: ReturnType<typeof vi.fn>;
    removeEntry: ReturnType<typeof vi.fn>;
    keys: ReturnType<typeof vi.fn>;
  };
  let mockTempDir: {
    getDirectoryHandle: ReturnType<typeof vi.fn>;
    keys: ReturnType<typeof vi.fn>;
    removeEntry: ReturnType<typeof vi.fn>;
  };
  let mockRootDir: {
    getDirectoryHandle: ReturnType<typeof vi.fn>;
  };

  // Mock localStorage
  let mockLocalStorageData: Map<string, string>;
  let mockLocalStorage: {
    getItem: ReturnType<typeof vi.fn>;
    setItem: ReturnType<typeof vi.fn>;
    removeItem: ReturnType<typeof vi.fn>;
    key: ReturnType<typeof vi.fn>;
    length: number;
  };

  beforeEach(() => {
    mockLocalStorageData = new Map();

    mockLocalStorage = {
      getItem: vi.fn((key: string) => mockLocalStorageData.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => {
        mockLocalStorageData.set(key, value);
      }),
      removeItem: vi.fn((key: string) => {
        mockLocalStorageData.delete(key);
      }),
      key: vi.fn((index: number) => {
        const keys = Array.from(mockLocalStorageData.keys());
        return keys[index] ?? null;
      }),
      get length() {
        return mockLocalStorageData.size;
      },
    };

    vi.stubGlobal("localStorage", mockLocalStorage);

    mockAppDir = {
      getFileHandle: vi.fn(),
      getDirectoryHandle: vi.fn(),
      removeEntry: vi.fn(),
    };
    mockSimulationDir = {
      getDirectoryHandle: vi.fn().mockResolvedValue(mockAppDir),
      removeEntry: vi.fn().mockResolvedValue(undefined),
      keys: vi.fn(() => toAsyncIterator([])),
    };
    mockTempDir = {
      getDirectoryHandle: vi.fn(),
      keys: vi.fn(() => toAsyncIterator([])),
      removeEntry: vi.fn().mockResolvedValue(undefined),
    };
    mockRootDir = {
      getDirectoryHandle: vi.fn((name: string) =>
        Promise.resolve(
          name === "epanet-temp" ? mockTempDir : mockSimulationDir,
        ),
      ),
    };

    vi.stubGlobal("navigator", {
      storage: {
        getDirectory: vi.fn().mockResolvedValue(mockRootDir),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function* toAsyncIterator(items: string[]) {
    for (const item of items) yield await Promise.resolve(item);
  }

  const createMockSyncAccessHandle = () => ({
    write: vi.fn(),
    close: vi.fn(),
  });

  const createMockFileHandle = (
    data: ArrayBuffer,
    syncAccessHandle = createMockSyncAccessHandle(),
  ) => ({
    getFile: vi.fn().mockResolvedValue({
      size: data.byteLength,
      slice: vi.fn((start: number, end: number) => ({
        arrayBuffer: vi.fn().mockResolvedValue(data.slice(start, end)),
      })),
    }),
    createSyncAccessHandle: vi.fn().mockResolvedValue(syncAccessHandle),
  });

  describe("save", () => {
    it("creates file and writes data", async () => {
      const mockAccessHandle = createMockSyncAccessHandle();
      mockAppDir.getFileHandle.mockResolvedValue(
        createMockFileHandle(new ArrayBuffer(0), mockAccessHandle),
      );

      const storage = new OPFSStorage("test-app-id");
      const data = new Uint8Array([1, 2, 3]).buffer;
      await storage.save("results.out", data);

      expect(mockAppDir.getFileHandle).toHaveBeenCalledWith("results.out", {
        create: true,
      });
      expect(mockAccessHandle.write).toHaveBeenCalledWith(data);
      expect(mockAccessHandle.close).toHaveBeenCalled();
    });

    it("releases the file when the write fails", async () => {
      const accessHandle = {
        write: vi.fn(() => {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }),
        close: vi.fn(),
      };
      mockAppDir.getFileHandle.mockResolvedValue(
        createMockFileHandle(new ArrayBuffer(0), accessHandle),
      );

      const storage = new OPFSStorage("test-app-id");
      await expect(
        storage.save("results.out", new Uint8Array([1]).buffer),
      ).rejects.toThrow("Quota exceeded");

      expect(accessHandle.close).toHaveBeenCalled();
    });
  });

  describe("readSlice", () => {
    it("reads slice of file", async () => {
      const fileData = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
      mockAppDir.getFileHandle.mockResolvedValue(
        createMockFileHandle(fileData),
      );

      const storage = new OPFSStorage("test-app-id");
      const result = await storage.readSlice("results.out", 2, 3);

      expect(new Uint8Array(result)).toEqual(new Uint8Array([3, 4, 5]));
    });

    it("throws when file does not exist", async () => {
      mockAppDir.getFileHandle.mockRejectedValue(new Error("File not found"));

      const storage = new OPFSStorage("test-app-id");

      await expect(storage.readSlice("non-existent", 0, 10)).rejects.toThrow(
        "File not found",
      );
    });
  });

  describe("sync reads", () => {
    const createMockReadHandle = (data: ArrayBuffer) => ({
      read: vi.fn((buffer: Uint8Array, { at }: { at: number }) => {
        const bytes = new Uint8Array(data).subarray(at, at + buffer.length);
        buffer.set(bytes);
        return bytes.length;
      }),
      close: vi.fn(),
    });

    it("reads slices and block series through the sync handle while open", async () => {
      const fileData = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]).buffer;
      const readHandle = createMockReadHandle(fileData);
      const fileHandle = createMockFileHandle(fileData);
      fileHandle.createSyncAccessHandle.mockResolvedValue(readHandle);
      mockAppDir.getFileHandle.mockResolvedValue(fileHandle);

      const storage = new OPFSStorage("test-app-id");
      await storage.openSyncReads(["results.out"]);

      expect(fileHandle.createSyncAccessHandle).toHaveBeenCalledWith({
        mode: "read-only",
      });
      expect(
        new Uint8Array(storage.readSliceSync("results.out", 2, 3)),
      ).toEqual(new Uint8Array([3, 4, 5]));
      expect(
        new Uint8Array(
          await storage.readBlockSeries("results.out", 1, 2, 3, 3),
        ),
      ).toEqual(new Uint8Array([2, 3, 5, 6, 8, 9]));
      expect(fileHandle.getFile).not.toHaveBeenCalled();
    });

    it("returns only the bytes that exist past the end of the file", async () => {
      const fileData = new Uint8Array([1, 2, 3]).buffer;
      const fileHandle = createMockFileHandle(fileData);
      fileHandle.createSyncAccessHandle.mockResolvedValue(
        createMockReadHandle(fileData),
      );
      mockAppDir.getFileHandle.mockResolvedValue(fileHandle);

      const storage = new OPFSStorage("test-app-id");
      await storage.openSyncReads(["results.out"]);

      expect(
        new Uint8Array(storage.readSliceSync("results.out", 1, 10)),
      ).toEqual(new Uint8Array([2, 3]));
    });

    it("skips files that do not exist and reads them asynchronously", async () => {
      const notFound = Object.assign(new Error("missing"), {
        name: "NotFoundError",
      });
      mockAppDir.getFileHandle.mockRejectedValueOnce(notFound);

      const storage = new OPFSStorage("test-app-id");
      await storage.openSyncReads(["tank-volumes.bin"]);

      expect(() => storage.readSliceSync("tank-volumes.bin", 0, 1)).toThrow(
        'No sync read is open for "tank-volumes.bin"',
      );
    });

    it("closes the handles and falls back to async reads", async () => {
      const fileData = new Uint8Array([1, 2, 3, 4]).buffer;
      const readHandle = createMockReadHandle(fileData);
      const fileHandle = createMockFileHandle(fileData);
      fileHandle.createSyncAccessHandle.mockResolvedValue(readHandle);
      mockAppDir.getFileHandle.mockResolvedValue(fileHandle);

      const storage = new OPFSStorage("test-app-id");
      await storage.openSyncReads(["results.out"]);
      storage.closeSyncReads();

      expect(readHandle.close).toHaveBeenCalled();
      expect(
        new Uint8Array(await storage.readSlice("results.out", 1, 2)),
      ).toEqual(new Uint8Array([2, 3]));
      expect(readHandle.read).not.toHaveBeenCalled();
    });

    it("closes the handles it opened when one fails to open", async () => {
      const fileData = new Uint8Array([1]).buffer;
      const readHandle = createMockReadHandle(fileData);
      const opened = createMockFileHandle(fileData);
      opened.createSyncAccessHandle.mockResolvedValue(readHandle);
      const locked = createMockFileHandle(fileData);
      locked.createSyncAccessHandle.mockRejectedValue(
        Object.assign(new Error("locked"), {
          name: "NoModificationAllowedError",
        }),
      );
      mockAppDir.getFileHandle
        .mockResolvedValueOnce(opened)
        .mockResolvedValueOnce(locked);

      const storage = new OPFSStorage("test-app-id");

      await expect(
        storage.openSyncReads(["results.out", "pump-status.bin"]),
      ).rejects.toThrow("locked");
      expect(readHandle.close).toHaveBeenCalled();
    });
  });

  describe("clear", () => {
    it("removes app directory recursively", async () => {
      mockSimulationDir.removeEntry.mockResolvedValue(undefined);

      const storage = new OPFSStorage("test-app-id");
      await storage.clear();

      expect(mockSimulationDir.removeEntry).toHaveBeenCalledWith(
        "test-app-id",
        { recursive: true },
      );
    });

    it("does not throw when directory does not exist", async () => {
      mockSimulationDir.removeEntry.mockRejectedValue(new Error("Not found"));

      const storage = new OPFSStorage("test-app-id");
      await expect(storage.clear()).resolves.not.toThrow();
    });
  });

  describe("clearRun", () => {
    it("removes only the run directory from the scenario dir", async () => {
      const mockScenarioDir = {
        getDirectoryHandle: vi.fn(),
        removeEntry: vi.fn().mockResolvedValue(undefined),
      };
      mockAppDir.getDirectoryHandle = vi
        .fn()
        .mockResolvedValue(mockScenarioDir);

      const storage = new OPFSStorage("test-app-id", "scenario-1", "run-abc");
      await storage.clearRun();

      expect(mockSimulationDir.getDirectoryHandle).toHaveBeenCalledWith(
        "test-app-id",
      );
      expect(mockAppDir.getDirectoryHandle).toHaveBeenCalledWith("scenario-1");
      expect(mockScenarioDir.removeEntry).toHaveBeenCalledWith("run-abc", {
        recursive: true,
      });
    });

    it("removes run directory from app dir when no scenarioKey", async () => {
      mockAppDir.removeEntry = vi.fn().mockResolvedValue(undefined);

      const storage = new OPFSStorage("test-app-id", undefined, "run-abc");
      await storage.clearRun();

      expect(mockAppDir.removeEntry).toHaveBeenCalledWith("run-abc", {
        recursive: true,
      });
    });

    it("propagates failures so the caller can classify them", async () => {
      const mockScenarioDir = {
        getDirectoryHandle: vi.fn(),
        removeEntry: vi.fn().mockRejectedValue(new Error("removeEntry failed")),
      };
      mockAppDir.getDirectoryHandle = vi
        .fn()
        .mockResolvedValue(mockScenarioDir);

      const storage = new OPFSStorage("test-app-id", "scenario-1", "run-abc");
      await expect(storage.clearRun()).rejects.toThrow("removeEntry failed");
    });

    it("is a no-op when no runId is set", async () => {
      const storage = new OPFSStorage("test-app-id", "scenario-1");
      await storage.clearRun();

      expect(mockSimulationDir.getDirectoryHandle).not.toHaveBeenCalled();
    });
  });

  describe("createTempFile", () => {
    it("creates the file inside the app's temp directory", async () => {
      const mockFileHandle = createMockFileHandle(new ArrayBuffer(0));
      const mockTempAppDir = {
        getFileHandle: vi.fn().mockResolvedValue(mockFileHandle),
      };
      mockTempDir.getDirectoryHandle.mockResolvedValue(mockTempAppDir);

      const handle = await createTempFile("test-app-id", "export.zip");

      expect(mockRootDir.getDirectoryHandle).toHaveBeenCalledWith(
        "epanet-temp",
        { create: true },
      );
      expect(mockTempDir.getDirectoryHandle).toHaveBeenCalledWith(
        "test-app-id",
        { create: true },
      );
      expect(mockTempAppDir.getFileHandle).toHaveBeenCalledWith("export.zip", {
        create: true,
      });
      expect(handle).toBe(mockFileHandle);
    });

    it("does not touch the simulation directory", async () => {
      mockTempDir.getDirectoryHandle.mockResolvedValue({
        getFileHandle: vi.fn().mockResolvedValue({}),
      });

      await createTempFile("test-app-id", "export.zip");

      expect(mockRootDir.getDirectoryHandle).not.toHaveBeenCalledWith(
        "epanet-simulation",
        expect.anything(),
      );
    });
  });

  describe("cleanupStaleOPFS", () => {
    const inUse =
      (...liveAppIds: string[]) =>
      (appId: string) =>
        Promise.resolve(liveAppIds.includes(appId));

    it("removes simulation directories of apps no longer in use", async () => {
      mockSimulationDir.keys.mockReturnValue(
        toAsyncIterator(["current-app", "closed-app", "open-app"]),
      );

      await cleanupStaleOPFS("current-app", inUse("open-app"));

      expect(mockSimulationDir.removeEntry).toHaveBeenCalledTimes(1);
      expect(mockSimulationDir.removeEntry).toHaveBeenCalledWith("closed-app", {
        recursive: true,
      });
    });

    it("removes temp directories of apps no longer in use", async () => {
      mockTempDir.keys.mockReturnValue(
        toAsyncIterator(["current-app", "closed-app", "open-app"]),
      );

      await cleanupStaleOPFS("current-app", inUse("open-app"));

      expect(mockTempDir.removeEntry).toHaveBeenCalledTimes(1);
      expect(mockTempDir.removeEntry).toHaveBeenCalledWith("closed-app", {
        recursive: true,
      });
    });

    it("does not throw when the directories do not exist", async () => {
      mockRootDir.getDirectoryHandle.mockRejectedValue(
        new Error("NotFoundError"),
      );

      await expect(
        cleanupStaleOPFS("current-app", inUse()),
      ).resolves.not.toThrow();
    });

    it("gives up quietly when the folders cannot be listed", async () => {
      mockSimulationDir.keys.mockImplementation(async function* () {
        yield await Promise.reject(
          new DOMException("Handle invalidated", "InvalidStateError"),
        );
      });

      await expect(
        cleanupStaleOPFS("current-app", inUse()),
      ).resolves.not.toThrow();
    });

    it("keeps cleaning when one removal fails", async () => {
      mockTempDir.keys.mockReturnValue(
        toAsyncIterator(["failing-app", "other-app"]),
      );
      mockTempDir.removeEntry
        .mockRejectedValueOnce(new Error("NotFoundError"))
        .mockResolvedValueOnce(undefined);

      await cleanupStaleOPFS("current-app", inUse());

      expect(mockTempDir.removeEntry).toHaveBeenCalledWith("other-app", {
        recursive: true,
      });
    });

    it("removes the last-access keys left by earlier versions", async () => {
      mockLocalStorageData.set("last-simulation-access:old-app", "{}");
      mockLocalStorageData.set("last-simulation-access:other-app", "{}");
      mockLocalStorageData.set("unrelated-key", "kept");

      await cleanupStaleOPFS("current-app", inUse());

      expect(Array.from(mockLocalStorageData.keys())).toEqual([
        "unrelated-key",
      ]);
    });
  });
});

describe("simulation folder inspection", () => {
  type Entry = [string, { kind: "file" | "directory" }];
  const aFile = (size: number) => ({
    kind: "file" as const,
    getFile: () => Promise.resolve({ size }),
  });
  const aDir = (entries: Record<string, unknown>) => ({
    kind: "directory" as const,
    getDirectoryHandle: (name: string) =>
      name in entries
        ? Promise.resolve(entries[name])
        : Promise.reject(new DOMException("missing", "NotFoundError")),
    entries: async function* () {
      for (const entry of Object.entries(entries)) {
        yield await Promise.resolve(entry as Entry);
      }
    },
  });

  const stubSimulationRoot = (simulationRoot: unknown) => {
    vi.stubGlobal("navigator", {
      storage: {
        getDirectory: () =>
          Promise.resolve(aDir({ "epanet-simulation": simulationRoot })),
      },
    });
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("adds up the sizes of every file under a folder", async () => {
    stubSimulationRoot(
      aDir({
        "tab-a": aDir({
          main: aDir({ "run-1": aDir({ "results.out": aFile(100) }) }),
          "scenario-1": aDir({
            "run-2": aDir({
              "results.out": aFile(40),
              "node_stats.bin": aFile(2),
            }),
          }),
        }),
      }),
    );

    expect(await measureSimulationBytes("tab-a")).toEqual(142);
    expect(
      await measureSimulationBytes("tab-a", "scenario-1", "run-2"),
    ).toEqual(42);
  });

  it("measures a missing folder as empty", async () => {
    stubSimulationRoot(aDir({}));

    expect(await measureSimulationBytes("tab-a", "main", "run-1")).toEqual(0);
  });

  it("lists the folders of every tab", async () => {
    stubSimulationRoot(
      aDir({ "tab-a": aDir({}), "tab-b": aDir({}), "stray.bin": aFile(1) }),
    );

    expect(await listSimulationAppIds()).toEqual(["tab-a", "tab-b"]);
  });
});

describe("isOPFSAvailable", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubGetDirectory = (getDirectory: unknown) => {
    vi.stubGlobal("navigator", { storage: { getDirectory } });
  };

  it("is available when the root dir opens", async () => {
    stubGetDirectory(vi.fn().mockResolvedValue({}));

    expect(await isOPFSAvailable()).toBe(true);
  });

  it("is unavailable when the root dir cannot be opened", async () => {
    stubGetDirectory(vi.fn().mockRejectedValue(new Error("nope")));

    expect(await isOPFSAvailable()).toBe(false);
  });

  it("is available without writable file streams", async () => {
    stubGetDirectory(vi.fn().mockResolvedValue({}));
    vi.stubGlobal("FileSystemFileHandle", class FileSystemFileHandle {});

    expect(await isOPFSAvailable()).toBe(true);
  });
});

describe("getAvailableStorageBytes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubEstimate = (estimate: unknown) => {
    vi.stubGlobal("navigator", { storage: { estimate } });
  };

  it("returns quota minus usage", async () => {
    stubEstimate(vi.fn().mockResolvedValue({ quota: 1000, usage: 200 }));

    expect(await getAvailableStorageBytes()).toBe(800);
  });

  it("treats missing usage as zero", async () => {
    stubEstimate(vi.fn().mockResolvedValue({ quota: 1000 }));

    expect(await getAvailableStorageBytes()).toBe(1000);
  });

  it("returns zero when the quota is undefined", async () => {
    stubEstimate(vi.fn().mockResolvedValue({ usage: 200 }));

    expect(await getAvailableStorageBytes()).toEqual(0);
  });

  it("returns zero when estimate is unavailable", async () => {
    stubEstimate(undefined);

    expect(await getAvailableStorageBytes()).toEqual(0);
  });

  it("returns zero when estimate throws", async () => {
    stubEstimate(vi.fn().mockRejectedValue(new Error("nope")));

    expect(await getAvailableStorageBytes()).toEqual(0);
  });
});
