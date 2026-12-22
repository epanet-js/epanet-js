import { atom, type SetStateAction } from "jotai";
import { atomWithStorage } from "jotai/utils";

export type Side = "left" | "right";

export const OTHER_SIDE: Record<Side, Side> = {
  left: "right",
  right: "left",
};

/**
 * The separation between the map and the pane, which can
 * be controlled by dragging the resizer
 */
export const MIN_SPLITS = {
  left: 150,
  right: 260,
} as const;
export const MAX_SPLIT = 640;

export interface Splits {
  layout: PanelLayout;
  bottom: number | string;
  bottomOpen: boolean;
  vertical: number | string;
  verticalOpen: boolean;
  rightOpen: boolean;
  right: number;
  leftOpen: boolean;
  left: number;
}

export type PanelLayout = "AUTO" | "FLOATING" | "VERTICAL";

export const defaultSplits: Splits = {
  layout: "AUTO",
  bottom: 300,
  bottomOpen: false,
  vertical: 300,
  verticalOpen: true,
  rightOpen: true,
  right: 320,
  leftOpen: false,
  left: 300,
};
export const MIN_MAP_WIDTH = 80;
export const ACTIVITY_BAR_WIDTH = 40;

const SIDES: Side[] = ["left", "right"];

export const sidePanelSpace = (windowWidth: number) =>
  windowWidth - MIN_MAP_WIDTH - ACTIVITY_BAR_WIDTH;

export const fitSidePanels = (splits: Splits, windowWidth: number): Splits => {
  const space = sidePanelSpace(windowWidth);
  const openSides = SIDES.filter((side) => splits[`${side}Open`]);
  if (openSides.length === 0) return splits;

  const widthAt = (side: Side, level: number) =>
    Math.min(
      splits[side],
      Math.max(MIN_SPLITS[side], defaultSplits[side] + level),
    );
  const totalAt = (level: number) =>
    openSides.reduce((total, side) => total + widthAt(side, level), 0);

  if (totalAt(Infinity) <= space) return splits;

  let low = Math.min(
    ...openSides.map((side) => MIN_SPLITS[side] - defaultSplits[side]),
  );
  let high = Math.max(
    ...openSides.map((side) => splits[side] - defaultSplits[side]),
  );
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (totalAt(mid) <= space) low = mid;
    else high = mid - 1;
  }

  const fitted = { ...splits };
  for (const side of openSides) fitted[side] = widthAt(side, low);
  return fitted;
};

export const isNarrowViewportAtom = atom(false);

export const SIDE_PANELS_MIN_WINDOW_WIDTH = 640;

export const showsSidePanels = () =>
  typeof window !== "undefined" &&
  window.innerWidth >= SIDE_PANELS_MIN_WINDOW_WIDTH;

const storedSplitsAtom = atom<Splits>(defaultSplits);

export const splitsAtom = atom(
  (get) => get(storedSplitsAtom),
  (get, set, update: SetStateAction<Splits>) => {
    const current = get(storedSplitsAtom);
    const next = typeof update === "function" ? update(current) : update;
    set(
      storedSplitsAtom,
      showsSidePanels() ? fitSidePanels(next, window.innerWidth) : next,
    );
  },
);

export type MultiAssetPanelCollapse = {
  junction: boolean;
  pipe: boolean;
  pump: boolean;
  valve: boolean;
  reservoir: boolean;
  tank: boolean;
  customerPoint: boolean;
  zone: boolean;
};

const DEFAULT_MULTI_ASSET_PANEL_COLLAPSE: MultiAssetPanelCollapse = {
  junction: true,
  pipe: true,
  pump: true,
  valve: true,
  reservoir: true,
  tank: true,
  customerPoint: true,
  zone: true,
};

const storedMultiAssetPanelCollapseAtom = atomWithStorage<
  Partial<MultiAssetPanelCollapse>
>("multiAssetPanelCollapse", DEFAULT_MULTI_ASSET_PANEL_COLLAPSE);

export const multiAssetPanelCollapseAtom = atom<
  MultiAssetPanelCollapse,
  [
    | MultiAssetPanelCollapse
    | ((prev: MultiAssetPanelCollapse) => MultiAssetPanelCollapse),
  ],
  void
>(
  (get) => ({
    ...DEFAULT_MULTI_ASSET_PANEL_COLLAPSE,
    ...get(storedMultiAssetPanelCollapseAtom),
  }),
  (get, set, next) => {
    const current: MultiAssetPanelCollapse = {
      ...DEFAULT_MULTI_ASSET_PANEL_COLLAPSE,
      ...get(storedMultiAssetPanelCollapseAtom),
    };
    set(
      storedMultiAssetPanelCollapseAtom,
      typeof next === "function" ? next(current) : next,
    );
  },
);

export type AssetPanelSectionExpanded = {
  connections: boolean;
  activeTopology: boolean;
  modelAttributes: boolean;
  leakage: boolean;
  customAttributes: boolean;
  controls: boolean;
  demands: boolean;
  quality: boolean;
  simulationResults: boolean;
  energy: boolean;
  energyResults: boolean;
};

export const assetPanelSectionsExpandedAtom =
  atomWithStorage<AssetPanelSectionExpanded>("assetPanelSectionsCollapse", {
    connections: true,
    activeTopology: true,
    modelAttributes: true,
    leakage: true,
    customAttributes: true,
    controls: true,
    demands: true,
    quality: true,
    simulationResults: true,
    energy: false,
    energyResults: false,
  });

export type MapStylingPanelSectionExpanded = {
  nodeSymbology: boolean;
  linkSymbology: boolean;
  customerPoints: boolean;
  zoneSymbology: boolean;
  elevations: boolean;
  layers: boolean;
  basemap: boolean;
  projection: boolean;
};

export const mapStylingPanelSectionsExpandedAtom =
  atomWithStorage<MapStylingPanelSectionExpanded>(
    "mapStylingPanelSectionsCollapse",
    {
      nodeSymbology: true,
      linkSymbology: true,
      customerPoints: true,
      zoneSymbology: true,
      elevations: true,
      layers: true,
      basemap: true,
      projection: true,
    },
  );
