import {
  candidateDocs,
  docsCandidates,
  renderLlmsTxt,
  type DocsCandidate,
} from "@epanet-js/scripting-docs";

export const dynamic = "force-static";
export const dynamicParams = false;

export const generateStaticParams = () =>
  docsCandidates.map((candidate) => ({ candidate }));

export function GET(
  _request: Request,
  { params }: { params: { candidate: DocsCandidate } },
) {
  return new Response(renderLlmsTxt(candidateDocs[params.candidate]), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex",
    },
  });
}
