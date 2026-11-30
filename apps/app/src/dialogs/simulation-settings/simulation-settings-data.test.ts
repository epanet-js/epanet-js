import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { presets } from "@epanet-js/project-settings";
import { buildInp } from "src/simulation/build-inp";
import {
  type SimulationSettings,
  defaultSimulationSettings,
} from "src/simulation/simulation-settings";
import {
  buildInitialValues,
  buildUpdatedSettings,
  hasChanges,
} from "./simulation-settings-data";

describe("simulation settings data", () => {
  it("saving without edits keeps the simulation options", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aPipe(IDS.P1, { startNodeId: IDS.J1, endNodeId: IDS.J2 })
      .build();
    const optionLines = (simulationSettings: SimulationSettings) => {
      const inp = buildInp(hydraulicModel, {
        units: presets.LPS.units,
        simulationSettings,
      });
      const start = inp.indexOf("[OPTIONS]");
      return inp.slice(start, inp.indexOf("\n\n", start)).split("\n");
    };
    const settings = defaultSimulationSettings;
    const values = buildInitialValues(settings);

    const before = optionLines(settings);
    const after = optionLines(buildUpdatedSettings(values, settings));

    expect(hasChanges(values, settings)).toBe(false);
    expect(before).not.toContainEqual(expect.stringMatching(/^Trials/));
    expect(after.filter((line) => !line.startsWith("Trials"))).toEqual(before);
    expect(after).toContain("Trials\t200");
  });
});
