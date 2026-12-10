import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustments,
  demandAdjustmentsFromMultiplier,
} from "@epanet-js/hydraulic-model";
import type { StoredBranch } from "@epanet-js/worktree";
import * as db from "src/lib/db";
import { getBranchStore } from "src/lib/branching";
import { handleError } from "src/infra/errors";
import { opfsUnavailableErrors } from "src/infra/storage";
import {
  defaultSimulationSettings,
  type SimulationSettings,
} from "src/simulation/simulation-settings";

type MainProject = {
  simulationSettings: SimulationSettings;
  demandAdjustments: DemandAdjustments | undefined;
};

export type DemandMultiplierConversion = MainProject & {
  loadBranch: (branchId: string) => Promise<StoredBranch>;
  hasConverted: () => boolean;
};

const store = async (write: () => Promise<void>): Promise<void> => {
  try {
    await write();
  } catch (error) {
    handleError(error, {
      as: "Open project: storing the multiplier demand adjustment failed",
      warn: opfsUnavailableErrors,
      onUnexpected: "capture",
    });
  }
};

const withoutMultiplier = (
  simulationSettings: SimulationSettings,
): SimulationSettings => ({ ...simulationSettings, globalDemandMultiplier: 1 });

const convertMain = async ({
  simulationSettings,
  demandAdjustments,
}: MainProject): Promise<MainProject | undefined> => {
  const converted = demandAdjustmentsFromMultiplier(
    simulationSettings.globalDemandMultiplier,
  );
  if (!converted) return undefined;

  const main = {
    simulationSettings: withoutMultiplier(simulationSettings),
    demandAdjustments: {
      adjustments: [
        ...(demandAdjustments?.adjustments ?? []),
        ...converted.adjustments,
      ],
      activeId: converted.activeId,
    },
  };
  await store(async () => {
    await db.setDemandAdjustments(
      db.serializeDemandAdjustments(main.demandAdjustments.adjustments),
    );
    await db.setActiveDemandAdjustmentId(main.demandAdjustments.activeId);
    await db.setAllSimulationSettings(
      db.serializeSimulationSettings(main.simulationSettings),
    );
  });
  return main;
};

const convertScenario = (
  stored: StoredBranch,
  mainMultiplier: number,
  main: DemandAdjustments | undefined,
): StoredBranch => {
  if (stored.simulationSettings === null) {
    return stored.activeDemandAdjustmentId === null && main
      ? { ...stored, activeDemandAdjustmentId: main.activeId }
      : stored;
  }

  const simulationSettings = db.buildSimulationSettingsData(
    stored.simulationSettings,
    defaultSimulationSettings,
  );
  const multiplier = simulationSettings.globalDemandMultiplier;
  const converted =
    multiplier === 1
      ? stored
      : {
          ...stored,
          simulationSettings: db.serializeSimulationSettings(
            withoutMultiplier(simulationSettings),
          ),
        };

  if (stored.demandAdjustments === null && multiplier !== mainMultiplier) {
    const { adjustments, activeId } = demandAdjustmentsFromMultiplier(
      multiplier,
    ) ?? { adjustments: [], activeId: BASE_DEMAND_ADJUSTMENT_ID };
    return {
      ...converted,
      demandAdjustments: db.serializeDemandAdjustments(adjustments),
      activeDemandAdjustmentId: activeId,
    };
  }
  const multiplierAdjustments = demandAdjustmentsFromMultiplier(multiplier);
  if (stored.demandAdjustments !== null && multiplierAdjustments) {
    return {
      ...converted,
      demandAdjustments: db.serializeDemandAdjustments([
        ...(db.buildDemandAdjustments(stored.demandAdjustments) ?? []),
        ...multiplierAdjustments.adjustments,
      ]),
      activeDemandAdjustmentId: multiplierAdjustments.activeId,
    };
  }
  if (stored.activeDemandAdjustmentId === null && main) {
    return { ...converted, activeDemandAdjustmentId: main.activeId };
  }
  return converted;
};

const recordConversion = async (
  branchId: string,
  stored: StoredBranch,
  converted: StoredBranch,
): Promise<void> => {
  const branchStore = getBranchStore();
  if (converted.simulationSettings !== stored.simulationSettings) {
    await branchStore.recordSimulationSettings(
      branchId,
      converted.simulationSettings!,
    );
  }
  if (converted.demandAdjustments !== stored.demandAdjustments) {
    await branchStore.recordDemandAdjustments(
      branchId,
      converted.demandAdjustments!,
    );
  }
  if (converted.activeDemandAdjustmentId !== stored.activeDemandAdjustmentId) {
    await branchStore.recordActiveDemandAdjustmentId(
      branchId,
      converted.activeDemandAdjustmentId!,
    );
  }
};

export const convertDemandMultipliers = async (
  project: MainProject,
): Promise<DemandMultiplierConversion> => {
  const mainMultiplier = project.simulationSettings.globalDemandMultiplier;
  const convertedMain = await convertMain(project);
  const main = convertedMain ?? project;
  let hasConverted = convertedMain !== undefined;

  const loadBranch = async (branchId: string): Promise<StoredBranch> => {
    const stored = await getBranchStore().loadBranch(branchId);
    const converted = convertScenario(
      stored,
      mainMultiplier,
      main.demandAdjustments,
    );
    if (converted === stored) return stored;

    hasConverted = true;
    await store(() => recordConversion(branchId, stored, converted));
    return converted;
  };

  return {
    ...main,
    loadBranch,
    hasConverted: () => hasConverted,
  };
};

export const withoutDemandMultiplierConversion = (
  project: MainProject,
): DemandMultiplierConversion => ({
  ...project,
  loadBranch: (branchId) => getBranchStore().loadBranch(branchId),
  hasConverted: () => false,
});
