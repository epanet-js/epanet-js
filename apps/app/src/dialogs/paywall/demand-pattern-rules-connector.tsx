import { FeaturePaywall, type FeaturePaywallConfig } from "./feature-paywall";

export const DemandPatternRulesPaywallConnector = ({
  onClose,
}: {
  onClose: () => void;
}) => {
  const config: FeaturePaywallConfig = {
    feature: "demandPatternRules",
    imageSrc: "/images/demand-pattern-rules-paywall.webp",
    titleKey: "demandAdjustments.paywall.title",
    descriptionKeys: [
      "demandAdjustments.paywall.description1",
      "demandAdjustments.paywall.description2",
    ],
    actionDescriptionKeys: {
      trial: "demandAdjustments.paywall.trial",
      plans: "demandAdjustments.paywall.plans",
    },
    onTrialActivated: () => onClose(),
  };

  return <FeaturePaywall config={config} onClose={onClose} />;
};
