import { useCallback, useContext, useMemo } from "react";
import { useSetAtom } from "jotai";
import { useAtomCallback } from "jotai/utils";
import { dialogAtom } from "src/state/dialog";
import { inpFileInfoAtom, projectFileInfoAtom } from "src/state/file-system";
import { markProjectUnsavedAtom } from "src/state/project-revision";
import { userSettingsAtom } from "src/state/user-settings";
import { captureError } from "src/infra/error-tracking";
import { errorName, handleError } from "src/infra/errors";
import { FileWithHandle } from "browser-fs-access";
import { useTranslate } from "src/hooks/use-translate";
import {
  ParserIssues,
  parseInp,
  parseCoordinatesGeoJson,
} from "src/import/inp";
import type { ParseInpResult } from "src/import/inp";
import { convertNetToInp, netFileErrorName } from "src/import/net";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { FeatureCollection } from "geojson";
import { getExtent } from "@epanet-js/geometry";
import { LngLatBoundsLike } from "mapbox-gl";
import { MapContext, captureThumbnail } from "src/map";
import { ImportInpCompleted, useUserTracking } from "src/infra/user-tracking";
import { InpStats } from "src/import/inp/inp-data";
import { ProjectSettings } from "@epanet-js/project-settings";
import { chooseUnitSystem } from "src/simulation/build-inp";
import { notify } from "src/components/notifications";
import { WarningIcon } from "src/icons";
import { useRecentFiles } from "src/hooks/use-recent-files";
import {
  type Projection,
  createProjectionMapper,
} from "@epanet-js/projections";
import { transformCoordinates } from "src/hydraulic-model/mutations/transform-coordinates";
import {
  useStartBlankProject,
  useStartNewProject,
} from "src/hooks/persistence/use-start-new-project";
import { useLabelMaxLength } from "src/hooks/use-label-max-length";

const inpExtension = ".inp";
const netExtension = ".net";

type EpanetFileType = { name: string; extension: string };

const inpFileType: EpanetFileType = {
  name: "EPANET INP",
  extension: inpExtension,
};
const netFileType: EpanetFileType = {
  name: "EPANET NET",
  extension: netExtension,
};

const fileReadErrorName = "NotReadableError";

export const useEpanetFileTypes = (): EpanetFileType[] => {
  const isNetImportOn = useFeatureFlag("FLAG_NET_IMPORT");

  return useMemo(
    () => (isNetImportOn ? [inpFileType, netFileType] : [inpFileType]),
    [isNetImportOn],
  );
};

export const isEpanetFile = (
  fileName: string,
  fileTypes: EpanetFileType[],
): boolean =>
  fileTypes.some(({ extension }) => fileName.toLowerCase().endsWith(extension));

export const useImportInp = () => {
  const translate = useTranslate();
  const setDialogState = useSetAtom(dialogAtom);
  const map = useContext(MapContext);
  const setInpFileInfo = useSetAtom(inpFileInfoAtom);
  const setProjectFileInfo = useSetAtom(projectFileInfoAtom);
  const markProjectUnsaved = useSetAtom(markProjectUnsavedAtom);
  const userTracking = useUserTracking();
  const { startNewProject } = useStartNewProject();
  const startBlankProject = useStartBlankProject();
  const { addRecent } = useRecentFiles();
  const labelMaxLength = useLabelMaxLength();
  const epanetFileTypes = useEpanetFileTypes();

  const handleImportComplete = useAtomCallback(
    useCallback((get, set, issues: ParserIssues | null) => {
      const showFormat = get(userSettingsAtom).showFileFormatUpdated;
      const openFormatDialog = () =>
        set(dialogAtom, { type: "fileFormatUpdated" });

      if (!issues) {
        if (showFormat) openFormatDialog();
        else set(dialogAtom, null);
        return;
      }

      set(dialogAtom, {
        type: "inpIssues",
        issues,
        onAfterClose: showFormat ? openFormatDialog : undefined,
      });
    }, []),
  );

  const completeImport = useCallback(
    async (
      file: FileWithHandle,
      result: ParseInpResult,
      options?: { autoElevations?: boolean },
    ) => {
      const {
        hydraulicModel,
        factories,
        projectSettings,
        simulationSettings,
        demandAdjustments,
        issues,
        isMadeByApp,
      } = result;

      const projectName = file.name.replace(/\.[^.]+$/, "");

      try {
        const started = await startNewProject({
          hydraulicModel,
          factories,
          projectSettings: { ...projectSettings, name: projectName },
          simulationSettings,
          demandAdjustments,
          autoElevations: options?.autoElevations,
        });
        if (!started) {
          setDialogState(null);
          return;
        }
      } catch (error) {
        captureError(error as Error);
        setDialogState(null);
        notify({
          variant: "error",
          size: "md",
          title: translate("projectOpenFailed"),
          description: translate("unexpectedErrorContactSupport"),
          Icon: WarningIcon,
        });
        userTracking.capture({
          name: "projectFile.openFailed",
          source: "inpImport",
          reason: "exception",
        });
        return;
      }

      const features: FeatureCollection = {
        type: "FeatureCollection",
        features: [...hydraulicModel.assets.values()].map((a) => a.feature),
      };
      const nextExtent = getExtent(features);
      nextExtent.map((importedExtent) => {
        map?.map.fitBounds(importedExtent as LngLatBoundsLike, {
          padding: 100,
          duration: 0,
        });
      });
      setInpFileInfo({
        name: file.name,
        handle: isMadeByApp ? file.handle : undefined,
        isMadeByApp,
        isDemoNetwork: false,
        options: { type: "inp" },
      });
      setProjectFileInfo(null);
      markProjectUnsaved();
      if (file.handle) {
        const handle = file.handle;
        const name = file.name;
        if (map) {
          map.enqueueOnSettle(() => {
            const thumbnail = captureThumbnail(map) ?? undefined;
            void addRecent(name, handle, thumbnail);
          });
        } else {
          void addRecent(name, handle);
        }
      }
      handleImportComplete(issues);
    },
    [
      addRecent,
      startNewProject,
      map,
      setInpFileInfo,
      setProjectFileInfo,
      markProjectUnsaved,
      handleImportComplete,
      setDialogState,
      translate,
      userTracking,
    ],
  );

  const validateAndPrepare = useCallback(
    (files: FileWithHandle[]) => {
      const inps = files.filter((file) =>
        isEpanetFile(file.name, epanetFileTypes),
      );

      if (!inps.length) {
        setDialogState({ type: "invalidFilesError" });
        userTracking.capture({ name: "invalidFilesError.seen" });
        return null;
      }

      if (inps.length > 1) {
        notify({
          variant: "warning",
          size: "md",
          title: translate("onlyOneInp"),
          description: translate("onlyOneInpExplain"),
          Icon: WarningIcon,
        });
      }

      return inps[0];
    },
    [setDialogState, translate, userTracking, epanetFileTypes],
  );

  const importInp = useCallback(
    async (files: FileWithHandle[], source: string) => {
      const file = validateAndPrepare(files);
      if (!file) return;

      setDialogState({ type: "loading" });

      try {
        const cleared = await startBlankProject();
        if (!cleared) {
          setDialogState(null);
          return;
        }

        const arrayBuffer = await file.arrayBuffer();
        const format = file.name.toLowerCase().endsWith(netExtension)
          ? "net"
          : "inp";
        const content =
          format === "net"
            ? convertNetToInp(new Uint8Array(arrayBuffer))
            : new TextDecoder().decode(arrayBuffer);
        const parseOptions = {
          customerPoints: true,
          inactiveAssets: true,
          populateAssetIndex: true,
          labelMaxLength,
        };

        const result = parseInp(content, parseOptions);
        const {
          hydraulicModel,
          projectSettings,
          issues,
          stats,
          projectionStatus,
          suggestedXyScale,
          isMadeByApp,
        } = result;
        userTracking.capture(
          buildCompleteEvent(
            source,
            format,
            projectSettings,
            issues,
            stats,
            isMadeByApp,
          ),
        );

        if (
          issues &&
          (issues.malformedCoordinates || issues.malformedVertices)
        ) {
          setDialogState({ type: "inpMalformedCoordinates", issues });
          return;
        }

        if (projectionStatus === "unknown") {
          const previewGeoJson = parseCoordinatesGeoJson(content);

          const onImportWithProjection = async (projection: Projection) => {
            setDialogState({ type: "loading" });
            try {
              const mapper = createProjectionMapper(projection);
              transformCoordinates(hydraulicModel, mapper.toWgs84);
              result.projectSettings = {
                ...result.projectSettings,
                projection,
              };
              const autoElevations = projection.type !== "xy-grid";
              await completeImport(file, result, {
                autoElevations,
              });
            } catch (error) {
              captureError(error as Error);
              setDialogState({ type: "invalidFilesError" });
            }
          };

          setDialogState({
            type: "networkProjection",
            source: "import",
            previewGeoJson,
            onImportWithProjection,
            filename: file.name,
            flowUnits: chooseUnitSystem(projectSettings.units),
            suggestedXyScale,
          });
          return;
        }

        if (issues && issues.nodesMissingCoordinates) {
          setDialogState({ type: "inpMissingCoordinates", issues });
          return;
        }

        const autoElevations = projectSettings.projection.type !== "xy-grid";
        await completeImport(file, result, { autoElevations });
      } catch (error) {
        handleError(error, {
          as: "Import INP failed",
          warn: [fileReadErrorName, netFileErrorName],
          onUnexpected: "capture",
          contexts: { "Import file": { name: file.name, size: file.size } },
        });
        setDialogState(
          errorName(error) === fileReadErrorName
            ? { type: "fileReadError", fileName: file.name }
            : { type: "invalidFilesError" },
        );
      }
    },
    [
      completeImport,
      startBlankProject,
      setDialogState,
      userTracking,
      validateAndPrepare,
      labelMaxLength,
    ],
  );

  return importInp;
};

const buildCompleteEvent = (
  source: string,
  format: ImportInpCompleted["format"],
  projectSettings: ProjectSettings,
  issues: ParserIssues | null,
  stats: InpStats,
  isMadeByApp: boolean,
): ImportInpCompleted => {
  const issueKeys = issues ? Object.keys(issues) : [];

  const processedIssues = issueKeys.flatMap((key) => {
    if (key === "unsupportedSections" && issues?.unsupportedSections) {
      return [...issues.unsupportedSections].map(
        (sectionName) => `unsupportedSection-${sectionName}` as const,
      );
    }
    if (key === "nonDefaultOptions" && issues?.nonDefaultOptions) {
      return [...issues.nonDefaultOptions.keys()].map(
        (optionName) => `nonDefaultOption-${optionName}` as const,
      );
    }
    if (key === "nonDefaultTimes" && issues?.nonDefaultTimes) {
      return [...issues.nonDefaultTimes.keys()].map(
        (timeName) => `nonDefaultTime-${timeName}` as const,
      );
    }
    return [key];
  });

  return {
    name: "importInp.completed",
    source,
    format,
    counts: Object.fromEntries(stats.counts),
    headlossFormula: projectSettings.headlossFormula,
    units: chooseUnitSystem(projectSettings.units),
    isMadeByApp,
    issues: processedIssues,
  } as ImportInpCompleted;
};
