import type { Metadata } from "next";
import {
  docsCandidates,
  docsFor,
  isDocsCandidate,
  type DocsCandidate,
} from "@epanet-js/scripting-docs";
import { ScriptingApiPage } from "../../../scripting-api/scripting-api-page";

type Params = { params: { candidate: string } };

const deployedCandidateOf = (candidate: string): DocsCandidate | null =>
  isDocsCandidate(candidate) ? candidate : null;

export const dynamic = "force-static";

export const generateStaticParams = () =>
  docsCandidates.map((candidate) => ({ candidate }));

export const generateMetadata = ({ params }: Params): Metadata => {
  const candidate = deployedCandidateOf(params.candidate);
  return {
    title: candidate
      ? `Scripting API (${candidate} candidate) · epanet-js`
      : "Scripting API · epanet-js",
    description:
      "A release candidate of the epanet-js scripting API that includes unreleased API.",
    robots: { index: false, follow: false },
  };
};

export default function Page({ params }: Params) {
  const candidate = deployedCandidateOf(params.candidate);
  return <ScriptingApiPage docs={docsFor(candidate)} candidate={candidate} />;
}
