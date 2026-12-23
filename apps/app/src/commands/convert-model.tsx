import { useCallback, useContext } from "react";
import { useSetAtom } from "jotai";
import { FileWithHandle } from "browser-fs-access";
import {
  buildModel,
  type BuildModelResult,
  type Converter,
  type NetworkData,
  type ParserResult,
  type SourceModelOption,
} from "@epanet-js/converters";
import type { Projection } from "@epanet-js/projections";
import { SCRIPT_API_VERSION } from "@epanet-js/scripting-docs";
import { LngLatBoundsLike } from "mapbox-gl";
import { nanoid } from "nanoid";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import { useUnsavedChangesCheck } from "./check-unsaved-changes";
import {
  blockingIssues,
  applyConverterSettings,
  getConverter,
  issueCodes,
  type ConverterVendor,
} from "src/lib/converters";
import { dialogAtom } from "src/state/dialog";
import { inpFileInfoAtom, projectFileInfoAtom } from "src/state/file-system";
import { markProjectUnsavedAtom } from "src/state/project-revision";
import type { UserScript } from "src/state/scripts";
import { captureError } from "src/infra/error-tracking";
import { handleError } from "src/infra/errors";
import { ConvertModelStarted, useUserTracking } from "src/infra/user-tracking";
import { useFileOpen } from "src/hooks/use-file-open";
import { useProjections } from "src/hooks/use-projections";
import { useLabelMaxLength } from "src/hooks/use-label-max-length";
import { useCanImportModel } from "src/hooks/use-can-import-model";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import {
  defaultSimulationSettings,
  type SimulationSettings,
} from "src/simulation/simulation-settings";
import {
  useStartBlankProject,
  useStartNewProject,
} from "src/hooks/persistence/use-start-new-project";
import { saveCustomAttributes } from "src/lib/db";
import {
  newSelectionSet,
  newSelectionSetGroup,
  type SelectionSet,
  type SelectionSetGroup,
  type SelectionSetGroupId,
} from "src/lib/collections";
import { USelection } from "src/selection";
import { MapContext } from "src/map";

export const useParseSourceFile = () => {
  const floatValves = useFeatureFlag("FLAG_SYNERGI_FLOAT_VALVE");
  const remoteSetpointPrv = useFeatureFlag("FLAG_SYNERGI_REMOTE_SETPOINT_PRV");
  const variableSpeedPumps = useFeatureFlag(
    "FLAG_SYNERGI_VARIABLE_SPEED_PUMPS",
  );
  const flowModulatingValves = useFeatureFlag(
    "FLAG_SYNERGI_FLOW_MODULATING_VALVES",
  );

  return useCallback(
    (
      converter: Converter,
      file: FileWithHandle,
      modelRef?: string,
    ): Promise<ParserResult> => {
      applyConverterSettings({
        floatValves,
        remoteSetpointPrv,
        variableSpeedPumps,
        flowModulatingValves,
      });
      return converter.parseNetworkData({
        files: [file],
        ...(modelRef === undefined ? {} : { modelRef }),
      });
    },
    [floatValves, remoteSetpointPrv, variableSpeedPumps, flowModulatingValves],
  );
};

type ConvertTarget = {
  vendor: ConverterVendor;
  file: FileWithHandle;
  source: string;
  sourceProjection?: Projection;
  isUnsavedCheckDone?: boolean;
};

const useConvertParserResult = () => {
  const userTracking = useUserTracking();
  const { projections } = useProjections();
  const labelMaxLength = useLabelMaxLength();
  const { startNewProject } = useStartNewProject();
  const startBlankProject = useStartBlankProject();
  const canImportModel = useCanImportModel();
  const setDialogState = useSetAtom(dialogAtom);
  const setInpFileInfo = useSetAtom(inpFileInfoAtom);
  const setProjectFileInfo = useSetAtom(projectFileInfoAtom);
  const markProjectUnsaved = useSetAtom(markProjectUnsavedAtom);
  const map = useContext(MapContext);

  return useCallback(
    async (
      loadParserResult: () => Promise<ParserResult>,
      { vendor, file, source, sourceProjection }: ConvertTarget,
    ) => {
      if (!canImportModel(vendor)) {
        setDialogState({ type: "featurePaywall", feature: "convertModel" });
        return;
      }

      if (!projections) {
        setDialogState({ type: "invalidFilesError" });
        userTracking.capture({ name: "invalidFilesError.seen" });
        return;
      }

      setDialogState({ type: "loading" });

      try {
        const cleared = await startBlankProject();
        if (!cleared) {
          setDialogState(null);
          return;
        }

        const { network, issues } = await loadParserResult();

        const blocking = blockingIssues(issues);
        if (blocking.length > 0) {
          userTracking.capture({
            name: "convertModel.failed",
            source,
            vendor,
            issues: issueCodes(blocking),
          });
          setDialogState({ type: "convertModelFailed", issues: blocking });
          return;
        }

        const {
          hydraulicModel,
          selectionSetGroups,
          selectionSets,
          factories,
          projectSettings,
          bounds,
          issues: builderIssues,
        } = buildModel(network, {
          projections,
          labelMaxLength,
          ...(sourceProjection === undefined ? {} : { sourceProjection }),
        });
        const allIssues = [...issues, ...builderIssues];

        const started = await startNewProject({
          hydraulicModel,
          ...toCollections(selectionSetGroups, selectionSets),
          scripts: toUserScripts(network.scripts),
          factories,
          projectSettings: {
            ...defaultProjectSettings,
            ...projectSettings,
            name: file.name.replace(/\.[^.]+$/, ""),
          },
          simulationSettings: withSourceHydraulics(
            defaultSimulationSettings,
            network,
          ),
        });
        if (!started) {
          setDialogState(null);
          return;
        }

        if (hydraulicModel.customAttributes.size > 0) {
          await saveCustomAttributes(hydraulicModel.customAttributes);
        }

        bounds.map((importedExtent) => {
          map?.map.fitBounds(importedExtent as LngLatBoundsLike, {
            padding: 100,
            duration: 0,
          });
        });

        setInpFileInfo(null);
        setProjectFileInfo(null);
        markProjectUnsaved();

        userTracking.capture({
          name: "convertModel.completed",
          source,
          vendor,
          counts: {
            junctions: network.junctions.length,
            reservoirs: network.reservoirs.length,
            tanks: network.tanks.length,
            pipes: network.pipes.length,
            pumps: network.pumps.length,
            valves: network.valves.length,
            zones: hydraulicModel.zones.size,
            selectionSets: selectionSets.length,
            customAttributes: network.customAttributes.length,
          },
          issues: issueCodes(allIssues),
        });

        setDialogState(
          allIssues.length > 0
            ? { type: "convertModelIssues", issues: allIssues }
            : null,
        );
      } catch (error) {
        handleError(error, {
          as: "Convert model failed",
          onUnexpected: "capture",
          contexts: {
            "Import file": { name: file.name, size: file.size, vendor },
          },
        });
        setDialogState({ type: "invalidFilesError" });
      }
    },
    [
      canImportModel,
      projections,
      labelMaxLength,
      startNewProject,
      startBlankProject,
      map,
      setDialogState,
      setInpFileInfo,
      setProjectFileInfo,
      markProjectUnsaved,
      userTracking,
    ],
  );
};

export const useConvertFile = () => {
  const parseSourceFile = useParseSourceFile();
  const convertParserResult = useConvertParserResult();
  const canImportModel = useCanImportModel();
  const setDialogState = useSetAtom(dialogAtom);

  return useCallback(
    async (
      converter: Converter,
      vendor: ConverterVendor,
      file: FileWithHandle,
      source: string,
    ) => {
      const steps = converter.requiredPostProcessingSteps;
      if (steps.length === 0) {
        return convertParserResult(() => parseSourceFile(converter, file), {
          vendor,
          file,
          source,
        });
      }

      if (!canImportModel(vendor)) {
        setDialogState({ type: "featurePaywall", feature: "convertModel" });
        return;
      }

      setDialogState({
        type: "convertModelWizard",
        picked: {
          vendor,
          converter,
          file,
          source,
          models: steps.includes("select-network")
            ? await listSourceModels(converter, file)
            : [],
          isUnsavedCheckDone: true,
        },
      });
    },
    [parseSourceFile, convertParserResult, canImportModel, setDialogState],
  );
};

const listSourceModels = async (
  converter: Converter,
  file: FileWithHandle,
): Promise<SourceModelOption[]> => {
  try {
    return await converter.listModels({ files: [file] });
  } catch (error) {
    captureError(error as Error);
    return [];
  }
};

export const useConvertParsedModel = () => {
  const checkUnsavedChanges = useUnsavedChangesCheck();
  const convertParserResult = useConvertParserResult();

  return useCallback(
    (parsed: ParserResult, target: ConvertTarget) => {
      const convert = () =>
        convertParserResult(() => Promise.resolve(parsed), target);

      if (target.isUnsavedCheckDone) void convert();
      else checkUnsavedChanges(convert);
    },
    [checkUnsavedChanges, convertParserResult],
  );
};

export const useConvertModel = () => {
  const checkUnsavedChanges = useUnsavedChangesCheck();
  const userTracking = useUserTracking();
  const { openFile, isReady } = useFileOpen();
  const setDialogState = useSetAtom(dialogAtom);
  const canImportModel = useCanImportModel();
  const convertFile = useConvertFile();

  const pickAndConvert = useCallback(
    async ({ vendor, source }: { vendor: ConverterVendor; source: string }) => {
      const canImport = canImportModel(vendor);
      userTracking.capture({
        name: "convertModel.started",
        source,
        vendor,
        canImport,
      });

      if (!canImport) {
        setDialogState({ type: "featurePaywall", feature: "convertModel" });
        return;
      }

      const converter = getConverter(vendor);
      if (!converter) {
        setDialogState({ type: "invalidFilesError" });
        userTracking.capture({ name: "invalidFilesError.seen" });
        return;
      }

      if (!isReady) throw new Error("FS not ready");
      try {
        const file = await openFile({
          multiple: false,
          extensions: converter.extensions,
          description: converter.name,
        });

        if (!file) return;

        void convertFile(converter, vendor, file, source);
      } catch (error) {
        captureError(error as Error);
      }
    },
    [
      openFile,
      isReady,
      convertFile,
      setDialogState,
      userTracking,
      canImportModel,
    ],
  );

  return useCallback(
    ({
      vendor,
      source,
    }: {
      vendor: ConverterVendor;
      source: ConvertModelStarted["source"];
    }) => {
      checkUnsavedChanges(() => pickAndConvert({ vendor, source }));
    },
    [pickAndConvert, checkUnsavedChanges],
  );
};

const withSourceHydraulics = (
  settings: SimulationSettings,
  {
    patternTimeStep,
    simulationDuration,
    qualityTimeStep,
    ruleTimeStep,
    viscosity,
    trials,
    headError,
    flowChange,
    rqtol,
  }: NetworkData,
): SimulationSettings => {
  const timing = {
    ...settings.timing,
    ...(patternTimeStep === undefined
      ? {}
      : {
          patternTimestep: patternTimeStep,
          hydraulicTimestep: patternTimeStep,
          reportTimestep: patternTimeStep,
        }),
    ...(simulationDuration === undefined
      ? {}
      : { duration: simulationDuration }),
    ...(qualityTimeStep === undefined
      ? {}
      : { qualityTimestep: qualityTimeStep }),
    ...(ruleTimeStep === undefined ? {} : { ruleTimestep: ruleTimeStep }),
  };

  return {
    ...settings,
    ...(viscosity === undefined ? {} : { viscosity }),
    ...(trials === undefined ? {} : { trials }),
    ...(headError === undefined ? {} : { headError }),
    ...(flowChange === undefined ? {} : { flowChange }),
    ...(rqtol === undefined ? {} : { rqtol }),
    timing,
  };
};

const toUserScripts = (scripts: NetworkData["scripts"]): UserScript[] =>
  scripts.map(({ name, script }) => ({
    id: nanoid(),
    name,
    source: script,
    apiVersion: SCRIPT_API_VERSION,
    updatedAt: Date.now(),
  }));

const toCollections = (
  builtGroups: BuildModelResult["selectionSetGroups"],
  builtSets: BuildModelResult["selectionSets"],
): {
  selectionSetGroups: SelectionSetGroup[];
  selectionSets: SelectionSet[];
} => {
  const idByRef = new Map<string, SelectionSetGroupId>();
  const groupIdOf = (ref: string | undefined) =>
    ref === undefined ? null : (idByRef.get(ref) ?? null);

  const selectionSetGroups = builtGroups.map(({ ref, label, parentRef }) => {
    const group = newSelectionSetGroup(label, groupIdOf(parentRef));
    idByRef.set(ref, group.id);
    return group;
  });
  const selectionSets = builtSets.map(({ label, groupRef, assetIds }) =>
    newSelectionSet(
      label,
      USelection.fromIds(assetIds, []),
      groupIdOf(groupRef),
    ),
  );

  return { selectionSetGroups, selectionSets };
};
