import {
  CONSTANT_PATTERN,
  type DemandAdjustment,
  LabelManager,
  type LabelType,
  type AssetId,
  type ModelFactories,
  type PatternId,
} from "@epanet-js/hydraulic-model";
import type { ChangeSet, EntityKind } from "@epanet-js/change-set";
import type { IdPool } from "@epanet-js/id-generator";
import type { SelectionSet } from "src/lib/collections";
import { USelection } from "src/selection";

type Identifiers = { pool: IdPool; labelType: LabelType | null };

const identifiersByEntity: Record<EntityKind, Identifiers | null> = {
  junction: { pool: "asset", labelType: "junction" },
  reservoir: { pool: "asset", labelType: "reservoir" },
  tank: { pool: "asset", labelType: "tank" },
  pipe: { pool: "asset", labelType: "pipe" },
  pump: { pool: "asset", labelType: "pump" },
  valve: { pool: "asset", labelType: "valve" },
  customerPoint: { pool: "customerPoint", labelType: "customerPoint" },
  pattern: { pool: "pattern", labelType: "pattern" },
  curve: { pool: "curve", labelType: "curve" },
  junctionDemand: null,
  customerDemand: null,
  allControls: null,
  customAttributesDefinition: null,
  pipeLibrary: null,
  rawControls: null,
  zone: { pool: "zone", labelType: "zone" },
};

export const observeIdentifiers = (
  factories: ModelFactories,
  changeSet: ChangeSet,
): void => {
  const counters = factories.labelCounters;

  for (const entry of changeSet.entries()) {
    const identifiers = identifiersByEntity[entry.entity];
    if (!identifiers) continue;
    const { pool, labelType } = identifiers;

    if (typeof entry.id === "number") {
      factories.idPools.forPool(pool).observe(entry.id);
    }

    if (!labelType) continue;
    const label = entry.get("after", "label");
    if (typeof label !== "string") continue;
    const index = LabelManager.generatedIndex(label, labelType);
    if (index !== null && index + 1 > (counters.get(labelType) ?? 0)) {
      counters.set(labelType, index + 1);
    }
  }
};

type SettingsReferences = {
  energyGlobalPatternId: PatternId | null;
  qualityTraceNodeId: AssetId | null;
};

const NO_SETTINGS_REFERENCES: SettingsReferences = {
  energyGlobalPatternId: null,
  qualityTraceNodeId: null,
};

export type References = {
  selectionSets?: readonly SelectionSet[];
  simulationSettings?: SettingsReferences;
  demandAdjustments?: readonly DemandAdjustment[];
};

export const observeReferencedIds = (
  factories: ModelFactories,
  {
    selectionSets = [],
    simulationSettings = NO_SETTINGS_REFERENCES,
    demandAdjustments = [],
  }: References,
): void => {
  const { idPools } = factories;
  const observeAll = (pool: IdPool, ids: Iterable<number>) => {
    const target = idPools.forPool(pool);
    for (const id of ids) target.observe(id);
  };

  for (const { selection } of selectionSets) {
    observeAll("asset", USelection.getAssetIds(selection));
    observeAll("customerPoint", USelection.getCustomerPointIds(selection));
    observeAll("zone", USelection.getZoneIds(selection));
  }
  const { energyGlobalPatternId, qualityTraceNodeId } = simulationSettings;
  if (energyGlobalPatternId !== null) {
    idPools.forPool("pattern").observe(energyGlobalPatternId);
  }
  if (qualityTraceNodeId !== null) {
    idPools.forPool("asset").observe(qualityTraceNodeId);
  }
  const patternPool = idPools.forPool("pattern");
  for (const adjustment of demandAdjustments) {
    for (const [key, rule] of Object.entries(adjustment.byPattern ?? {})) {
      if (key !== CONSTANT_PATTERN) patternPool.observe(Number(key));
      if (typeof rule?.swapTo === "number") patternPool.observe(rule.swapTo);
    }
  }
};
