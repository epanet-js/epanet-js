import type { FeatureCollection } from "geojson";
import type { Projection } from "@epanet-js/projections";
import { useTranslate } from "src/hooks/use-translate";
import { WizardContainer } from "src/components/wizard/wizard-container";
import { WizardHeader } from "src/components/wizard/wizard-header";
import { WizardContent } from "src/components/wizard/wizard-content";
import { WizardActions } from "src/components/wizard/wizard-actions";
import { ProjectionPicker } from "src/dialogs/network-projection";

export const SelectProjectionStep = ({
  title,
  filename,
  flowUnits,
  previewGeoJson,
  onBack,
  onFinish,
  onClose,
}: {
  title: string;
  filename: string;
  flowUnits: string;
  previewGeoJson: FeatureCollection;
  onBack?: () => void;
  onFinish: (sourceProjection: Projection) => void;
  onClose: () => void;
}) => {
  const translate = useTranslate();

  return (
    <ProjectionPicker
      source="import"
      previewGeoJson={previewGeoJson}
      filename={filename}
      flowUnits={flowUnits}
      onImportWithProjection={onFinish}
    >
      {({ body, canApply, apply, skip }) => (
        <WizardContainer
          footer={
            <WizardActions
              backAction={onBack && { onClick: onBack }}
              finishAction={{ onClick: canApply ? apply : skip }}
            />
          }
        >
          <WizardHeader title={title} onClose={onClose} />
          <WizardContent>
            <div className="flex flex-col grow min-h-0 pb-4">
              <h3 className="mb-3 font-semibold text-default">
                {translate("convertModel.wizard.selectProjectionTitle")}
              </h3>
              {body}
            </div>
          </WizardContent>
        </WizardContainer>
      )}
    </ProjectionPicker>
  );
};
