import { describe, expect, it } from "vitest";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import type { DemandAdjustment } from "@epanet-js/hydraulic-model";
import {
  buildDemandAdjustments,
  serializeDemandAdjustments,
} from "@epanet-js/ejsdb-mappers";
import { api } from "@epanet-js/ejsdb/worker-api";
import { serializeProjectSettings } from "src/lib/db";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { exportDb } from "./export-db";
import { importProject } from "./import-project";
import { openProject } from "./open-project";
import { useInProcessDb } from "../__test-helpers__/in-process-db";

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
  byPattern: { 12: { factor: 2 }, constant: { factor: 0 } },
};

const storedDemandAdjustments = async () =>
  buildDemandAdjustments(await api.getDemandAdjustments());

const aProject = () =>
  importProject({
    newDb: true,
    hydraulicModel: HydraulicModelBuilder.with()
      .aJunction(1, { label: "J1" })
      .build(),
    projectSettings: defaultProjectSettings,
    simulationSettings: defaultSimulationSettings,
  });

describe("demand adjustments storage", () => {
  useInProcessDb();

  it("has nothing stored in a new project", async () => {
    await aProject();

    expect(await storedDemandAdjustments()).toBeUndefined();
  });

  it("reads back what was written", async () => {
    await aProject();

    await api.setDemandAdjustments(serializeDemandAdjustments([MAX_DAY]));

    expect(await storedDemandAdjustments()).toEqual([MAX_DAY]);
  });

  it("keeps pattern swaps through the saved file", async () => {
    const swapping: DemandAdjustment = {
      ...MAX_DAY,
      byPattern: {
        12: { factor: 2, swapTo: 7 },
        7: { swapTo: "constant" },
        constant: { swapTo: 12 },
      },
    };
    await aProject();
    await api.setDemandAdjustments(serializeDemandAdjustments([swapping]));
    const blob = await exportDb();

    const result = await openProject(new File([blob], "saved.epnt"));

    expect(result).toMatchObject({ status: "ok" });
    expect(await storedDemandAdjustments()).toEqual([swapping]);
  });

  it("replaces the stored value on every write", async () => {
    await aProject();
    await api.setDemandAdjustments(serializeDemandAdjustments([MAX_DAY]));

    await api.setDemandAdjustments(serializeDemandAdjustments([]));

    expect(await storedDemandAdjustments()).toEqual([]);
  });

  it("has no active adjustment stored in a new project", async () => {
    await aProject();

    expect(await api.getActiveDemandAdjustmentId()).toBeNull();
  });

  it("stores the active adjustment apart from the definitions", async () => {
    await aProject();
    await api.setDemandAdjustments(serializeDemandAdjustments([MAX_DAY]));

    await api.setActiveDemandAdjustmentId(MAX_DAY.id);

    expect(await api.getActiveDemandAdjustmentId()).toEqual(MAX_DAY.id);
    expect(await storedDemandAdjustments()).toEqual([MAX_DAY]);
  });

  it("keeps the active adjustment when the project settings are saved", async () => {
    await aProject();
    await api.setActiveDemandAdjustmentId(MAX_DAY.id);

    await api.saveProjectSettings(
      serializeProjectSettings(defaultProjectSettings),
    );

    expect(await api.getActiveDemandAdjustmentId()).toEqual(MAX_DAY.id);
  });

  it("keeps them in the saved file", async () => {
    await aProject();
    await api.setDemandAdjustments(serializeDemandAdjustments([MAX_DAY]));
    await api.setActiveDemandAdjustmentId(MAX_DAY.id);
    const blob = await exportDb();

    const result = await openProject(new File([blob], "saved.epnt"));

    expect(result).toMatchObject({ status: "ok" });
    expect(await storedDemandAdjustments()).toEqual([MAX_DAY]);
    expect(await api.getActiveDemandAdjustmentId()).toEqual(MAX_DAY.id);
  });

  it("keeps them when the model is rewritten in place", async () => {
    await aProject();
    await api.setDemandAdjustments(serializeDemandAdjustments([MAX_DAY]));
    await api.setActiveDemandAdjustmentId(MAX_DAY.id);

    await importProject({
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(1, { label: "J1" })
        .aJunction(2, { label: "J2" })
        .build(),
      simulationSettings: defaultSimulationSettings,
    });

    expect(await storedDemandAdjustments()).toEqual([MAX_DAY]);
    expect(await api.getActiveDemandAdjustmentId()).toEqual(MAX_DAY.id);
  });

  it("writes what a whole project is imported with", async () => {
    const maxDay = { ...MAX_DAY, byPattern: { 12: { factor: 2 } } };

    await importProject({
      newDb: true,
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
      projectSettings: defaultProjectSettings,
      simulationSettings: defaultSimulationSettings,
      demandAdjustments: { adjustments: [maxDay], activeId: MAX_DAY.id },
    });

    expect(await storedDemandAdjustments()).toEqual([maxDay]);
    expect(await api.getActiveDemandAdjustmentId()).toEqual(MAX_DAY.id);
  });
});
