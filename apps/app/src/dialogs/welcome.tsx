import clsx from "clsx";
import { useCallback, useRef, useState } from "react";
import { Callout, Selector } from "@epanet-js/ui-kit";
import { headlossFormulasFullNames } from "@epanet-js/hydraulic-model";
import { languageConfig } from "@epanet-js/i18n/locale";
import { useUnsavedChangesCheck } from "src/commands/check-unsaved-changes";
import { useOpenModelBuilder } from "src/commands/open-model-builder";
import { useOpenProject } from "src/commands/open-project";
import { useOpenRecentFile } from "src/commands/open-recent-file";
import { useOpenDemoNetwork } from "src/commands/open-demo-network";
import { useAuth } from "src/hooks/use-auth";
import { SignInButton } from "src/components/auth/sign-in-button";
import { ModelBuilderFrame } from "src/views/model-builder-iframe";
import type { ModelBuildStart } from "src/state/content-view";
import { useIsDrawingAvailable } from "src/hooks/use-is-drawing-available";
import { useIsModelBuilderAvailable } from "src/hooks/use-is-model-builder-available";
import { LocaleProvider, useLocale } from "src/hooks/use-locale";
import { useRecentFiles } from "src/hooks/use-recent-files";
import { useTranslate } from "src/hooks/use-translate";
import { useUserTracking } from "src/infra/user-tracking";
import {
  helpCenterUrl,
  landingPageUrl,
  privacyPolicyUrl,
  quickStartTutorialUrl,
  termsAndConditionsUrl,
} from "src/global-config";
import { DRUMCHAPEL, WATERDOWN } from "src/demo/demo-networks";
import {
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  ConvertModelIcon,
  FileIcon,
  FileSpreadsheetIcon,
  FolderOpenIcon,
  GlobeIcon,
  HelpIcon,
  InfoIcon,
  LanguagesIcon,
  RecentProjectsIcon,
  WarningIcon,
} from "src/icons";
import { LanguageSelector } from "src/components/language-selector";
import optimaticsLogoUrl from "src/assets/images/logos/optimatics-logo-black.webp";
import affinityWaterLogoUrl from "src/assets/images/logos/affinity-water-logo.svg";
import anglianWaterLogoUrl from "src/assets/images/logos/anglian-water-logo.webp";
import atkinsRealisLogoUrl from "src/assets/images/logos/atkins-realis-logo.svg";
import tetraTechLogoUrl from "src/assets/images/logos/tetra-tech-logo.svg";
import iteratingLogoUrl from "src/assets/images/logos/iterating-logo-muted-padded.svg";
import { BaseDialog, DialogCloseX, useDialogState } from "../components/dialog";
import {
  Button,
  Loading,
  LogoIconAndWordmarkIcon,
} from "../components/elements";
import type { RecentFileEntry } from "src/lib/recent-files";
import Image from "next/image";
import { NewProjectForm } from "./new-project-form";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { ConvertPane } from "./welcome-convert-pane";

type Pane = "recents" | "new" | "convert" | "modelBuild";

const paneTitleKeys: Record<Pane, string> = {
  recents: "recentNetworks",
  new: "startBlankProject",
  convert: "convertModel.menuTitle",
  modelBuild: "importFromGIS",
};

export const WelcomeDialog = () => {
  const translate = useTranslate();
  const { closeDialog } = useDialogState();
  const [pane, setPane] = useState<Pane>("recents");
  const [hasOpenedModelBuild, setHasOpenedModelBuild] = useState(false);
  const userTracking = useUserTracking();

  const selectPane = (next: Pane) => {
    if (next === "modelBuild" && !hasOpenedModelBuild) {
      userTracking.capture({ name: "modelBuilder.opened", source: "welcome" });
      setHasOpenedModelBuild(true);
    }
    setPane(next);
  };

  return (
    <BaseDialog size="lg" isOpen={true} onClose={closeDialog}>
      <LocaleProvider>
        <div className="flex flex-col md:h-[528px]">
          <div className="flex-1 min-h-0 grid md:grid-cols-[208px_minmax(0,1fr)]">
            <WelcomeNav pane={pane} onSelectPane={selectPane} />
            <section className="p-6 flex flex-col min-h-0 min-w-0">
              <div className="h-8 -mt-1 flex items-center justify-between gap-2 shrink-0">
                <h2 className="font-bold text-subtle">
                  {translate(paneTitleKeys[pane])}
                </h2>
                <DialogCloseX />
              </div>
              <div className="mt-4 flex-1 min-h-0 flex flex-col">
                {pane === "recents" && <RecentsPane />}
                {pane === "new" && <NewProjectPane />}
                {pane === "convert" && <ConvertPane />}
                {hasOpenedModelBuild && (
                  <div
                    className={
                      pane === "modelBuild"
                        ? "flex-1 min-h-0 flex flex-col"
                        : "hidden"
                    }
                  >
                    <ModelBuildPane />
                  </div>
                )}
              </div>
            </section>
          </div>
          <WelcomeFooter />
        </div>
      </LocaleProvider>
    </BaseDialog>
  );
};

const WelcomeNav = ({
  pane,
  onSelectPane,
}: {
  pane: Pane;
  onSelectPane: (pane: Pane) => void;
}) => {
  const translate = useTranslate();
  const openProject = useOpenProject();
  const userTracking = useUserTracking();
  const isDrawingAvailable = useIsDrawingAvailable();
  const isModelBuilderAvailable = useIsModelBuilderAvailable();
  const isConvertPaneOn = useFeatureFlag("FLAG_WELCOME_CONVERTERS");
  const { locale } = useLocale();
  const currentLanguageName = languageConfig.find(
    (language) => language.code === locale,
  )?.name;

  const handleNewProject = () => {
    if (pane === "new") return;
    userTracking.capture({ name: "newModel.started", source: "welcome" });
    onSelectPane("new");
  };

  return (
    <div className="bg-panel md:border-r border-b md:border-b-0 px-4 pt-6 pb-4 flex flex-col">
      <div className="h-8 -mt-1 pl-1 flex items-center">
        <LogoIconAndWordmarkIcon size={112} />
      </div>
      <nav className="mt-4 flex flex-col">
        {isDrawingAvailable && (
          <NavItem isCurrent={pane === "new"} onClick={handleNewProject}>
            <FileIcon />
            {translate("startBlankProject")}
          </NavItem>
        )}
        <NavItem onClick={() => openProject({ source: "welcome" })}>
          <FolderOpenIcon />
          {translate("openModel")}
        </NavItem>
        <NavItem
          isCurrent={pane === "recents"}
          onClick={() => onSelectPane("recents")}
        >
          <RecentProjectsIcon />
          {translate("recents")}
        </NavItem>
        {isConvertPaneOn && (
          <NavItem
            isCurrent={pane === "convert"}
            onClick={() => onSelectPane("convert")}
          >
            <ConvertModelIcon />
            {translate("convertModel.menuTitle")}
          </NavItem>
        )}
        {isModelBuilderAvailable && (
          <NavItem
            isCurrent={pane === "modelBuild"}
            onClick={() => onSelectPane("modelBuild")}
          >
            <GlobeIcon />
            {translate("importFromGIS")}
          </NavItem>
        )}
      </nav>
      <div className="mt-6 md:mt-auto flex flex-col">
        <a
          href={quickStartTutorialUrl}
          target="_blank"
          className={clsx(
            navItemClasses,
            "bg-accent hover:bg-accent-hover text-white",
          )}
          onClick={() => {
            userTracking.capture({
              name: "quickStart.visited",
              source: "welcome",
            });
          }}
        >
          <ArrowRightIcon />
          {translate("quickStartTutorial")}
        </a>
        <a
          href={helpCenterUrl}
          target="_blank"
          className={clsx(navItemClasses, "hover:bg-base-hover")}
          onClick={() => {
            userTracking.capture({
              name: "helpCenter.visited",
              source: "welcome",
            });
          }}
        >
          <HelpIcon />
          {translate("helpCenter")}
        </a>
        <div className="mt-4">
          <LanguageSelector
            source="welcome"
            align="start"
            side="top"
            trigger={
              <button
                type="button"
                aria-label={`${translate("language")}: ${currentLanguageName}`}
                className={clsx(navItemClasses, "hover:bg-base-hover")}
              >
                <LanguagesIcon />
                <span className="flex-1 min-w-0">{currentLanguageName}</span>
                <ChevronDownIcon />
              </button>
            }
          />
        </div>
      </div>
    </div>
  );
};

const navItemClasses =
  "min-h-8 w-full flex items-start gap-2 px-2 py-1.5 rounded-base text-size-base font-medium text-left [&>svg]:shrink-0 [&>svg]:mt-0.5";

const NavItem = ({
  isCurrent = false,
  onClick,
  children,
}: {
  isCurrent?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    aria-current={isCurrent ? "page" : undefined}
    onClick={onClick}
    className={clsx(
      navItemClasses,
      "text-default",
      isCurrent ? "bg-accent-tint" : "hover:bg-base-hover",
    )}
  >
    {children}
  </button>
);

const WelcomeFooter = () => {
  const translate = useTranslate();
  return (
    <footer className="h-10 shrink-0 px-6 flex items-center justify-between border-t text-size-small text-subtle">
      <span className="flex items-center gap-1">
        {translate("madeBy")}
        <a href="https://iterating.ca" target="_blank">
          <img src={iteratingLogoUrl.src} alt="Iterating" className="h-6" />
        </a>
      </span>
      <nav className="flex gap-2 text-default">
        <a
          href={termsAndConditionsUrl}
          target="_blank"
          className="hover:underline"
        >
          {translate("termsAndConditions")}
        </a>
        <span aria-hidden="true">·</span>
        <a href={privacyPolicyUrl} target="_blank" className="hover:underline">
          {translate("privacyPolicy")}
        </a>
      </nav>
    </footer>
  );
};

const RecentsPane = () => {
  const translate = useTranslate();
  const {
    recentFiles,
    isLoading,
    removeRecent,
    isSupported: isRecentFilesSupported,
  } = useRecentFiles();
  const openRecentFile = useOpenRecentFile();
  const currentLocale = useLocale();
  const isExperimentalLanguage =
    languageConfig.find((lang) => lang.code === currentLocale.locale)
      ?.experimental ?? false;

  const demoModels: DemoModel[] = [
    {
      name: DRUMCHAPEL.name,
      description: translate("demoUKStyleDescription"),
      url: DRUMCHAPEL.url,
      thumbnailUrl: DRUMCHAPEL.thumbnailUrl,
    },
    {
      name: WATERDOWN.name,
      description: translate("demoUSStyleDescription"),
      url: WATERDOWN.url,
      thumbnailUrl: WATERDOWN.thumbnailUrl,
    },
  ];
  const hasRecentFiles = isRecentFilesSupported && recentFiles.length > 0;

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto scroll-shadows">
        <div className="md:hidden mb-4">
          <SmallDeviceWarning />
        </div>
        {isExperimentalLanguage && (
          <div className="mb-4">
            <Callout
              variant="info"
              Icon={InfoIcon}
              title={translate("startNotificationLanguageTitle")}
            >
              {translate("startNotificationLanguageDescription")}
            </Callout>
          </div>
        )}
        {!isRecentFilesSupported && (
          <div className="mb-4">
            <Callout variant="info" Icon={InfoIcon}>
              {translate("recentNetworksUnsupportedBrowser")}
            </Callout>
          </div>
        )}
        {isRecentFilesSupported && isLoading ? (
          <div className="flex h-full">
            <Loading />
          </div>
        ) : hasRecentFiles ? (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 p-1">
            {recentFiles.map((entry) => (
              <RecentFileCard
                key={entry.id}
                entry={entry}
                onOpen={() => openRecentFile(entry, "welcome")}
                onRemove={() => void removeRecent(entry.id)}
              />
            ))}
            {demoModels.map((demo) => (
              <DemoAsRecentCard key={demo.name} demoNetwork={demo} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-6 w-fit p-1">
            {demoModels.map((demo) => (
              <DemoNetworkCard key={demo.name} demoNetwork={demo} />
            ))}
          </div>
        )}
      </div>
      <FoundingPartners />
    </>
  );
};

const NewProjectPane = () => {
  const translate = useTranslate();
  const checkUnsavedChanges = useUnsavedChangesCheck();
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto scroll-shadows">
        <NewProjectForm
          source="welcome"
          formRef={formRef}
          confirmBeforeCreate={checkUnsavedChanges}
        />
      </div>
      <div className="pt-4 flex justify-end shrink-0">
        <Button
          variant="primary"
          onClick={() => formRef.current?.requestSubmit()}
        >
          {translate("createProject")}
          <ChevronRightIcon />
        </Button>
      </div>
    </>
  );
};

const ignoreBuilderContext = () => {};

const ModelBuildPane = () => {
  const { isSignedIn, isLoaded } = useAuth();
  const openModelBuilder = useOpenModelBuilder();

  const handleStartBuild = useCallback(
    (start: ModelBuildStart) => openModelBuilder({ source: null, start }),
    [openModelBuilder],
  );

  if (!isLoaded) {
    return (
      <div className="flex flex-1">
        <Loading />
      </div>
    );
  }

  if (!isSignedIn) return <SignedOutModelBuildPane />;

  return (
    <div className="-mx-6 -mb-6 -mt-4 flex-1 min-h-0 flex flex-col">
      <ModelBuilderFrame
        variant="content"
        onContextChange={ignoreBuilderContext}
        onStartBuild={handleStartBuild}
      />
    </div>
  );
};

const SignedOutModelBuildPane = () => {
  const translate = useTranslate();
  const { closeDialog } = useDialogState();
  const userTracking = useUserTracking();

  const handleSignIn = () => {
    userTracking.capture({
      name: "signIn.started",
      source: "welcomeModelBuild",
    });
    closeDialog();
  };
  const ignoreChange = () => {};

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <Callout variant="info" Icon={InfoIcon}>
        <p>{translate("welcomeModelBuild.signInNote")}</p>
        <SignInButton>
          <Button variant="default" className="mt-2" onClick={handleSignIn}>
            {translate("welcomeModelBuild.signIn")}
          </Button>
        </SignInButton>
      </Callout>
      <h3 className="mt-4 mb-2 font-semibold text-default">
        {translate("welcomeModelBuild.newBuild")}
      </h3>
      <div className="grid grid-cols-[fit-content(50%)_minmax(0,1fr)] gap-x-4 gap-y-2 items-center">
        <label className="text-size-base text-subtle break-words min-w-0">
          {translate("name")}
        </label>
        <input
          disabled
          placeholder={translate("welcomeModelBuild.untitledBuild")}
          className="h-8 w-full min-w-0 px-2 border rounded-base border-strong bg-base-disabled text-subtle text-size-base cursor-not-allowed placeholder:italic"
        />
        <label className="text-size-base text-subtle break-words min-w-0">
          {translate("welcomeModelBuild.unitSystem")}
        </label>
        <Selector
          disabled
          options={[
            { value: "US", label: translate("welcomeModelBuild.usCustomary") },
          ]}
          selected="US"
          onChange={ignoreChange}
          ariaLabel={translate("welcomeModelBuild.unitSystem")}
          styleOptions={{ paddingY: 1 }}
          triggerClassName="h-8"
        />
        <label className="text-size-base text-subtle break-words min-w-0">
          {translate("simulationSettings.flowUnits")}
        </label>
        <Selector
          disabled
          options={[{ value: "GPM", label: translate("gpmCompact") }]}
          selected="GPM"
          onChange={ignoreChange}
          ariaLabel={translate("simulationSettings.flowUnits")}
          styleOptions={{ paddingY: 1 }}
          triggerClassName="h-8"
        />
        <label className="text-size-base text-subtle break-words min-w-0">
          {translate("headlossFormula")}
        </label>
        <Selector
          disabled
          options={[
            { value: "H-W", label: `${headlossFormulasFullNames[0]} (H-W)` },
          ]}
          selected="H-W"
          onChange={ignoreChange}
          ariaLabel={translate("headlossFormula")}
          styleOptions={{ paddingY: 1 }}
          triggerClassName="h-8"
        />
      </div>
      <div className="mt-auto pt-4 flex justify-end">
        <Button variant="primary" disabled>
          {translate("createProject")}
          <ChevronRightIcon />
        </Button>
      </div>
    </div>
  );
};

const foundingPartners = [
  {
    link: "optimatics",
    name: "Optimatics",
    href: "https://optimatics.com/",
    logoUrl: optimaticsLogoUrl.src,
    className: "",
    logoClassName: "block h-6.75 sm:mt-3.25",
  },
  {
    link: "affinityWater",
    name: "Affinity Water",
    href: "https://www.affinitywater.co.uk/",
    logoUrl: affinityWaterLogoUrl.src,
    className: "sm:pt-3.5",
    logoClassName: "block h-3.25",
  },
  {
    link: "atkinsRealis",
    name: "AtkinsRéalis",
    href: "https://www.atkinsrealis.com/",
    logoUrl: atkinsRealisLogoUrl.src,
    className: "sm:pt-2.75",
    logoClassName: "block h-3.25",
  },
  {
    link: "anglianWater",
    name: "Anglian Water",
    href: "https://www.anglianwater.co.uk/",
    logoUrl: anglianWaterLogoUrl.src,
    className: "sm:pt-2.75 sm:-mt-5.25",
    logoClassName: "block h-9",
  },
  {
    link: "tetraTech",
    name: "Tetra Tech",
    href: "https://www.tetratech.com/",
    logoUrl: tetraTechLogoUrl.src,
    className: "sm:pt-2.75",
    logoClassName: "block h-5.75",
  },
] as const;

const FoundingPartners = () => {
  const translate = useTranslate();
  const userTracking = useUserTracking();

  return (
    <section className="mt-4 mb-1 text-size-small text-center shrink-0">
      <h3 className="pb-4 text-subtle font-bold">
        {translate("foundersPartnerTitle")}
      </h3>
      <ul className="flex flex-col items-center gap-6 sm:flex-row sm:items-stretch sm:place-content-between sm:gap-0">
        {foundingPartners.map((partner) => (
          <li key={partner.link} className={partner.className}>
            <a
              className="block"
              href={partner.href}
              target="_blank"
              onClick={() => {
                userTracking.capture({
                  name: "foundersPartner.visited",
                  link: partner.link,
                });
              }}
            >
              <img
                src={partner.logoUrl}
                alt={partner.name}
                className={partner.logoClassName}
              />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

const SmallDeviceWarning = () => {
  const translate = useTranslate();
  return (
    <Callout
      variant="warning"
      Icon={WarningIcon}
      title={translate("headsUpSmallScreen")}
    >
      <p>{translate("smallScreenExplain")}</p>
      <hr className="my-4 border-warning-line" />
      <p className="pb-2">{translate("hereYourOptions")}:</p>
      <div className="ml-2 space-y-2">
        <ul>
          <strong>{translate("continueAnyway")}</strong>:{" "}
          {translate("continueAnywayExplain")}
        </ul>
        <ul>
          <a className="underline" href={quickStartTutorialUrl}>
            <strong>{translate("watchQuickDemo")}</strong>
          </a>
          : {translate("watchQuickDemoExplain")}
        </ul>
        <ul>
          <a className="underline" href={landingPageUrl}>
            <strong>{translate("visitLandingPage")}</strong>
          </a>
          : {translate("visitLandingPageExplain")}
        </ul>
      </div>
    </Callout>
  );
};

const RecentFileCard = ({
  entry,
  onOpen,
  onRemove,
}: {
  entry: RecentFileEntry;
  onOpen: () => void;
  onRemove: () => void;
}) => (
  <div
    className="group flex flex-col rounded-card border shadow-xs cursor-pointer hover:bg-panel overflow-hidden min-w-0"
    onClick={onOpen}
  >
    <div className="relative bg-panel shrink-0" style={{ aspectRatio: "5/4" }}>
      <Button
        variant="default"
        size="xxs"
        className="absolute top-1 right-1 z-10 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        aria-label="Remove"
      >
        <CloseIcon />
      </Button>
      {entry.thumbnail ? (
        <img
          src={entry.thumbnail}
          alt={entry.name}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <FileSpreadsheetIcon className="text-disabled" />
        </div>
      )}
    </div>
    <div className="p-2 flex flex-col gap-0.5 overflow-hidden">
      <span
        className="text-size-small font-medium text-default truncate"
        title={entry.name}
      >
        {entry.name}
      </span>
      <span className="text-size-small text-subtle">
        {`${new Date(entry.openedAt).toLocaleDateString()} ${new Date(entry.openedAt).toLocaleTimeString()}`}
      </span>
    </div>
  </div>
);

type DemoModel = {
  name: string;
  description: string;
  url: string;
  thumbnailUrl: string;
};

const DemoAsRecentCard = ({ demoNetwork }: { demoNetwork: DemoModel }) => {
  const translate = useTranslate();
  const userTracking = useUserTracking();
  const { openDemoNetwork } = useOpenDemoNetwork();

  const handleClick = () => {
    userTracking.capture({
      name: "exampleModel.clicked",
      modelName: demoNetwork.name,
    });
    void openDemoNetwork(demoNetwork.url);
  };

  return (
    <div
      className="flex flex-col rounded-card border shadow-xs cursor-pointer hover:bg-panel overflow-hidden min-w-0"
      onClick={handleClick}
    >
      <div
        className="relative bg-panel shrink-0 overflow-hidden"
        style={{ aspectRatio: "5/4" }}
      >
        <img
          src={demoNetwork.thumbnailUrl}
          alt={demoNetwork.name}
          className="w-full h-full object-cover"
        />
      </div>
      <div className="p-2 flex flex-col gap-0.5 overflow-hidden">
        <div className="flex items-center gap-1">
          <span
            className="text-size-small font-medium text-default truncate"
            title={demoNetwork.name}
          >
            {demoNetwork.name}
          </span>
          <span className="px-1.5 py-0.5 text-[10px] font-semibold uppercase bg-warning-subtle text-warning rounded-full shrink-0 leading-none">
            {translate("demoShort")}
          </span>
        </div>
        <span className="text-size-small text-subtle line-clamp-2">
          {demoNetwork.description}
        </span>
      </div>
    </div>
  );
};

const DemoNetworkCard = ({ demoNetwork }: { demoNetwork: DemoModel }) => {
  const userTracking = useUserTracking();
  const { openDemoNetwork } = useOpenDemoNetwork();

  const handleOpenDemoModel = () => {
    userTracking.capture({
      name: "exampleModel.clicked",
      modelName: demoNetwork.name,
    });
    void openDemoNetwork(demoNetwork.url);
  };
  return (
    <div
      className="flex flex-col max-w-[250px] items-center gap-x-2 bg-base shadow-md rounded-card border cursor-pointer hover:bg-base-hover"
      onClick={handleOpenDemoModel}
    >
      <div className="shrink-0">
        <Image
          src={demoNetwork.thumbnailUrl}
          alt={demoNetwork.name}
          width={247}
          height={200}
          quality={90}
          className="rounded-t-card object-cover"
        />
      </div>
      <div className="flex flex-col p-3">
        <span className="text-subtle font-bold text-size-base">
          {demoNetwork.name}
        </span>
        <span className="text-size-small">{demoNetwork.description}</span>
      </div>
    </div>
  );
};
