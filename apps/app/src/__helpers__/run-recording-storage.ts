import type { InMemoryStorage } from "src/infra/storage";

export const deletedRunIds: string[] = [];
export const clearedAppIds: string[] = [];

export const runRecordingStorage = (Base: typeof InMemoryStorage) =>
  class RunRecordingStorage extends Base {
    private readonly recordedAppId: string;
    private readonly runId?: string;

    constructor(appId: string, _scenarioKey?: string, runId?: string) {
      super(appId);
      this.recordedAppId = appId;
      this.runId = runId;
    }

    clear() {
      clearedAppIds.push(this.recordedAppId);
      return Promise.resolve();
    }

    clearRun() {
      if (this.runId) deletedRunIds.push(this.runId);
      return Promise.resolve();
    }
  };
