import { describe, expect, it } from "vitest";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import type { DemandAdjustmentsData } from "@epanet-js/ejsdb";
import {
  buildDemandAdjustmentsData,
  serializeDemandAdjustments,
} from "@epanet-js/ejsdb-mappers";
import { api } from "@epanet-js/ejsdb/worker-api";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { exportDb } from "./export-db";
import { importProject } from "./import-project";
import { openProject } from "./open-project";
import { useInProcessDb } from "../__test-helpers__/in-process-db";

const MAX_DAY: DemandAdjustmentsData["adjustments"][number] = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
  byPattern: { "12": { factor: 2 }, constant: { factor: 0 } },
};

const storedDemandAdjustments = async () =>
  buildDemandAdjustmentsData(await api.getDemandAdjustments());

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

    expect(await storedDemandAdjustments()).toBeNull();
  });

  it("reads back what was written", async () => {
    await aProject();
    const demandAdjustments = { adjustments: [MAX_DAY], activeId: MAX_DAY.id };

    await api.setDemandAdjustments(
      serializeDemandAdjustments(demandAdjustments),
    );

    expect(await storedDemandAdjustments()).toEqual(demandAdjustments);
  });

  it("replaces the stored value on every write", async () => {
    await aProject();
    await api.setDemandAdjustments(
      serializeDemandAdjustments({
        adjustments: [MAX_DAY],
        activeId: MAX_DAY.id,
      }),
    );

    await api.setDemandAdjustments(
      serializeDemandAdjustments({ adjustments: [MAX_DAY], activeId: "base" }),
    );

    expect(await storedDemandAdjustments()).toEqual({
      adjustments: [MAX_DAY],
      activeId: "base",
    });
  });

  it("keeps them in the saved file", async () => {
    await aProject();
    const demandAdjustments = { adjustments: [MAX_DAY], activeId: MAX_DAY.id };
    await api.setDemandAdjustments(
      serializeDemandAdjustments(demandAdjustments),
    );
    const blob = await exportDb();

    const result = await openProject(new File([blob], "saved.epnt"));

    expect(result).toMatchObject({ status: "ok" });
    expect(await storedDemandAdjustments()).toEqual(demandAdjustments);
  });
});
