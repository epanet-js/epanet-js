import {
  docsCandidates,
  docsFor,
  isDocsCandidate,
  renderLlmsTxt,
} from "@epanet-js/scripting-docs";

export const dynamic = "force-static";

export const generateStaticParams = () =>
  docsCandidates.map((candidate) => ({ candidate }));

export function GET(
  _request: Request,
  { params }: { params: { candidate: string } },
) {
  const candidate = isDocsCandidate(params.candidate) ? params.candidate : null;
  return new Response(renderLlmsTxt(docsFor(candidate)), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex",
    },
  });
}
