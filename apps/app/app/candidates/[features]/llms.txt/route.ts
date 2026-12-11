import {
  docsFor,
  renderLlmsTxt,
  scriptingFeatures,
} from "@epanet-js/scripting-docs";
import { featuresInPath } from "../features-in-path";

export const dynamic = "force-static";

export const generateStaticParams = () =>
  scriptingFeatures.map((feature) => ({ features: feature }));

export function GET(
  _request: Request,
  { params }: { params: { features: string } },
) {
  return new Response(renderLlmsTxt(docsFor(featuresInPath(params.features))), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex",
    },
  });
}
