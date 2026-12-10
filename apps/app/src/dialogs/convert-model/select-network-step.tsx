import clsx from "clsx";
import type { SourceModelOption } from "@epanet-js/converters";
import { Callout } from "@epanet-js/ui-kit";
import { useTranslate } from "src/hooks/use-translate";
import { ConnectivityTraceIcon, WarningIcon } from "src/icons";
import { WizardContainer } from "src/components/wizard/wizard-container";
import { WizardHeader } from "src/components/wizard/wizard-header";
import { WizardContent } from "src/components/wizard/wizard-content";
import { WizardActions } from "src/components/wizard/wizard-actions";

export const SelectNetworkStep = ({
  title,
  converterName,
  models,
  modelRef,
  isLastStep,
  onSelect,
  onNext,
  onClose,
}: {
  title: string;
  converterName: string;
  models: SourceModelOption[];
  modelRef: string | null;
  isLastStep: boolean;
  onSelect: (modelRef: string) => void;
  onNext: () => void;
  onClose: () => void;
}) => {
  const translate = useTranslate();
  const action = {
    onClick: onNext,
    disabled: modelRef === null,
  };

  return (
    <WizardContainer
      footer={
        <WizardActions
          {...(isLastStep ? { finishAction: action } : { nextAction: action })}
        />
      }
    >
      <WizardHeader title={title} onClose={onClose} />
      <WizardContent>
        <div className="flex flex-col grow min-h-0 pb-4">
          <h3
            id="convert-network-heading"
            className="font-semibold text-default"
          >
            {translate("convertModel.wizard.selectNetworkTitle")}
          </h3>
          <p className="mt-1 text-size-base text-subtle">
            {translate(
              "convertModel.wizard.selectNetworkDetail",
              converterName,
            )}
          </p>
          {models.length === 0 ? (
            <div className="mt-3">
              <Callout variant="warning" Icon={WarningIcon}>
                {translate("convertModel.wizard.noNetworks")}
              </Callout>
            </div>
          ) : (
            <ul
              role="radiogroup"
              aria-labelledby="convert-network-heading"
              className="mt-3 p-2 min-h-0 overflow-y-auto scroll-shadows border rounded-base flex flex-col gap-1"
            >
              {models.map((model) => {
                const isSelected = model.ref === modelRef;
                return (
                  <li key={model.ref}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => onSelect(model.ref)}
                      className={clsx(
                        "w-full min-h-8 px-2 py-1.5 flex items-center gap-2 rounded-base text-left text-size-base",
                        isSelected
                          ? "bg-accent-tint font-semibold"
                          : "hover:bg-base-hover",
                      )}
                    >
                      <ConnectivityTraceIcon className="shrink-0" />
                      <span className="flex-1 min-w-0 truncate text-default">
                        {model.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </WizardContent>
    </WizardContainer>
  );
};
