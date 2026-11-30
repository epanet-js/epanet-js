import type { Metadata } from "next";
import {
  candidateDocs,
  docsCandidates,
  type DocsCandidate,
} from "@epanet-js/scripting-docs";
import { ScriptingApiPage } from "../../../scripting-api/scripting-api-page";

type Params = { params: { candidate: DocsCandidate } };

export const dynamic = "force-static";
export const dynamicParams = false;

export const generateStaticParams = () =>
  docsCandidates.map((candidate) => ({ candidate }));

export const generateMetadata = ({ params }: Params): Metadata => ({
  title: `Scripting API (${params.candidate} candidate) · epanet-js`,
  description:
    "A release candidate of the epanet-js scripting API that includes unreleased API.",
  robots: { index: false, follow: false },
});

export default function Page({ params }: Params) {
  return (
    <ScriptingApiPage
      docs={candidateDocs[params.candidate]}
      candidate={params.candidate}
    />
  );
}
