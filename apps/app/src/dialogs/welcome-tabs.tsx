import clsx from "clsx";
import { useCallback, useRef, useState } from "react";
import { Callout, Selector } from "@epanet-js/ui-kit";
import { headlossFormulasFullNames } from "@epanet-js/hydraulic-model";
import { languageConfig } from "@epanet-js/i18n/locale";
import { useNewProject } from "src/commands/create-new-project";
import { useUnsavedChangesCheck } from "src/commands/check-unsaved-changes";
import { useOpenModelBuilder } from "src/commands/open-model-builder";
import { useOpenProject } from "src/commands/open-project";
import { useOpenRecentFile } from "src/commands/open-recent-file";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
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
  privacyPolicyUrl,
  quickStartTutorialUrl,
  termsAndConditionsUrl,
} from "src/global-config";
import { DRUMCHAPEL, WATERDOWN } from "src/demo/demo-networks";
import {
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileIcon,
  FolderOpenIcon,
  GlobeIcon,
  HelpIcon,
  InfoIcon,
  LanguagesIcon,
  RecentProjectsIcon,
} from "src/icons";
import { LanguageSelector } from "src/components/language-selector";
import iteratingLogoUrl from "src/assets/images/logos/iterating-logo-muted-padded.svg";
import { BaseDialog, DialogCloseX, useDialogState } from "../components/dialog";
import {
  Button,
  Loading,
  LogoIconAndWordmarkIcon,
} from "../components/elements";
import { NewProjectForm } from "./new-project-form";
import {
  DemoAsRecentCard,
  DemoModel,
  DemoNetworkCard,
  FoundingPartners,
  RecentFileCard,
  SmallDeviceWarning,
} from "./welcome";

type Pane = "recents" | "new" | "modelBuild";

const paneTitleKeys: Record<Pane, string> = {
  recents: "recentNetworks",
  new: "startBlankProject",
  modelBuild: "importFromGIS",
};

export const WelcomeTabsDialog = () => {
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
        <div className="flex flex-col sm:h-[528px]">
          <div className="flex-1 min-h-0 grid sm:grid-cols-[208px_minmax(0,1fr)]">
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
  const createNew = useNewProject();
  const openProject = useOpenProject();
  const openModelBuilder = useOpenModelBuilder();
  const userTracking = useUserTracking();
  const isDrawingAvailable = useIsDrawingAvailable();
  const isModelBuilderAvailable = useIsModelBuilderAvailable();
  const isEmbeddedOn = useFeatureFlag("FLAG_WELCOME_EMBEDDED");
  const { locale } = useLocale();
  const currentLanguageName = languageConfig.find(
    (language) => language.code === locale,
  )?.name;

  const handleNewProject = () => {
    if (!isEmbeddedOn) {
      void createNew({ source: "welcome" });
      return;
    }
    if (pane === "new") return;
    userTracking.capture({ name: "newModel.started", source: "welcome" });
    onSelectPane("new");
  };

  return (
    <div className="bg-panel sm:border-r border-b sm:border-b-0 px-4 pt-6 pb-4 flex flex-col">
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
        {isModelBuilderAvailable && (
          <NavItem
            isCurrent={pane === "modelBuild"}
            onClick={() =>
              isEmbeddedOn
                ? onSelectPane("modelBuild")
                : openModelBuilder({ source: "welcome" })
            }
          >
            <GlobeIcon />
            {translate("importFromGIS")}
          </NavItem>
        )}
      </nav>
      <div className="mt-6 sm:mt-auto flex flex-col">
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
      <div className="flex-1 min-h-0 overflow-y-auto scroll-shadows -m-1 p-1">
        <div className="md:hidden mb-4">
          <SmallDeviceWarning />
        </div>
        {isExperimentalLanguage && (
          <div className="mb-4">
            <Callout
              variant="info"
              title={translate("startNotificationLanguageTitle")}
            >
              {translate("startNotificationLanguageDescription")}
            </Callout>
          </div>
        )}
        {isRecentFilesSupported && isLoading ? (
          <div className="flex h-full">
            <Loading />
          </div>
        ) : hasRecentFiles ? (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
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
          <div className="grid grid-cols-2 gap-6 w-fit">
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
      <div className="flex-1 min-h-0 overflow-y-auto scroll-shadows -m-1 p-1">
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
