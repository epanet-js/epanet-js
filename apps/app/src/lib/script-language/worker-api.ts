import {
  docsFor,
  type ScriptingDocs,
  type ScriptingFeature,
} from "@epanet-js/scripting-docs";
import {
  createScriptLanguageService,
  type ScriptCompletion,
  type ScriptCompletionDetails,
  type ScriptLanguageService,
} from "./language-service";

const services = new Map<ScriptingDocs, ScriptLanguageService>();

const getService = (
  features: readonly ScriptingFeature[],
): ScriptLanguageService => {
  const docs = docsFor(features);
  const existing = services.get(docs);
  if (existing) return existing;
  const service = createScriptLanguageService(docs);
  services.set(docs, service);
  return service;
};

export const workerAPI = {
  completionsAt: (
    features: ScriptingFeature[],
    source: string,
    position: number,
  ): ScriptCompletion[] => getService(features).completionsAt(source, position),
  completionDetails: (
    features: ScriptingFeature[],
    source: string,
    position: number,
    name: string,
  ): ScriptCompletionDetails | null =>
    getService(features).completionDetails(source, position, name),
};

export type ScriptLanguageWorkerAPI = typeof workerAPI;
