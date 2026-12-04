import { describe, expect, it } from "vitest";
import {
  type SimulationFinished,
  initialSimulationState,
  isSimulationOutdated,
} from "./simulation";

const finished = (
  versions: Partial<
    Pick<
      SimulationFinished,
      "modelVersion" | "settingsVersion" | "demandAdjustmentVersion"
    >
  > = {},
): SimulationFinished => ({
  status: "success",
  report: "",
  modelVersion: "model-1",
  settingsVersion: "settings-1",
  demandAdjustmentVersion: "max-day-1",
  ...versions,
});

const current = {
  modelVersion: "model-1",
  settingsVersion: "settings-1",
  demandAdjustmentVersion: "max-day-1",
};

describe("isSimulationOutdated", () => {
  it("is not outdated before any run", () => {
    expect(isSimulationOutdated(initialSimulationState, current)).toBe(false);
  });

  it("is not outdated when every input matches the run", () => {
    expect(isSimulationOutdated(finished(), current)).toBe(false);
  });

  it("is outdated when the model changed", () => {
    expect(
      isSimulationOutdated(finished(), { ...current, modelVersion: "model-2" }),
    ).toBe(true);
  });

  it("is outdated when the simulation settings changed", () => {
    expect(
      isSimulationOutdated(finished(), {
        ...current,
        settingsVersion: "settings-2",
      }),
    ).toBe(true);
  });

  it("is outdated when another demand adjustment version is active", () => {
    expect(
      isSimulationOutdated(finished(), {
        ...current,
        demandAdjustmentVersion: "min-night-1",
      }),
    ).toBe(true);
  });

  it("is outdated when switching between Base and an adjustment", () => {
    expect(
      isSimulationOutdated(finished(), {
        ...current,
        demandAdjustmentVersion: undefined,
      }),
    ).toBe(true);
    expect(
      isSimulationOutdated(
        finished({ demandAdjustmentVersion: undefined }),
        current,
      ),
    ).toBe(true);
  });

  it("is not outdated when both the run and now are under Base", () => {
    expect(
      isSimulationOutdated(finished({ demandAdjustmentVersion: undefined }), {
        ...current,
        demandAdjustmentVersion: undefined,
      }),
    ).toBe(false);
  });
});
