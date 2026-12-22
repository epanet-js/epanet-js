import type { InMemoryStorage } from "src/infra/storage";

export const deletedRunIds: string[] = [];

export const runRecordingStorage = (Base: typeof InMemoryStorage) =>
  class RunRecordingStorage extends Base {
    private readonly runId?: string;

    constructor(appId: string, _scenarioKey?: string, runId?: string) {
      super(appId);
      this.runId = runId;
    }

    clearRun() {
      if (this.runId) deletedRunIds.push(this.runId);
      return Promise.resolve();
    }
  };
