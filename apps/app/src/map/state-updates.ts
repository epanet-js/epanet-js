import { withUnavailableColorRulesDropped } from "src/map/symbology/property-availability";
import { useAtomValue, useSetAtom } from "jotai";
import { type MutableRefObject, useMemo, useRef } from "react";
import { projectSettingsAtom } from "src/state/project-settings";
import type { EphemeralEditingState } from "src/state/drawing";
import {
  assetsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import {
  type StylesConfig,
  type MapState,
  nullMapState,
  mapStateDerivedAtom,
  mapEditionsTrackerAtom,
  mapLoadingAtom,
  mapBackendFallbackAtom,
} from "src/state/map";
import { appendSourceRebuildDurationAtom } from "src/state/performance";
import { gridPreviewAtom, showGridAtom } from "src/state/map-projection";
import { MapEngine } from "@epanet-js/map";
import { prepareIconsSprite, type IconImage } from "./icons";
import {
  buildEphemeralStateSource,
  buildHighlightsSource,
} from "./data-source";
import type { Highlight } from "src/state/highlights";
import mapboxgl from "mapbox-gl";
import { Grid } from "./grid";
import {
  useMapOperations,
  updateDeltaSource,
  mapOperations as geojsonMapOperations,
  type RawData,
  type DefaultsResolvers,
  type MapOperations,
} from "./map-operations";
import { buildBaseStyle, defineEmptySources, makeLayers } from "./build-style";
import {
  swapSatelliteMaxZoom,
  withSatelliteMaxZoom,
} from "./satellite-resolution";
import { gisDataAtom } from "src/state/gis-data";
import {
  gisLayerFill,
  gisLayerLine,
  gisLayerCircle,
  gisLayerLabel,
} from "./layers/gis-layer";
import { AssetId, AssetsMap, Pipe } from "src/hydraulic-model";
import { captureError, captureWarning } from "src/infra/error-tracking";
import { enrichError, errorName } from "src/infra/errors";
import { wasSuspendedSince } from "src/infra/tab-visibility";
import { withDebugInstrumentation } from "src/infra/with-instrumentation";
import { yieldToMain } from "src/infra/yield-to-main";
import { USelection } from "src/selection";
import { SymbologySpec } from "src/state/map-symbology";
import type { ZoneSymbology, NodeSizeConfig } from "src/map/symbology";
import { buildZoneColorExpression } from "src/map/layers/zones";

import { useTranslate } from "src/hooks/use-translate";
import { useTranslateUnit } from "src/hooks/use-translate-unit";
import { useRoughnessInferrer } from "src/hooks/use-roughness-inferrer";
import {
  CustomerPointsOverlay,
  buildCustomerPointsOverlay,
  buildCustomerPointsHighlightOverlay,
  applyCustomerPointsStyles,
  buildConnectCustomerPointsPreviewOverlay,
  buildMovingCustomerPointOverlay,
  updateCustomerPointsOverlayVisibility,
} from "./overlays/customer-points";
import {
  junctionFillColorExpression,
  junctionStrokeColorExpression,
  junctionCircleRadius,
  junctionLayerMinZoom,
} from "./layers/junctions";
import {
  pipeLinkColorExpression,
  pipeArrowColorExpression,
} from "./layers/pipes";

// An update cycle over this is flagged (debug builds only) — the
// withDebugInstrumentation warning fires only when isDebugOn.
const SLOW_UPDATE_WARN_MS = 1000;
const MAP_STATE_SYNC = "MAP_STATE:SYNC";
const MAP_STATE_SYNC_REPEATED = "MAP_STATE:SYNC_REPEATED";
const MAX_REPORTED_SYNC_ERRORS = 5;

// Editions above this many assets cost more to keep separate than to fold back in.
const MAX_CHANGES_BEFORE_MAP_SYNC = 500;

const sameSet = (a: Set<AssetId>, b: Set<AssetId>): boolean => {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
};

const detectChanges = (
  state: MapState,
  prev: MapState,
  map: MapEngine,
): {
  hasNewImport: boolean;
  hasNewEditions: boolean;
  hasExceededDeltaBudget: boolean;
  hasNewStyles: boolean;
  hasNewAssetsSelection: boolean;
  hasNewCustomerPointsSelection: boolean;
  hasNewZonesSelection: boolean;
  hasNewEphemeralState: boolean;
  hasEphemeralStateReset: boolean;
  hasEphemeralTargetsChanged: boolean;
  hasNewSimulation: boolean;
  hasNewSymbologyRules: boolean;
  hasNewCustomerPointsSymbology: boolean;
  hasNewDefaultColors: boolean;
  hasNewZoneSymbology: boolean;
  hasNewZoneFeatures: boolean;
  hasNewZoneColorAssignments: boolean;
  hasNewCustomerPoints: boolean;
  hasNewZoom: boolean;
  hasNewResults: boolean;
  hasNewMapOverlay: boolean;
  hasNewHighlights: boolean;
  hasNewNodeSize: boolean;
  hasNewSatelliteMaxZoom: boolean;
} => {
  return {
    hasNewImport: state.editionsTracker.id !== prev.editionsTracker.id,
    hasNewEditions:
      state.editionsTracker.getSeq() !== prev.editionsTracker.getSeq(),
    hasExceededDeltaBudget:
      state.editionsTracker.editedCount() > MAX_CHANGES_BEFORE_MAP_SYNC,
    hasNewStyles:
      !map.isStyleLoaded() ||
      state.stylesConfig !== prev.stylesConfig ||
      (!state.isOffline && prev.isOffline),
    hasNewAssetsSelection:
      USelection.getAssetIds(state.selection) !==
      USelection.getAssetIds(prev.selection),
    hasNewCustomerPointsSelection:
      USelection.getCustomerPointIds(state.selection) !==
      USelection.getCustomerPointIds(prev.selection),
    hasNewZonesSelection:
      USelection.getZoneIds(state.selection) !==
      USelection.getZoneIds(prev.selection),
    hasNewEphemeralState: state.ephemeralState !== prev.ephemeralState,
    hasEphemeralStateReset:
      prev.ephemeralState.type !== "none" &&
      state.ephemeralState.type === "none",
    hasEphemeralTargetsChanged: !sameSet(
      state.movedAssetIds,
      prev.movedAssetIds,
    ),
    hasNewSimulation:
      state.simulation !== prev.simulation ||
      state.simulationStep !== prev.simulationStep,
    hasNewSymbologyRules:
      state.symbology.node.colorRule !== prev.symbology.node.colorRule ||
      state.symbology.node.labelRule !== prev.symbology.node.labelRule ||
      state.symbology.link.colorRule !== prev.symbology.link.colorRule ||
      state.symbology.link.labelRule !== prev.symbology.link.labelRule,
    hasNewCustomerPointsSymbology:
      state.symbology.customerPoints !== prev.symbology.customerPoints,
    hasNewDefaultColors:
      state.symbology.node.defaults !== prev.symbology.node.defaults ||
      state.symbology.link.defaults !== prev.symbology.link.defaults,
    hasNewZoneSymbology: state.symbology.zone !== prev.symbology.zone,
    hasNewCustomerPoints: state.customerPoints !== prev.customerPoints,
    hasNewZoom: state.currentZoom !== prev.currentZoom,
    hasNewResults: state.resultsReader !== prev.resultsReader,
    hasNewMapOverlay: state.mapOverlayFeatures !== prev.mapOverlayFeatures,
    hasNewZoneFeatures: state.zoneFeatures !== prev.zoneFeatures,
    hasNewZoneColorAssignments:
      state.zoneColorAssignments !== prev.zoneColorAssignments,
    hasNewHighlights: state.highlights !== prev.highlights,
    hasNewNodeSize: state.nodeSize !== prev.nodeSize,
    hasNewSatelliteMaxZoom: state.satelliteMaxZoom !== prev.satelliteMaxZoom,
  };
};

const LARGE_SELECTION_SIZE = 500;

// Limit for a consolidation of the main source
const SELECTION_CONSOLIDATION_THRESHOLD = 1000;

const isHeavyUpdate = (
  changes: ReturnType<typeof detectChanges>,
  mapState: MapState,
): boolean => {
  const { assets, customerPoints } = USelection.countByKind(mapState.selection);
  const hasLargeSelection = assets + customerPoints > LARGE_SELECTION_SIZE;
  const hasNewSelection =
    changes.hasNewAssetsSelection || changes.hasNewCustomerPointsSelection;

  return (
    changes.hasExceededDeltaBudget ||
    changes.hasNewImport ||
    changes.hasNewEditions ||
    changes.hasNewStyles ||
    changes.hasNewSymbologyRules ||
    (changes.hasNewSimulation && mapState.simulation.status !== "running") ||
    changes.hasNewResults ||
    (hasNewSelection && hasLargeSelection)
  );
};

export const useMapStateUpdates = (map: MapEngine | null) => {
  const setEditionsTracker = useSetAtom(mapEditionsTrackerAtom);
  const storedMapState = useAtomValue(mapStateDerivedAtom);
  const mapState = useMemo(() => {
    const symbology = withUnavailableColorRulesDropped(
      storedMapState.symbology,
      storedMapState.simulation,
    );
    return symbology === storedMapState.symbology
      ? storedMapState
      : { ...storedMapState, symbology };
  }, [storedMapState]);
  const setMapLoading = useSetAtom(mapLoadingAtom);
  const appendSourceRebuildDuration = useSetAtom(
    appendSourceRebuildDurationAtom,
  );
  const assets = useAtomValue(assetsDerivedAtom);
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const inferRoughness = useRoughnessInferrer();
  const defaultsResolvers = useMemo<DefaultsResolvers>(
    () => ({
      pipe: {
        roughness: (asset) => inferRoughness(asset as Pipe),
        leakArea: 0,
      },
    }),
    [inferRoughness],
  );
  const { units, formatting } = useAtomValue(projectSettingsAtom);
  const gisData = useAtomValue(gisDataAtom);
  const isGridOn = useAtomValue(showGridAtom);
  const isGridPreview = useAtomValue(gridPreviewAtom);
  const hiddenInMainRef = useRef<Set<AssetId>>(new Set());
  // The icon sprite is static; prepare it once per map and reuse across style
  // rebuilds (the engine no longer prepares icons — the updater passes them in).
  const iconsRef = useRef<IconImage[] | null>(null);
  const appliedBaseStyleRef = useRef<mapboxgl.Style | null>(null);
  const pendingConsolidationFinalizeRef = useRef(false);
  const pendingDeltaCleanupRef = useRef(false);
  const consolidatedSelectionRef = useRef<Set<AssetId>>(new Set());
  const lastAppliedMapStateRef = useRef<MapState>(nullMapState);
  const appliedEngineRef = useRef(map);
  if (appliedEngineRef.current !== map) {
    appliedEngineRef.current = map;
    lastAppliedMapStateRef.current = nullMapState;
  }
  const freshMapStateRef = useRef<MapState>(mapState);
  freshMapStateRef.current = mapState;
  const appliedChangesRef = useRef<ReturnType<typeof detectChanges> | null>(
    null,
  );
  const syncMapStateRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const isRunningRef = useRef(false);
  const hasPendingRef = useRef(false);
  const settleRef = useRef<{ startedAt: number; measurable: boolean } | null>(
    null,
  );
  const customerPointsOverlayRef = useRef<CustomerPointsOverlay>([]);
  const ephemeralDeckLayersRef = useRef<CustomerPointsOverlay>([]);
  const gridRef = useRef<Grid | null>(null);
  const scaleControlRef = useRef<BoundScaleControl | null>(null);
  const translate = useTranslate();
  const translateUnit = useTranslateUnit();
  const selectedMapOperations = useMapOperations();
  const setMapBackendFallback = useSetAtom(mapBackendFallbackAtom);
  const hasFallenBackRef = useRef(false);
  const syncErrorsRef = useRef({ editionsId: "", count: 0 });
  // Switch to geojson engine if we need to fall back
  const mapOperationsRef = useRef<MapOperations>(selectedMapOperations);
  mapOperationsRef.current = hasFallenBackRef.current
    ? geojsonMapOperations
    : selectedMapOperations;

  const abandonSettle = () => {
    settleRef.current = null;
    setMapLoading(false);
  };

  const hasMapBeenRemoved = (): boolean => {
    if (!map || map.isAlive()) return false;

    lastAppliedMapStateRef.current = nullMapState;
    abandonSettle();
    return true;
  };

  syncMapStateRef.current = withDebugInstrumentation(
    async () => {
      if (!map || hasMapBeenRemoved()) return;
      appliedChangesRef.current = null;
      const mapOperations = mapOperationsRef.current;

      const previousMapState = lastAppliedMapStateRef.current;
      if (mapState === previousMapState) return;

      const changes = detectChanges(mapState, previousMapState, map);
      appliedChangesRef.current = changes;
      const {
        hasNewImport,
        hasNewStyles,
        hasNewEditions,
        hasExceededDeltaBudget,
        hasNewAssetsSelection,
        hasNewCustomerPointsSelection,
        hasNewZonesSelection,
        hasNewEphemeralState,
        hasEphemeralStateReset,
        hasEphemeralTargetsChanged,
        hasNewSymbologyRules,
        hasNewCustomerPointsSymbology,
        hasNewDefaultColors,
        hasNewZoneSymbology,
        hasNewZoneFeatures,
        hasNewZoneColorAssignments,
        hasNewSimulation,
        hasNewCustomerPoints,
        hasNewZoom,
        hasNewResults,
        hasNewMapOverlay,
        hasNewHighlights,
        hasNewNodeSize,
        hasNewSatelliteMaxZoom,
      } = changes;

      const selectedIds = new Set(USelection.getAssetIds(mapState.selection));
      const rawData: RawData = {
        assets,
        symbology: mapState.symbology,
        units,
        formatting,
        translateUnit,
        simulationResults: mapState.resultsReader,
        selectedIds,
        defaultsResolvers,
      };

      // The consolidated snapshot is built from the model as of this cycle's state, so the
      // sync point it commits is the seq read here — never the live one, which a transaction
      // landing mid-build would already have advanced.
      const consolidatedSeq = mapState.editionsTracker.getSeq();

      const resolveEditedSinceConsolidation = () =>
        mapState.editionsTracker.editedAssetIds();

      const commitSyncPoint = () => {
        setEditionsTracker((prev) => prev.consolidate(consolidatedSeq));
      };

      if (isHeavyUpdate(changes, mapState)) {
        setMapLoading(true);
        settleRef.current = {
          startedAt: performance.now(),
          measurable:
            (hasNewResults || hasNewSymbologyRules) && !document.hidden,
        };
      }

      let consolidated = false;

      if (hasNewStyles) {
        const applied = await applyStyles(
          map,
          mapState,
          mapOperations,
          translate,
          gisData,
          iconsRef.current,
        );
        if (hasMapBeenRemoved()) return;
        iconsRef.current = applied.iconSprites;
        appliedBaseStyleRef.current = applied.baseStyle;
      }

      if (
        hasNewSatelliteMaxZoom &&
        !hasNewStyles &&
        appliedBaseStyleRef.current
      ) {
        swapSatelliteMaxZoom(
          map,
          appliedBaseStyleRef.current,
          mapState.satelliteMaxZoom,
        );
      }

      if (hasNewImport || hasNewStyles) {
        updateGrid({
          map,
          isGridOn,
          isPreview: isGridPreview,
          lengthUnit: units.length === "ft" ? "ft" : "m",
          gridRef,
          scaleControlRef,
        });
      }

      if (hasNewDefaultColors && !hasNewStyles) {
        updateDefaultMapColors(
          map,
          mapState.symbology.node.defaults.color,
          mapState.symbology.link.defaults.color,
        );
      }

      if (hasNewZoneColorAssignments || hasNewStyles) {
        updateZoneColors(
          map,
          mapState.symbology.zone,
          mapState.zoneColorAssignments,
        );
      }

      if (hasNewZoneSymbology || hasNewStyles) {
        toggleZoneLayers(map, mapState.symbology.zone);
      }

      if (hasNewStyles || hasNewNodeSize || hasNewImport) {
        applyJunctionSize(map, mapState.nodeSize);
      }

      const consolidatedSelectedIds = consolidatedSelectionRef.current;
      const selectionDiff = new Set<AssetId>();
      for (const id of selectedIds) {
        if (!consolidatedSelectedIds.has(id)) selectionDiff.add(id); // additions
      }
      for (const id of consolidatedSelectedIds) {
        if (!selectedIds.has(id)) selectionDiff.add(id); // removals
      }
      const hasBigSelection =
        selectionDiff.size > SELECTION_CONSOLIDATION_THRESHOLD;

      const rebuildFamily =
        hasExceededDeltaBudget || hasNewImport || hasNewStyles;
      const propFamily =
        hasNewSymbologyRules ||
        (hasNewSimulation && mapState.simulation.status !== "running") ||
        hasNewResults ||
        hasBigSelection;
      const syncMain = rebuildFamily || propFamily;

      if (syncMain) {
        // Instrumentation lives on the caller (not the backend ops) so the backend impls
        // stay plain functions — a rebuild or a prop-reflect is one MAIN-sync span either way.
        await withDebugInstrumentation(
          async () => {
            if (rebuildFamily) {
              await mapOperations.rebuildDataSources(map, rawData);
              consolidated = true;
            } else {
              ({ consolidated } = await mapOperations.updateDataSources(
                map,
                rawData,
                {
                  symbology: hasNewSymbologyRules,
                  simulation:
                    (hasNewSimulation &&
                      mapState.simulation.status !== "running") ||
                    hasNewResults,
                  selection: hasBigSelection,
                },
              ));
            }
          },
          { name: "MAP_STATE:UPDATE_MAP_DATA", maxDurationMs: 10000 },
        )();
        if (hasMapBeenRemoved()) return;

        if (consolidated) {
          consolidatedSelectionRef.current = selectedIds;
          commitSyncPoint();
          hiddenInMainRef.current = new Set();
          pendingConsolidationFinalizeRef.current = true;
          pendingDeltaCleanupRef.current = true;
        }
      }

      const syncDelta =
        hasNewEditions || hasNewAssetsSelection || hasEphemeralTargetsChanged;
      if (!consolidated && (syncDelta || syncMain)) {
        const editedSinceConsolidation = resolveEditedSinceConsolidation();
        const liveSetIds = new Set(editedSinceConsolidation);
        for (const id of selectionDiff) liveSetIds.add(id);
        for (const id of mapState.movedAssetIds) liveSetIds.delete(id);

        const hiddenInMainIds = new Set(editedSinceConsolidation);
        for (const id of selectionDiff) {
          if (!selectedIds.has(id)) hiddenInMainIds.add(id);
        }

        await updateDeltaSource(map, rawData, liveSetIds);
        await mapOperations.syncSourceEdits(
          map,
          hiddenInMainIds,
          hiddenInMainRef.current,
        );
        if (hasMapBeenRemoved()) return;

        hiddenInMainRef.current = hiddenInMainIds;
        pendingDeltaCleanupRef.current = false;
      }

      const movingCustomerPointId =
        mapState.ephemeralState.type === "moveCustomerPoint" &&
        mapState.ephemeralState.moveActivated
          ? mapState.ephemeralState.customerPoint.id
          : null;
      const prevMovingCustomerPointId =
        previousMapState.ephemeralState.type === "moveCustomerPoint" &&
        previousMapState.ephemeralState.moveActivated
          ? previousMapState.ephemeralState.customerPoint.id
          : null;
      const customerPointExclusionChanged =
        movingCustomerPointId !== prevMovingCustomerPointId;

      const customerPointsSelectionToken = USelection.getCustomerPointIds(
        mapState.selection,
      );
      const selectedCustomerPointIds = new Set(customerPointsSelectionToken);

      if (
        hasNewImport ||
        hasNewEditions ||
        hasNewStyles ||
        hasNewCustomerPoints ||
        customerPointExclusionChanged
      ) {
        // updateCustomerPointsOverlay
        const excludedCustomerPointIds = movingCustomerPointId
          ? new Set([movingCustomerPointId])
          : undefined;

        customerPointsOverlayRef.current = buildCustomerPointsOverlay(
          hydraulicModel.customerPoints,
          assets,
          mapState.currentZoom,
          excludedCustomerPointIds,
          selectedCustomerPointIds,
          customerPointsSelectionToken,
        );
      }

      if (
        hasNewZoom ||
        hasNewCustomerPointsSelection ||
        hasNewCustomerPointsSymbology ||
        hasEphemeralStateReset
      ) {
        // Re-clone the overlay layers into fresh deck.gl instances to force the update.
        customerPointsOverlayRef.current =
          updateCustomerPointsOverlayVisibility(
            customerPointsOverlayRef.current,
            mapState.currentZoom,
          );

        ephemeralDeckLayersRef.current = updateCustomerPointsOverlayVisibility(
          ephemeralDeckLayersRef.current,
          mapState.currentZoom,
        );
      }

      if (hasNewEphemeralState) {
        // update customer points ephemeral state
        ephemeralDeckLayersRef.current = buildCustomerPointsEphemeralOverlay(
          mapState.ephemeralState,
          mapState.currentZoom,
        );
      }

      // Fold selection into the existing base overlay
      if (hasNewCustomerPointsSelection) {
        customerPointsOverlayRef.current = applyCustomerPointsStyles(
          customerPointsOverlayRef.current,
          selectedCustomerPointIds,
          customerPointsSelectionToken,
        );
      }

      if (hasNewEphemeralState) {
        // update assets ephemeral state
        mapOperations.updateEditionsVisibility(
          map,
          previousMapState.movedAssetIds,
          mapState.movedAssetIds,
          hiddenInMainRef.current,
        );
        updateEphemeralStateSource(map, mapState.ephemeralState, assets);
      }

      if (hasNewMapOverlay) {
        // update overlay state
        updateMapOverlaySource(map, mapState.mapOverlayFeatures);
      }

      if (hasNewZoneFeatures || hasNewStyles) {
        updateZonesSource(map, mapState.zoneFeatures);
      }

      if (hasNewZonesSelection || hasNewStyles) {
        updateSelectedZones(map, USelection.getZoneIds(mapState.selection));
      }

      const hasAssetHighlights = mapState.highlights.some(
        (h) => h.type === "asset",
      );
      if (hasNewHighlights || (hasAssetHighlights && hasNewEditions)) {
        updateHighlightsSource(map, mapState.highlights, assets);
      }

      if (
        (hasNewSymbologyRules && !hasNewStyles) ||
        hasNewAssetsSelection ||
        hasNewEditions
      ) {
        // update analysis layers visibility
        toggleAnalysisLayers(map, mapState.symbology);
      }

      if (
        hasNewStyles ||
        hasNewCustomerPointsSymbology ||
        hasNewZoom ||
        hasNewCustomerPointsSelection ||
        hasNewEphemeralState ||
        hasNewCustomerPoints ||
        hasNewEditions
      ) {
        // update customer points overlay visibility
        const shouldHideCustomerPointsOverlay =
          (mapState.ephemeralState.type === "moveAssets" &&
            mapState.ephemeralState.targetAssets.length > 0) ||
          (mapState.ephemeralState.type === "drawLink" &&
            mapState.ephemeralState.sourceLink);

        const isCustomerPointsVisible =
          mapState.symbology.customerPoints.visible;

        const combinedOverlay = [
          ...(shouldHideCustomerPointsOverlay || !isCustomerPointsVisible
            ? []
            : customerPointsOverlayRef.current),
          ...ephemeralDeckLayersRef.current,
        ];
        map.setOverlay(combinedOverlay);
      }

      lastAppliedMapStateRef.current = mapState;
    },
    {
      name: MAP_STATE_SYNC,
      maxDurationMs: SLOW_UPDATE_WARN_MS,
    },
  );

  const hasOutstandingHeavyUpdate = (): boolean =>
    !!map &&
    isHeavyUpdate(
      detectChanges(
        freshMapStateRef.current,
        lastAppliedMapStateRef.current,
        map,
      ),
      freshMapStateRef.current,
    );

  const onSettled = (settledCleanly: boolean) => {
    if (hasOutstandingHeavyUpdate()) {
      if (settleRef.current) settleRef.current.measurable = false;
      return;
    }

    if (hasMapBeenRemoved()) return;

    if (map && pendingConsolidationFinalizeRef.current) {
      mapOperationsRef.current.finalizeConsolidation(
        map,
        hiddenInMainRef.current,
        pendingDeltaCleanupRef.current,
      );
      pendingConsolidationFinalizeRef.current = false;
      pendingDeltaCleanupRef.current = false;
    }

    if (map && freshMapStateRef.current === lastAppliedMapStateRef.current) {
      map.flushSettleQueue();
    }

    const settle = settleRef.current;
    if (!settle) return;

    settleRef.current = null;
    setMapLoading(false);
    if (
      settle.measurable &&
      settledCleanly &&
      !wasSuspendedSince(settle.startedAt)
    ) {
      appendSourceRebuildDuration(performance.now() - settle.startedAt);
    }
  };

  const reportSyncError = (error: unknown) => {
    const editionsId = freshMapStateRef.current.editionsTracker.id;
    const syncErrors = syncErrorsRef.current;
    if (syncErrors.editionsId !== editionsId) {
      syncErrors.editionsId = editionsId;
      syncErrors.count = 0;
    }
    syncErrors.count++;
    if (syncErrors.count > MAX_REPORTED_SYNC_ERRORS + 1) return;

    const isRepeated = syncErrors.count > MAX_REPORTED_SYNC_ERRORS;
    captureError(
      enrichError(isRepeated ? MAP_STATE_SYNC_REPEATED : MAP_STATE_SYNC, error),
      { "Map Changes": { ...appliedChangesRef.current } },
    );
  };

  const queueUpdate = () => {
    if (isRunningRef.current) {
      hasPendingRef.current = true;
      return;
    }

    isRunningRef.current = true;
    // Avoid blocking the main thread
    setTimeout(async () => {
      let hasRetried = false;
      try {
        do {
          hasPendingRef.current = false;
          try {
            await syncMapStateRef.current();
            hasRetried = false;
          } catch (error) {
            if (errorName(error) === "MapBackendUnavailableError") {
              if (!hasFallenBackRef.current) {
                hasFallenBackRef.current = true;
                mapOperationsRef.current = geojsonMapOperations;
                captureWarning(
                  "Map backend unavailable; fell back to geojson",
                  error instanceof Error && error.cause ? error.cause : error,
                  { "Map Changes": { ...appliedChangesRef.current } },
                );
                setMapBackendFallback(true);
                // Force a full re-apply from a clean slate
                lastAppliedMapStateRef.current = nullMapState;
              }
              hasPendingRef.current = true;
            } else {
              reportSyncError(error);
              // Attempt to re-apply
              if (!hasRetried) {
                hasRetried = true;
                hasPendingRef.current = true;
              } else {
                abandonSettle();
              }
            }
          }
          // Yield to the main thread between coalesced applies
          if (hasPendingRef.current) await yieldToMain();
        } while (hasPendingRef.current);
      } finally {
        isRunningRef.current = false;
        map?.onNextIdle(onSettled);
      }
    }, 0);
  };

  if (map && mapState !== lastAppliedMapStateRef.current) {
    queueUpdate();
  }
};

const applyStyles = withDebugInstrumentation(
  async (
    map: MapEngine,
    mapState: MapState,
    mapOperations: MapOperations,
    translate: (key: string) => string,
    gisData: Map<string, import("geojson").FeatureCollection>,
    icons: IconImage[] | null,
  ): Promise<{ iconSprites: IconImage[]; baseStyle: mapboxgl.Style }> => {
    const baseStyle = await buildStyle(mapState, translate, gisData);
    await mapOperations.prepare?.();

    map.suspendOverlayStyleReactions();
    resetMapState(map);
    await mapOperations.applyStyle(
      map,
      withSatelliteMaxZoom(baseStyle, mapState.satelliteMaxZoom),
    );
    const iconSprites = icons ?? (await prepareIconsSprite());
    map.addIcons(iconSprites);
    map.resumeOverlayStyleReactions();
    toggleAnalysisLayers(map, mapState.symbology);
    return { iconSprites, baseStyle };
  },
  { name: "MAP_STATE:APPLY_STYLES", maxDurationMs: 1000 },
);

const buildStyle = async (
  mapState: MapState,
  translate: (key: string) => string,
  gisData: Map<string, import("geojson").FeatureCollection>,
): Promise<mapboxgl.Style> => {
  const style = await buildBaseStyle({
    layerConfigs: mapState.stylesConfig.layerConfigs,
    translate,
  });
  defineEmptySources(style);
  addGisLayersToStyle(style, mapState.stylesConfig, gisData);
  style.layers.push(
    ...makeLayers({
      symbology: mapState.stylesConfig.symbology,
      previewProperty: mapState.stylesConfig.previewProperty,
      nodeDefaults: mapState.symbology.node.defaults,
      linkDefaults: mapState.symbology.link.defaults,
    }),
  );
  return style;
};

const resetMapState = (map: MapEngine) => {
  map.removeSource("delta-features");
  map.removeSource("main-features");
};

const applyJunctionSize = (map: MapEngine, config: NodeSizeConfig) => {
  const sizeLayers = [
    "main-features-junctions",
    "delta-features-junctions",
    "ephemeral-junction-highlight",
    "highlights-marker",
    "selected-junctions",
  ];
  const radius = junctionCircleRadius(config);
  for (const layerId of sizeLayers) {
    if (!map.map.getLayer(layerId)) continue;
    map.setLayerPaintRule(layerId, "circle-radius", radius);
  }

  const visibilityLayers = [
    "main-features-junctions",
    "delta-features-junctions",
    "selected-junctions",
  ];
  const minzoom = junctionLayerMinZoom(config);
  for (const layerId of visibilityLayers) {
    if (!map.map.getLayer(layerId)) continue;
    map.setLayerMinZoom(layerId, minzoom);
  }
};

const toggleAnalysisLayers = (map: MapEngine, symbology: SymbologySpec) => {
  const arrowProperties = ["flow", "velocity", "unitHeadloss"];
  const showArrows =
    symbology.link.colorRule &&
    arrowProperties.includes(symbology.link.colorRule.property);
  if (!showArrows) {
    map.hideLayers(["main-features-pipe-arrows", "delta-features-pipe-arrows"]);
  } else {
    map.showLayers(["main-features-pipe-arrows", "delta-features-pipe-arrows"]);
  }
};

function addGisLayersToStyle(
  style: mapboxgl.Style,
  stylesConfig: StylesConfig,
  gisData: Map<string, import("geojson").FeatureCollection>,
) {
  const orderedLayers = [...stylesConfig.layerConfigs.values()].reverse();
  for (const layerConfig of orderedLayers) {
    if (layerConfig.type !== "GEOJSON") continue;
    const layerId = layerConfig.id;
    const data = gisData.get(layerId);
    if (!data) continue;

    const sourceId = `gis-${layerId}`;
    style.sources[sourceId] = { type: "geojson", data };

    style.layers.push(
      gisLayerFill(
        sourceId,
        layerConfig.color,
        layerConfig.opacity,
        layerConfig.visibility,
      ),
      gisLayerLine(
        sourceId,
        layerConfig.color,
        layerConfig.lineWidth,
        layerConfig.opacity,
        layerConfig.visibility,
      ),
      gisLayerCircle(
        sourceId,
        layerConfig.color,
        layerConfig.lineWidth,
        layerConfig.opacity,
        layerConfig.visibility,
      ),
      gisLayerLabel(
        sourceId,
        layerConfig.color,
        layerConfig.opacity,
        layerConfig.labelVisibility,
        layerConfig.labelProperty,
      ),
    );
  }
}

const updateDefaultMapColors = (
  map: MapEngine,
  nodeColor: string,
  linkColor: string,
) => {
  for (const layerId of [
    "main-features-junctions",
    "delta-features-junctions",
  ] as const) {
    map.setLayerPaintRule(
      layerId,
      "circle-color",
      junctionFillColorExpression(nodeColor),
    );
    map.setLayerPaintRule(
      layerId,
      "circle-stroke-color",
      junctionStrokeColorExpression(nodeColor),
    );
  }

  for (const layerId of [
    "main-features-pipes",
    "delta-features-pipes",
  ] as const) {
    map.setLayerPaintRule(
      layerId,
      "line-color",
      pipeLinkColorExpression(linkColor),
    );
  }

  for (const layerId of [
    "main-features-pipe-arrows",
    "delta-features-pipe-arrows",
  ] as const) {
    map.setLayerPaintRule(
      layerId,
      "icon-color",
      pipeArrowColorExpression(linkColor),
    );
  }
};

const updateEphemeralStateSource = withDebugInstrumentation(
  (
    map: MapEngine,
    ephemeralState: EphemeralEditingState,
    assets: AssetsMap,
  ): void => {
    const features = buildEphemeralStateSource(ephemeralState, assets);
    map.setSource("ephemeral", features);
  },
  {
    name: "MAP_STATE:UPDATE_EPHEMERAL_STATE_SOURCE",
    maxDurationMs: 100,
  },
);

const updateMapOverlaySource = (
  map: MapEngine,
  features: GeoJSON.Feature[],
): void => {
  map.setSource(
    "map-overlay",
    features as unknown as import("src/types").Feature[],
  );
};

const updateZoneColors = (
  map: MapEngine,
  zone: ZoneSymbology,
  zoneColorAssignments: Record<number, string>,
) => {
  let fillColor: mapboxgl.Expression | string = zone.defaults.color;

  if (zone.colorRule === "label") {
    fillColor = buildZoneColorExpression(
      zoneColorAssignments,
      zone.defaults.color,
    );
  }

  map.setLayerPaintRule(
    "zones-fill",
    "fill-color",
    fillColor as unknown as mapboxgl.Expression,
  );

  const outlineColor = zone.defaults.color;
  map.setLayerPaintRule(
    "zones-outline",
    "line-color",
    outlineColor as unknown as mapboxgl.Expression,
  );
};

const updateSelectedZones = (map: MapEngine, zoneIds: readonly number[]) => {
  const filter: mapboxgl.Expression = [
    "in",
    ["get", "id"],
    ["literal", [...zoneIds]],
  ];
  map.setLayerFilter("zones-selected-fill", filter);
  map.setLayerFilter("zones-selected-outline", filter);
};

const ZONE_LAYERS = [
  "zones-fill",
  "zones-selected-fill",
  "zones-outline",
  "zones-selected-outline",
  "zones-labels",
] as const;

const toggleZoneLayers = (
  map: MapEngine,
  zone: { visible: boolean; labelRule: string | null },
) => {
  if (!zone.visible) {
    map.hideLayers([...ZONE_LAYERS]);
    return;
  }

  map.showLayers([
    "zones-fill",
    "zones-selected-fill",
    "zones-outline",
    "zones-selected-outline",
  ]);

  if (zone.labelRule) {
    map.showLayers(["zones-labels"]);
  } else {
    map.hideLayers(["zones-labels"]);
  }
};

const updateZonesSource = (
  map: MapEngine,
  features: GeoJSON.Feature[],
): void => {
  map.setSource("zones", features as unknown as import("src/types").Feature[]);
};

const updateHighlightsSource = withDebugInstrumentation(
  (map: MapEngine, highlights: Highlight[], assets: AssetsMap): void => {
    const features = buildHighlightsSource(highlights, assets);
    map.setSource("highlights", features);
  },
  { name: "MAP_STATE:UPDATE_HIGHLIGHTS_SOURCE" },
);

const buildCustomerPointsEphemeralOverlay = (
  ephemeralState: EphemeralEditingState,
  zoom: number,
): CustomerPointsOverlay => {
  if (ephemeralState.type === "customerPointsHighlight") {
    return buildCustomerPointsHighlightOverlay(
      ephemeralState.customerPoints,
      zoom,
    );
  } else if (ephemeralState.type === "connectCustomerPoints") {
    return buildConnectCustomerPointsPreviewOverlay(
      ephemeralState.customerPoints,
      ephemeralState.snapPoints,
      zoom,
      "highlight",
    );
  } else if (ephemeralState.type === "moveCustomerPoint") {
    return buildMovingCustomerPointOverlay(ephemeralState, zoom);
  }
  return [];
};

type BoundScaleControl = {
  control: mapboxgl.ScaleControl;
  map: mapboxgl.Map;
};

function updateGrid({
  map,
  isGridOn,
  isPreview,
  lengthUnit,
  gridRef,
  scaleControlRef,
}: {
  map: MapEngine;
  isGridOn: boolean;
  isPreview: boolean;
  lengthUnit: "ft" | "m";
  gridRef: MutableRefObject<Grid | null>;
  scaleControlRef: MutableRefObject<BoundScaleControl | null>;
}) {
  if (gridRef.current && !gridRef.current.isBoundTo(map.map)) {
    gridRef.current.detach();
    gridRef.current = null;
  }

  if (isGridOn && !gridRef.current) {
    gridRef.current = new Grid(map.map, lengthUnit);
    gridRef.current.attach();
  } else if (isGridOn && gridRef.current) {
    gridRef.current.setLengthUnit(lengthUnit);
    gridRef.current.forceUpdate();
  } else if (!isGridOn && gridRef.current) {
    gridRef.current.detach();
    gridRef.current = null;
  }

  if (scaleControlRef.current && scaleControlRef.current.map !== map.map) {
    scaleControlRef.current = null;
  }

  if (isGridOn && !isPreview) {
    const scaleUnit = lengthUnit === "ft" ? "imperial" : "metric";
    if (scaleControlRef.current) {
      map.map.removeControl(scaleControlRef.current.control);
    }
    const control = new mapboxgl.ScaleControl({ unit: scaleUnit });
    map.map.addControl(control, "bottom-left");
    scaleControlRef.current = { control, map: map.map };
  } else if (scaleControlRef.current) {
    map.map.removeControl(scaleControlRef.current.control);
    scaleControlRef.current = null;
  }
}
