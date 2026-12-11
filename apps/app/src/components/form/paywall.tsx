import { useCallback } from "react";
import { useSetAtom } from "jotai";
import { Tooltip } from "@epanet-js/ui-kit";
import { type PaywallFeature, type UpgradeOrigin } from "src/state/dialog";
import { usePaywall, useStartUpgrade } from "src/hooks/use-paywall";
import { useTranslate } from "src/hooks/use-translate";
import {
  useUserTracking,
  type PaywallLockSource,
} from "src/infra/user-tracking";
import { PaywallLockIcon, RefreshIcon } from "src/icons";
import { Button } from "src/components/elements";
import { useAuth } from "src/hooks/use-auth";
import {
  trialAfterSignInAtom,
  useActivateTrial,
  useIsTrialEmailRefused,
} from "src/hooks/use-activate-trial";
import { isTrialAvailable } from "@epanet-js/account-plans";
import { SignInButton } from "src/components/auth/sign-in-button";
import { buildAfterSignupUrl } from "src/hooks/use-early-access";

export const useFeatureLock = (
  feature: PaywallFeature | undefined,
  source?: PaywallLockSource,
) => {
  const paywallDialog = usePaywall(feature);
  const startUpgrade = useStartUpgrade();
  const userTracking = useUserTracking();
  const openPaywall = useCallback(() => {
    if (!paywallDialog || !feature) return;
    userTracking.capture({ name: "paywallLock.clicked", feature, source });
    startUpgrade(feature);
  }, [paywallDialog, startUpgrade, userTracking, feature, source]);
  return { isLocked: paywallDialog !== null, openPaywall };
};

export const PaywallLockButton = ({
  feature,
  label,
}: {
  feature: PaywallFeature;
  label: string;
}) => {
  const translate = useTranslate();
  const { openPaywall } = useFeatureLock(feature);
  const tooltip = translate("paywall.tooltip");

  return (
    <Tooltip content={tooltip} side="top">
      <button
        type="button"
        aria-label={`${tooltip}: ${label}`}
        onClick={openPaywall}
        className="shrink-0 w-7 h-7 flex items-center justify-center rounded-base text-subtle hover:text-default hover:bg-base-hover"
      >
        <PaywallLockIcon />
      </button>
    </Tooltip>
  );
};

// Purely visual dim that fades blocked content into the panel background. The
// gradient reaches the opaque background early (well before the bottom) so only
// the first rows stay legible and the rest fade out aggressively.
const FadeGradient = () => (
  <div
    aria-hidden
    className="absolute inset-0 pointer-events-none bg-linear-to-b from-transparent via-popover via-65% to-popover"
  />
);

export const PaywallFade = ({
  feature,
  className,
  children,
}: {
  feature: PaywallFeature;
  className?: string;
  children: React.ReactNode;
}) => {
  const { openPaywall } = useFeatureLock(feature);

  return (
    <div
      className={`relative ${className ?? ""}`}
      onClickCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openPaywall();
      }}
    >
      {children}
      <FadeGradient />
    </div>
  );
};

export const PaywallOverlay = ({
  feature,
  ariaLabel,
  children,
}: {
  feature: PaywallFeature;
  ariaLabel: string;
  children: React.ReactNode;
}) => {
  const translate = useTranslate();
  const { openPaywall } = useFeatureLock(feature);

  return (
    <div className="relative">
      <div className="pointer-events-none select-none">{children}</div>
      <button
        type="button"
        aria-label={`${translate("paywall.tooltip")}: ${ariaLabel}`}
        onClick={openPaywall}
        className="absolute inset-0 w-full h-full cursor-pointer bg-transparent"
      />
    </div>
  );
};

export const UpgradeCard = ({
  title,
  description,
  className,
  children,
}: {
  title: string;
  description: string;
  className?: string;
  children: React.ReactNode;
}) => (
  <div
    className={`rounded-base border border-purple-200 bg-base p-4 shadow-md dark:border-purple-900 ${className ?? ""}`}
  >
    <h3 className="font-bold text-size-base">{title}</h3>
    <p className="mt-1 mb-3 text-subtle text-size-base">{description}</p>
    {children}
  </div>
);

export const PaywallUpgradeButton = ({
  feature,
  source,
  size,
  className,
}: {
  feature: PaywallFeature;
  source: UpgradeOrigin;
  size?: "sm";
  className?: string;
}) => {
  const translate = useTranslate();
  const { openPaywall } = useFeatureLock(feature);
  const { user, isSignedIn } = useAuth();
  const userTracking = useUserTracking();
  const isTrialEmailRefused = useIsTrialEmailRefused();
  const { activateTrial, isLoading } = useActivateTrial();
  const setTrialAfterSignIn = useSetAtom(trialAfterSignInAtom);
  const canStartTrial = isTrialAvailable(user) && !isTrialEmailRefused;

  const captureStart = () =>
    userTracking.capture({ name: "trial.clickedStart", source, feature });

  const startTrial = async () => {
    captureStart();
    await activateTrial();
  };

  const signInToStartTrial = () => {
    captureStart();
    setTrialAfterSignIn(true);
  };

  if (!canStartTrial)
    return (
      <Button
        variant="primary"
        size={size}
        className={className}
        onClick={openPaywall}
      >
        {translate("upgrade")}
      </Button>
    );

  if (isSignedIn)
    return (
      <Button
        variant="primary"
        size={size}
        className={`relative ${className ?? ""}`}
        onClick={() => void startTrial()}
        disabled={isLoading}
      >
        <span className={isLoading ? "invisible" : undefined}>
          {translate("trial.startFree")}
        </span>
        {isLoading && <RefreshIcon className="animate-spin absolute" />}
      </Button>
    );

  return (
    <SignInButton
      forceRedirectUrl={buildAfterSignupUrl("activatingTrial")}
      signUpForceRedirectUrl={buildAfterSignupUrl("activatingTrial")}
    >
      <Button
        variant="primary"
        size={size}
        className={className}
        onClick={signInToStartTrial}
      >
        {translate("trial.startFree")}
      </Button>
    </SignInButton>
  );
};

// Bordered CTA card explaining a paid feature, with an Upgrade button that opens
// the paywall. Useful for list-shaped paywalls where a per-field lock icon
// wouldn't convey that the whole list is gated.
export const PaywallUpgradeBox = ({
  feature,
  title,
  description,
}: {
  feature: PaywallFeature;
  title: string;
  description: string;
}) => (
  <UpgradeCard title={title} description={description} className="mx-3 mb-3">
    <PaywallUpgradeButton feature={feature} source="panel" />
  </UpgradeCard>
);
