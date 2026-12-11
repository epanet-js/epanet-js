export const docsCandidates = ["parameters"] as const;

export type DocsCandidate = (typeof docsCandidates)[number];

export const isDocsCandidate = (value: unknown): value is DocsCandidate =>
  docsCandidates.includes(value as DocsCandidate);
