import type { Metadata } from "next";
import { docsFor, scriptingFeatures } from "@epanet-js/scripting-docs";
import { ScriptingApiPage } from "../../../scripting-api/scripting-api-page";
import { featuresInPath } from "../features-in-path";

type Params = { params: { features: string } };

export const dynamic = "force-static";

export const generateStaticParams = () =>
  scriptingFeatures.map((feature) => ({ features: feature }));

export const generateMetadata = ({ params }: Params): Metadata => {
  const features = featuresInPath(params.features);
  return {
    title:
      features.length > 0
        ? `Scripting API (${features.join(", ")} candidate) · epanet-js`
        : "Scripting API · epanet-js",
    description:
      "A release candidate of the epanet-js scripting API that includes unreleased API.",
    robots: { index: false, follow: false },
  };
};

export default function Page({ params }: Params) {
  const features = featuresInPath(params.features);
  return <ScriptingApiPage docs={docsFor(features)} features={features} />;
}
