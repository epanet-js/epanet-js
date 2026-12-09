import type { HydraulicModel } from "src/hydraulic-model";
import type { ProjectSettings } from "@epanet-js/project-settings";
import type {
  Bookmark,
  SelectionSet,
  SelectionSetGroup,
} from "src/lib/collections";
import type { UserScript } from "src/state/scripts";
import type { MapTheme } from "src/state/map-themes";
import type { SimulationSettings } from "src/simulation/simulation-settings";
import type { DemandAdjustments } from "@epanet-js/hydraulic-model";
import { getWorker, timed } from "@epanet-js/ejsdb";
import {
  assetsToRows,
  customerPointsToRows,
  patternsToRows,
  curvesToRows,
  serializeRawControls,
  serializeControls,
  serializePipeLibrary,
  junctionDemandsToRows,
  serializeProjectSettings,
  zonesToRows,
  serializeSimulationSettings,
  serializeDemandAdjustments,
} from "@epanet-js/ejsdb-mappers";
import { serializeSelectionSets } from "../mappers/selection-sets/to-rows";
import { serializeSelectionSetGroups } from "../mappers/selection-set-groups/to-rows";
import { serializeBookmarks } from "../mappers/bookmarks/to-rows";
import { serializeScripts } from "../mappers/scripts/to-rows";
import { serializeMapThemes } from "../mappers/map-themes/to-rows";

export type ImportProjectInput = {
  newDb?: boolean;
  projectSettings?: ProjectSettings;
  selectionSetGroups?: SelectionSetGroup[];
  selectionSets?: SelectionSet[];
  bookmarks?: Bookmark[];
  scripts?: UserScript[];
  mapThemes?: MapTheme[];
  activeMapThemeId?: string | null;
  hydraulicModel: HydraulicModel;
  simulationSettings: SimulationSettings;
  demandAdjustments?: DemandAdjustments;
};

export const importProject = async (
  input: ImportProjectInput,
): Promise<void> => {
  await timed("importProject", async () => {
    const projectSettings = input.projectSettings
      ? serializeProjectSettings(input.projectSettings)
      : null;
    const pipeLibrary =
      input.hydraulicModel.pipeMaterials.length > 0
        ? serializePipeLibrary(input.hydraulicModel.pipeMaterials)
        : null;
    const selectionSetGroups = input.selectionSetGroups
      ? serializeSelectionSetGroups(input.selectionSetGroups)
      : null;
    const selectionSets = input.selectionSets
      ? serializeSelectionSets(input.selectionSets)
      : null;
    const bookmarks = input.bookmarks
      ? serializeBookmarks(input.bookmarks)
      : null;
    const scripts = input.scripts ? serializeScripts(input.scripts) : null;
    const mapThemes = input.mapThemes
      ? serializeMapThemes(input.mapThemes)
      : null;
    const assets = assetsToRows(input.hydraulicModel.assets.values());

    const result = await getWorker().importProject({
      newDb: input.newDb ?? false,
      projectSettings,
      pipeLibrary,
      selectionSetGroups,
      selectionSets,
      bookmarks,
      scripts,
      mapThemes,
      activeMapThemeId: input.activeMapThemeId ?? null,
      assets,
      customerPoints: customerPointsToRows(
        input.hydraulicModel.customerPoints,
        input.hydraulicModel.demands.customerPoints,
      ),
      zones: zonesToRows(input.hydraulicModel.zones),
      patterns: patternsToRows(input.hydraulicModel.patterns),
      curves: curvesToRows(input.hydraulicModel.curves),
      rawControls: serializeRawControls(input.hydraulicModel.rawControls),
      controls: serializeControls(input.hydraulicModel.controls),
      simulationSettings: serializeSimulationSettings(input.simulationSettings),
      demandAdjustments: input.demandAdjustments
        ? serializeDemandAdjustments(input.demandAdjustments.adjustments)
        : null,
      activeDemandAdjustmentId: input.demandAdjustments?.activeId ?? null,
      junctionDemands: junctionDemandsToRows(
        input.hydraulicModel.demands.junctions,
      ),
    });
    if (result.status !== "ok") {
      throw new Error(`importProject storage error: ${result.errorDetails}`);
    }
  });
};
