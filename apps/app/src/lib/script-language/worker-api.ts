import { scriptingDocs } from "@epanet-js/scripting-docs";
import {
  createScriptLanguageService,
  type ScriptCompletion,
  type ScriptCompletionDetails,
  type ScriptLanguageService,
} from "./language-service";

let service: ScriptLanguageService | null = null;

const getService = (): ScriptLanguageService => {
  service ??= createScriptLanguageService(scriptingDocs);
  return service;
};

export const workerAPI = {
  completionsAt: (source: string, position: number): ScriptCompletion[] =>
    getService().completionsAt(source, position),
  completionDetails: (
    source: string,
    position: number,
    name: string,
  ): ScriptCompletionDetails | null =>
    getService().completionDetails(source, position, name),
};

export type ScriptLanguageWorkerAPI = typeof workerAPI;
