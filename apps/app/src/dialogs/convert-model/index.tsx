import { useEffect, useRef, useState } from "react";
import { useSetAtom } from "jotai";
import type { FeatureCollection } from "geojson";
import type { ParserResult } from "@epanet-js/converters";
import type { Projection } from "@epanet-js/projections";
import {
  useConvertParsedModel,
  useParseSourceFile,
} from "src/commands/convert-model";
import { useTranslate } from "src/hooks/use-translate";
import { useUserTracking } from "src/infra/user-tracking";
import { handleError } from "src/infra/errors";
import {
  blockingIssues,
  issueCodes,
  generateGeoJsonPreview,
} from "src/lib/converters";
import { dialogAtom, type PickedConvertSource } from "src/state/dialog";
import { LoadingStep } from "./loading-step";
import { SelectNetworkStep } from "./select-network-step";
import { SelectProjectionStep } from "./select-projection-step";

type Step = "loading" | "select-network" | "project";

type ParsedModel = {
  parsed: ParserResult;
  previewGeoJson: FeatureCollection;
};

export const ConvertModelWizardDialog = ({
  picked,
  onClose,
}: {
  picked: PickedConvertSource;
  onClose: () => void;
}) => {
  const translate = useTranslate();
  const parseSourceFile = useParseSourceFile();
  const convertParsedModel = useConvertParsedModel();
  const setDialogState = useSetAtom(dialogAtom);
  const userTracking = useUserTracking();
  const { converter, vendor, file, models, source, isUnsavedCheckDone } =
    picked;
  const requiredSteps = converter.requiredPostProcessingSteps;
  const hasNetworkStep = requiredSteps.includes("select-network");
  const hasProjectionStep = requiredSteps.includes("project");
  const [step, setStep] = useState<Step>(
    hasNetworkStep ? "select-network" : "loading",
  );
  const [modelRef, setModelRef] = useState<string | null>(
    () => (models.find(({ isDefault }) => isDefault) ?? models[0])?.ref ?? null,
  );
  const [parsedModel, setParsedModel] = useState<ParsedModel | null>(null);
  const title = translate("convertModel.wizard.title", converter.name);

  const convert = (parsed: ParserResult, sourceProjection?: Projection) => {
    convertParsedModel(parsed, {
      vendor,
      file,
      source,
      sourceProjection,
      isUnsavedCheckDone,
    });
  };

  const parseModel = async () => {
    setStep("loading");
    try {
      const parsed = await parseSourceFile(
        converter,
        file,
        modelRef ?? undefined,
      );
      const blocking = blockingIssues(parsed.issues);
      if (blocking.length > 0) {
        userTracking.capture({
          name: "convertModel.failed",
          source,
          vendor,
          issues: issueCodes(blocking),
        });
        setDialogState({ type: "convertModelFailed", issues: blocking });
        return;
      }

      if (!hasProjectionStep) return convert(parsed);

      setParsedModel({
        parsed,
        previewGeoJson: generateGeoJsonPreview(parsed.network),
      });
      setStep("project");
    } catch (error) {
      handleError(error, {
        as: "Convert model failed",
        onUnexpected: "capture",
        contexts: {
          "Import file": { name: file.name, size: file.size, vendor },
        },
      });
      setDialogState({ type: "invalidFilesError" });
    }
  };

  const hasStartedParsing = useRef(false);
  useEffect(() => {
    if (hasNetworkStep || hasStartedParsing.current) return;
    hasStartedParsing.current = true;
    void parseModel();
  });

  return (
    <>
      {step === "loading" && <LoadingStep title={title} onClose={onClose} />}
      {step === "select-network" && (
        <SelectNetworkStep
          title={title}
          converterName={converter.name}
          models={models}
          modelRef={modelRef}
          isLastStep={!hasProjectionStep}
          onSelect={setModelRef}
          onNext={() => void parseModel()}
          onClose={onClose}
        />
      )}
      {step === "project" && parsedModel !== null && (
        <SelectProjectionStep
          title={title}
          filename={file.name}
          flowUnits={parsedModel.parsed.network.units.flow ?? ""}
          previewGeoJson={parsedModel.previewGeoJson}
          onBack={hasNetworkStep ? () => setStep("select-network") : undefined}
          onFinish={(sourceProjection) =>
            convert(parsedModel.parsed, sourceProjection)
          }
          onClose={onClose}
        />
      )}
    </>
  );
};
