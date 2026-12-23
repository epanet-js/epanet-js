import type {
  CustomAttributeData,
  ZoneData,
  JunctionData,
  NetworkData,
  PipeData,
  PumpData,
  ReservoirData,
  TankData,
  ValveData,
} from "../../network-data";
import { type Proj4Projection } from "@epanet-js/projections";
import { Asset, AssetsMap } from "@epanet-js/hydraulic-model";

export const webMercator: Proj4Projection = {
  type: "proj4",
  id: "EPSG:3857",
  name: "WGS 84 / Pseudo-Mercator",
  code: "EPSG:3857",
};

export const aCatalogue = () => new Map([[webMercator.id, webMercator]]);

export const aPipe = (data: Partial<PipeData> & { ref: string }): PipeData => ({
  startNodeRef: "1",
  endNodeRef: "2",
  ...data,
});

export const aPump = (data: Partial<PumpData> & { ref: string }): PumpData => ({
  startNodeRef: "1",
  endNodeRef: "2",
  ...data,
});

export const aValve = (
  data: Partial<ValveData> & { ref: string; kind: ValveData["kind"] },
): ValveData => ({
  startNodeRef: "1",
  endNodeRef: "2",
  ...data,
});

export const aReservoir = (
  data: Partial<ReservoirData> & { ref: string },
): ReservoirData => ({
  coordinates: [10, 20],
  ...data,
});

export const aTank = (data: Partial<TankData> & { ref: string }): TankData => ({
  coordinates: [10, 20],
  ...data,
});

export const aJunction = (
  data: Partial<JunctionData> & { ref: string },
): JunctionData => ({
  coordinates: [10, 20],
  ...data,
});

export const anAttribute = (
  data: Partial<CustomAttributeData> = {},
): CustomAttributeData => ({
  ref: "7",
  name: "MATERIAL",
  type: "text",
  ...data,
});

export const aZone = (data: Partial<ZoneData> = {}): ZoneData => ({
  ref: "3",
  polygons: [
    [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 0],
      ],
    ],
  ],
  ...data,
});

export const aNetwork = (data: Partial<NetworkData> = {}): NetworkData => ({
  junctions: [],
  reservoirs: [],
  tanks: [],
  pipes: [],
  pumps: [],
  valves: [],
  curves: [],
  patterns: [],
  controls: [],
  rules: [],
  customAttributes: [],
  zones: [],
  selectionSetGroups: [],
  selectionSets: [],
  customerPoints: [],
  scripts: [],
  units: {},
  crs: { type: "unknown" },
  ...data,
});

export const getByLabel = (
  assets: AssetsMap,
  label: string,
): Asset | undefined =>
  [...assets.values()].find((asset) => asset.label === label);
