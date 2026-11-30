import type { DocsCandidate } from "@epanet-js/scripting-docs";

export const scriptingApiPathOf = (candidate: DocsCandidate | null): string =>
  candidate ? `/candidates/${candidate}/scripting-api` : "/scripting-api";

export const llmsPathOf = (candidate: DocsCandidate | null): string =>
  candidate ? `/candidates/${candidate}/llms.txt` : "/llms.txt";
