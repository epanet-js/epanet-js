import type { FileIntegrity } from "@epanet-js/ejsdb-tag";
import type { AssetRows } from "./schema/assets";
import type {
  AssetPatchRows,
  CustomerPointPatchRow,
  CurvePatchRow,
  PatternPatchRow,
  ZonePatchRow,
} from "./schema/patches";
import type {
  CustomerPointRow,
  CustomerPointDemandRow,
  CustomerPointsData,
} from "./schema/customer-points";
import type { JunctionDemandRow } from "./schema/junction-demands";
import type { PatternRow } from "./schema/patterns";
import type { CurveRow } from "./schema/curves";
import type { ZoneRow } from "./schema/zones";
import type {
  SelectionSetGroupRow,
  SelectionSetRow,
} from "./schema/collections";
import type { ScriptRow } from "./schema/scripts";
import type { MapThemeRow } from "./schema/map-themes";

export type NewDbResult =
  | { status: "ok" }
  | { status: "storage-error"; errorDetails: string };

export type OpenDbResult =
  | {
      status: "ok";
      fileVersion: number;
      appVersion: number;
      integrity: FileIntegrity;
      label: string | null;
    }
  | {
      status: "migrated";
      fileVersion: number;
      appVersion: number;
      integrity: FileIntegrity;
      label: string | null;
    }
  | {
      status: "too-new";
      fileVersion: number;
      appVersion: number;
      integrity: FileIntegrity;
    }
  | { status: "corrupt"; errorDetails: string; integrity: FileIntegrity }
  | { status: "internal"; errorDetails: string }
  | {
      status: "migration-failed";
      errorDetails: string;
      fileVersion: number;
      appVersion: number;
      integrity: FileIntegrity;
    };

export type CustomerPointDemandUpdate = {
  customerPointId: number;
  demands: CustomerPointDemandRow[];
};

export type JunctionDemandUpdate = {
  junctionId: number;
  demands: JunctionDemandRow[];
};

export type CustomAttributeValueUpdate = {
  id: number;
  delta: string;
};

export type AssetCustomAttributeUpdates = {
  junctions: CustomAttributeValueUpdate[];
  reservoirs: CustomAttributeValueUpdate[];
  tanks: CustomAttributeValueUpdate[];
  pipes: CustomAttributeValueUpdate[];
  pumps: CustomAttributeValueUpdate[];
  valves: CustomAttributeValueUpdate[];
};

export const emptyAssetCustomAttributeUpdates =
  (): AssetCustomAttributeUpdates => ({
    junctions: [],
    reservoirs: [],
    tanks: [],
    pipes: [],
    pumps: [],
    valves: [],
  });

export type IdPoolMaxima = {
  asset: number;
  customerPoint: number;
  pattern: number;
  curve: number;
  zone: number;
};

export type ImportProjectPayload = {
  newDb: boolean;
  projectSettings: string | null;
  pipeLibrary: string | null;
  zones: ZoneRow[];
  selectionSetGroups: SelectionSetGroupRow[] | null;
  selectionSets: SelectionSetRow[] | null;
  bookmarks: string | null;
  scripts: ScriptRow[] | null;
  mapThemes: MapThemeRow[] | null;
  activeMapThemeId: string | null;
  assets: AssetRows;
  customerPoints: CustomerPointsData;
  patterns: PatternRow[];
  curves: CurveRow[];
  rawControls: string;
  controls: string;
  simulationSettings: string;
  demandAdjustments: string | null;
  activeDemandAdjustmentId: string | null;
  junctionDemands: JunctionDemandRow[];
};

export type WriteBatch = {
  assetDeleteIds: number[];
  assetUpserts: AssetRows;
  assetPatches: AssetPatchRows;
  customerPointDeleteIds: number[];
  customerPointUpserts: CustomerPointRow[];
  customerPointPatches: CustomerPointPatchRow[];
  customerPointDemandUpdates: CustomerPointDemandUpdate[];
  junctionDemandUpdates: JunctionDemandUpdate[];
  patternsReplacement: PatternRow[] | null;
  curvesReplacement: CurveRow[] | null;
  curveDeleteIds: number[];
  curveUpserts: CurveRow[];
  curvePatches: CurvePatchRow[];
  patternDeleteIds: number[];
  patternUpserts: PatternRow[];
  patternPatches: PatternPatchRow[];
  zoneDeleteIds: number[];
  zoneUpserts: ZoneRow[];
  zonePatches: ZonePatchRow[];
  pipeLibraryReplacement: string | null;
  rawControlsReplacement: string | null;
  controlsReplacement: string | null;
  customAttributesDefinition: string | null;
  customAttributeValues: AssetCustomAttributeUpdates;
  customerPointCustomAttributeValues: CustomAttributeValueUpdate[];
  zoneCustomAttributeValues: CustomAttributeValueUpdate[];
};

export const isEmptyWriteBatch = (payload: WriteBatch): boolean =>
  payload.assetDeleteIds.length === 0 &&
  payload.assetUpserts.junctions.length === 0 &&
  payload.assetUpserts.reservoirs.length === 0 &&
  payload.assetUpserts.tanks.length === 0 &&
  payload.assetUpserts.pipes.length === 0 &&
  payload.assetUpserts.pumps.length === 0 &&
  payload.assetUpserts.valves.length === 0 &&
  payload.assetPatches.junctions.length === 0 &&
  payload.assetPatches.reservoirs.length === 0 &&
  payload.assetPatches.tanks.length === 0 &&
  payload.assetPatches.pipes.length === 0 &&
  payload.assetPatches.pumps.length === 0 &&
  payload.assetPatches.valves.length === 0 &&
  payload.customerPointDeleteIds.length === 0 &&
  payload.customerPointUpserts.length === 0 &&
  payload.customerPointPatches.length === 0 &&
  payload.customerPointDemandUpdates.length === 0 &&
  payload.junctionDemandUpdates.length === 0 &&
  payload.patternsReplacement === null &&
  payload.curvesReplacement === null &&
  payload.curveDeleteIds.length === 0 &&
  payload.curveUpserts.length === 0 &&
  payload.curvePatches.length === 0 &&
  payload.patternDeleteIds.length === 0 &&
  payload.patternUpserts.length === 0 &&
  payload.patternPatches.length === 0 &&
  payload.zoneDeleteIds.length === 0 &&
  payload.zoneUpserts.length === 0 &&
  payload.zonePatches.length === 0 &&
  payload.pipeLibraryReplacement === null &&
  payload.rawControlsReplacement === null &&
  payload.controlsReplacement === null &&
  payload.customAttributesDefinition === null &&
  payload.customAttributeValues.junctions.length === 0 &&
  payload.customAttributeValues.reservoirs.length === 0 &&
  payload.customAttributeValues.tanks.length === 0 &&
  payload.customAttributeValues.pipes.length === 0 &&
  payload.customAttributeValues.pumps.length === 0 &&
  payload.customAttributeValues.valves.length === 0 &&
  payload.customerPointCustomAttributeValues.length === 0 &&
  payload.zoneCustomAttributeValues.length === 0;

export const emptyWriteBatch = (): WriteBatch => ({
  assetDeleteIds: [],
  assetUpserts: {
    junctions: [],
    reservoirs: [],
    tanks: [],
    pipes: [],
    pumps: [],
    valves: [],
  },
  assetPatches: {
    junctions: [],
    reservoirs: [],
    tanks: [],
    pipes: [],
    pumps: [],
    valves: [],
  },
  customerPointDeleteIds: [],
  customerPointUpserts: [],
  customerPointPatches: [],
  customerPointDemandUpdates: [],
  junctionDemandUpdates: [],
  patternsReplacement: null,
  curvesReplacement: null,
  curveDeleteIds: [],
  curveUpserts: [],
  curvePatches: [],
  patternDeleteIds: [],
  patternUpserts: [],
  patternPatches: [],
  zoneDeleteIds: [],
  zoneUpserts: [],
  zonePatches: [],
  pipeLibraryReplacement: null,
  rawControlsReplacement: null,
  controlsReplacement: null,
  customAttributesDefinition: null,
  customAttributeValues: emptyAssetCustomAttributeUpdates(),
  customerPointCustomAttributeValues: [],
  zoneCustomAttributeValues: [],
});
