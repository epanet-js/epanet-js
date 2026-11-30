import { docsFor, type DocsCandidate } from "@epanet-js/scripting-docs";
import {
  createScriptLanguageService,
  type ScriptCompletion,
  type ScriptCompletionDetails,
  type ScriptLanguageService,
} from "./language-service";

const services = new Map<DocsCandidate | null, ScriptLanguageService>();

const getService = (candidate: DocsCandidate | null): ScriptLanguageService => {
  const existing = services.get(candidate);
  if (existing) return existing;
  const service = createScriptLanguageService(docsFor(candidate));
  services.set(candidate, service);
  return service;
};

export const workerAPI = {
  completionsAt: (
    candidate: DocsCandidate | null,
    source: string,
    position: number,
  ): ScriptCompletion[] =>
    getService(candidate).completionsAt(source, position),
  completionDetails: (
    candidate: DocsCandidate | null,
    source: string,
    position: number,
    name: string,
  ): ScriptCompletionDetails | null =>
    getService(candidate).completionDetails(source, position, name),
};

export type ScriptLanguageWorkerAPI = typeof workerAPI;
