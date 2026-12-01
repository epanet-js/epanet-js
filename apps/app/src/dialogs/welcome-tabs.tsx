import clsx from "clsx";
import { useRef, useState } from "react";
import { Callout } from "@epanet-js/ui-kit";
import { languageConfig } from "@epanet-js/i18n/locale";
import { useNewProject } from "src/commands/create-new-project";
import { useUnsavedChangesCheck } from "src/commands/check-unsaved-changes";
import { useOpenModelBuilder } from "src/commands/open-model-builder";
import { useOpenProject } from "src/commands/open-project";
import { useOpenRecentFile } from "src/commands/open-recent-file";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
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
  ChevronRightIcon,
  FileIcon,
  FolderOpenIcon,
  GlobeIcon,
  HelpIcon,
  RecentProjectsIcon,
} from "src/icons";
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

type Pane = "recents" | "start";

const paneTitleKeys: Record<Pane, string> = {
  recents: "recentNetworks",
  start: "startBlankProject",
};

export const WelcomeTabsDialog = () => {
  const translate = useTranslate();
  const { closeDialog } = useDialogState();
  const [pane, setPane] = useState<Pane>("recents");

  return (
    <BaseDialog size="lg" isOpen={true} onClose={closeDialog}>
      <LocaleProvider>
        <div className="flex flex-col sm:h-[528px]">
          <div className="flex-1 min-h-0 grid sm:grid-cols-[208px_minmax(0,1fr)]">
            <WelcomeNav pane={pane} onSelectPane={setPane} />
            <section className="p-6 flex flex-col min-h-0 min-w-0">
              <div className="h-8 -mt-1 flex items-center justify-between gap-2 shrink-0">
                <h2 className="font-bold text-subtle">
                  {translate(paneTitleKeys[pane])}
                </h2>
                <DialogCloseX />
              </div>
              <div className="mt-4 flex-1 min-h-0 flex flex-col">
                {pane === "recents" && <RecentsPane />}
                {pane === "start" && <StartProjectPane />}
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
  const isStartProjectPaneOn = useFeatureFlag("FLAG_WELCOME_EMBEDDED");

  const handleStartProject = () => {
    if (!isStartProjectPaneOn) {
      void createNew({ source: "welcome" });
      return;
    }
    if (pane === "start") return;
    userTracking.capture({ name: "newModel.started", source: "welcome" });
    onSelectPane("start");
  };

  return (
    <div className="bg-panel sm:border-r border-b sm:border-b-0 px-4 pt-6 pb-4 flex flex-col">
      <div className="h-8 -mt-1 pl-1 flex items-center">
        <LogoIconAndWordmarkIcon size={112} />
      </div>
      <nav className="mt-4 flex flex-col">
        {isDrawingAvailable && (
          <NavItem isCurrent={pane === "start"} onClick={handleStartProject}>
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
          <NavItem onClick={() => openModelBuilder({ source: "welcome" })}>
            <GlobeIcon />
            {translate("importFromGIS")}
          </NavItem>
        )}
      </nav>
      <div className="mt-6 sm:mt-auto flex flex-col gap-2">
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

const StartProjectPane = () => {
  const translate = useTranslate();
  const checkUnsavedChanges = useUnsavedChangesCheck();
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto scroll-shadows -m-1 p-1">
        <NewProjectForm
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
