import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useTranslate } from "src/hooks/use-translate";
import { useLocale } from "src/hooks/use-locale";
import { Loading } from "src/components/elements";
import { useOpenProjectFile } from "src/commands/open-project";
import { projectExtension } from "src/commands/save-project";
import { useUserTracking, UserEvent } from "src/infra/user-tracking";
import { useShowNetworkReview } from "src/commands/show-network-review";
import {
  useEnabledFeatureFlags,
  useReportFeatureFlagUsage,
} from "src/hooks/use-feature-flags";
import { usePermissions } from "src/hooks/use-permissions";
import { useStartUpgrade } from "src/hooks/use-paywall";
import { modelBuilderUrl } from "src/global-config";
import { useAuth } from "src/hooks/use-auth";
import type { ModelBuildStart } from "src/state/content-view";

type ModelBuildAccess = "full" | "limited";

const buildIframeSrc = (
  enabledFlags: string[],
  locale: string,
  access: ModelBuildAccess,
  variant?: "content",
): string => {
  const url = new URL(modelBuilderUrl);
  if (variant) url.searchParams.set("variant", variant);
  for (const flag of enabledFlags) {
    url.searchParams.set(flag, "true");
  }
  url.searchParams.set("locale", locale);
  url.searchParams.set("access", access);
  return url.toString();
};

interface IframeMessage {
  type: string;
  data: {
    source: string;
    [key: string]: any;
  };
}

// v2 hands the built model back as an .ejsdb binary (vs v1's INP text). The
// bytes ride along as a structured-cloned Uint8Array.
interface ModelBuildEjsdbCompleteMessage extends IframeMessage {
  type: "modelBuildEjsdbComplete";
  data: {
    source: "epanet-model-builder";
    ejsdbBytes: Uint8Array;
    projectName?: string;
    timestamp: string;
  };
}

interface TrackUserEventMessage extends IframeMessage {
  type: "trackUserEvent";
  data: {
    source: "epanet-model-builder";
    userEvent: UserEvent;
  };
}

export type ModelBuilderContext = {
  step?: string;
};

interface ContextChangedMessage extends IframeMessage {
  type: "contextChanged";
  data: {
    source: "epanet-model-builder";
    context: ModelBuilderContext;
  };
}

interface OpenExternalLinkMessage extends IframeMessage {
  type: "openExternalLink";
  data: {
    source: "epanet-model-builder";
    url: string;
    timestamp: string;
  };
}

interface FeatureFlagCalledMessage extends IframeMessage {
  type: "featureFlagCalled";
  data: {
    source: "epanet-model-builder";
    name: string;
  };
}

interface StartBuildMessage extends IframeMessage {
  type: "startBuild";
  data: {
    source: "epanet-model-builder";
    start: unknown;
  };
}

const isModelBuildStart = (value: unknown): value is ModelBuildStart =>
  typeof value === "object" &&
  value !== null &&
  "modelSettings" in value &&
  "startedFromId" in value &&
  (value.startedFromId === null || typeof value.startedFromId === "string");

const handleModelBuildEjsdbComplete = async (
  message: ModelBuildEjsdbCompleteMessage,
  userTracking: ReturnType<typeof useUserTracking>,
  openProjectFile: ReturnType<typeof useOpenProjectFile>,
  showNetworkReview: ReturnType<typeof useShowNetworkReview>,
) => {
  if (!message.data.ejsdbBytes) {
    return;
  }

  const { ejsdbBytes, projectName, timestamp } = message.data;
  const name =
    projectName ||
    `model-builder-${new Date(timestamp).toISOString().replace(/[:.]/g, "-")}`;
  const filename = `${name}${projectExtension}`;

  userTracking.capture({
    name: "modelBuilder.completed",
  });

  const projectFile = new File([ejsdbBytes], filename, {
    type: "application/octet-stream",
  });

  await openProjectFile(projectFile, "modelBuilder", { isUnsaved: true });
  showNetworkReview({ source: "auto" });
};

const handleUserEvent = (
  message: TrackUserEventMessage,
  userTracking: ReturnType<typeof useUserTracking>,
) => {
  if (!message.data.userEvent) {
    return;
  }

  if (!message.data.userEvent.name) {
    return;
  }

  userTracking.capture(message.data.userEvent);
};

const handleOpenExternalLink = (message: OpenExternalLinkMessage) => {
  if (!message.data.url) {
    return;
  }

  window.open(message.data.url, "_blank", "noopener,noreferrer");
};

export const ModelBuilderFrame = ({
  onContextChange,
  onClose,
  variant,
  start,
  onStartSent,
  onStartBuild,
}: {
  onContextChange: (context: ModelBuilderContext) => void;
  onClose?: () => void;
  variant?: "content";
  start?: ModelBuildStart;
  onStartSent?: () => void;
  onStartBuild?: (start: ModelBuildStart) => void;
}) => {
  const translate = useTranslate();
  const { locale } = useLocale();
  const [isLoading, setIsLoading] = useState(true);
  const openProjectFile = useOpenProjectFile();
  const userTracking = useUserTracking();
  const showNetworkReview = useShowNetworkReview();
  const enabledFlags = useEnabledFeatureFlags();
  const reportFeatureFlagUsage = useReportFeatureFlagUsage();
  const { canUseAdvancedModelBuild } = usePermissions();
  const startUpgrade = useStartUpgrade();
  const { user } = useAuth();
  const access: ModelBuildAccess = canUseAdvancedModelBuild
    ? "full"
    : "limited";
  const initialLocale = useRef(locale).current;
  const initialAccess = useRef(access).current;
  const iframeSrc = useMemo(
    () => buildIframeSrc(enabledFlags, initialLocale, initialAccess, variant),
    [enabledFlags, initialLocale, initialAccess, variant],
  );
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const sendLocale = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: "localeChanged", data: { locale } },
      new URL(modelBuilderUrl).origin,
    );
  }, [locale]);

  const sendAccess = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: "accessChanged", data: { access } },
      new URL(modelBuilderUrl).origin,
    );
  }, [access]);

  const builderUser = useMemo(
    () =>
      user.id ? { id: user.id, email: user.email, plan: user.plan } : null,
    [user.id, user.email, user.plan],
  );

  const sendUser = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: "userChanged", data: { user: builderUser } },
      new URL(modelBuilderUrl).origin,
    );
  }, [builderUser]);

  useEffect(() => {
    sendLocale();
  }, [sendLocale]);

  useEffect(() => {
    sendUser();
  }, [sendUser]);

  useEffect(() => {
    sendAccess();
  }, [sendAccess]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const message = event.data as IframeMessage;

      if (!message?.type || !message?.data?.source) {
        return;
      }

      if (message.data.source !== "epanet-model-builder") {
        return;
      }

      if (message.type === "ready") {
        iframeRef.current?.contentWindow?.postMessage(
          {
            type: "init",
            data: { start: start ?? null, access, user: builderUser, locale },
          },
          new URL(modelBuilderUrl).origin,
        );
        if (start) onStartSent?.();
      } else if (message.type === "startBuild") {
        const startBuild = (message as StartBuildMessage).data.start;
        if (!isModelBuildStart(startBuild)) return;
        onStartBuild?.(startBuild);
      } else if (message.type === "modelBuildEjsdbComplete") {
        void handleModelBuildEjsdbComplete(
          message as ModelBuildEjsdbCompleteMessage,
          userTracking,
          openProjectFile,
          showNetworkReview,
        );
      } else if (message.type === "trackUserEvent") {
        handleUserEvent(message as TrackUserEventMessage, userTracking);
      } else if (message.type === "contextChanged") {
        onContextChange((message as ContextChangedMessage).data.context ?? {});
      } else if (message.type === "openExternalLink") {
        handleOpenExternalLink(message as OpenExternalLinkMessage);
      } else if (message.type === "featureFlagCalled") {
        const { name } = (message as FeatureFlagCalledMessage).data;
        if (typeof name === "string" && name) reportFeatureFlagUsage(name);
      } else if (message.type === "requestUpgrade") {
        startUpgrade("modelBuilder");
      } else if (message.type === "close") {
        onClose?.();
      }
    };

    window.addEventListener("message", handleMessage);

    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [
    openProjectFile,
    userTracking,
    showNetworkReview,
    reportFeatureFlagUsage,
    onContextChange,
    onClose,
    startUpgrade,
    start,
    onStartSent,
    onStartBuild,
    access,
    builderUser,
    locale,
  ]);

  return (
    <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-base z-10">
          <Loading />
        </div>
      )}
      <iframe
        ref={iframeRef}
        src={iframeSrc}
        className="w-full flex-1 border-0"
        onLoad={() => {
          setIsLoading(false);
          sendLocale();
          sendAccess();
          sendUser();
        }}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        title={translate("importFromGIS")}
      />
    </div>
  );
};
