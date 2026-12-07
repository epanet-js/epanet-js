import { docsCandidates, type DocsCandidate } from "@epanet-js/scripting-docs";
import { useEnabledFeatureFlags } from "src/hooks/use-feature-flags";
import { llmsPathOf, scriptingApiPathOf } from "src/lib/scripting-docs-links";

const CANDIDATE_FLAGS: Record<DocsCandidate, string> = {
  topology: "FLAG_SCRIPTING_TOPOLOGY",
  extremes: "FLAG_MIDDLE_STEPS",
};

export type ScriptingDocsLinks = {
  candidate: DocsCandidate | null;
  apiPath: string;
  llmsPath: string;
};

export const useScriptingDocs = (): ScriptingDocsLinks => {
  const enabledFlags = useEnabledFeatureFlags();
  const candidate =
    docsCandidates.find((candidate) =>
      enabledFlags.includes(CANDIDATE_FLAGS[candidate]),
    ) ?? null;
  return {
    candidate,
    apiPath: scriptingApiPathOf(candidate),
    llmsPath: llmsPathOf(candidate),
  };
};
