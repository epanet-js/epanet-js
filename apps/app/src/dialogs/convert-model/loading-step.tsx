import { Loading } from "src/components/elements";
import { WizardContainer } from "src/components/wizard/wizard-container";
import { WizardHeader } from "src/components/wizard/wizard-header";
import { WizardContent } from "src/components/wizard/wizard-content";

export const LoadingStep = ({
  title,
  onClose,
}: {
  title: string;
  onClose: () => void;
}) => (
  <WizardContainer>
    <WizardHeader title={title} onClose={onClose} />
    <WizardContent>
      <div className="flex-1 flex items-center justify-center">
        <Loading />
      </div>
    </WizardContent>
  </WizardContainer>
);
