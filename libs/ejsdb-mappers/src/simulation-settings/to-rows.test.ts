import { serializeSimulationSettings } from "./to-rows";
import { aSimulationSettings as defaultSimulationSettings } from "../__helpers__/simulation-settings";

describe("serializeSimulationSettings", () => {
  it("produces a JSON string that round-trips through JSON.parse", () => {
    const data = serializeSimulationSettings(defaultSimulationSettings);
    expect(JSON.parse(data)).toEqual(defaultSimulationSettings);
  });

  it("keeps the resistance tolerance when it is set", () => {
    const data = serializeSimulationSettings({
      ...defaultSimulationSettings,
      rqtol: 1e-6,
    });

    expect(JSON.parse(data)).toMatchObject({ rqtol: 1e-6 });
  });

  it("throws when a numeric field is NaN", () => {
    expect(() =>
      serializeSimulationSettings({
        ...defaultSimulationSettings,
        minimumPressure: NaN,
      }),
    ).toThrow(/Simulation settings: data does not match schema/);
  });

  it("throws when a numeric field is Infinity", () => {
    expect(() =>
      serializeSimulationSettings({
        ...defaultSimulationSettings,
        energyGlobalPrice: Infinity,
      }),
    ).toThrow(/Simulation settings: data does not match schema/);
  });
});
