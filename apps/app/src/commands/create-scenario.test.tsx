import { renderHook } from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import type { DemandAdjustment } from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { Store } from "src/state";
import {
  simulationDerivedAtom,
  simulationSettingsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import { stubFeatureOn } from "src/__helpers__/feature-flags";
import {
  activeDemandAdjustment,
  setBranchesState,
} from "src/__helpers__/branches";
import { useCreateScenario } from "./create-scenario";

const runSimulation = vi.fn();

vi.mock("./run-simulation", () => ({
  useRunSimulation: () => runSimulation,
}));

vi.mock("src/hooks/use-scenario-operations", () => ({
  useScenarioOperations: () => ({
    createNewScenario: vi.fn(),
    scenariosAvailable: true,
  }),
}));

vi.mock("src/hooks/use-permissions", () => ({
  usePermissions: () => ({ canUseScenarios: true }),
}));

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
};

const storeAfterARunWith = (
  demandAdjustmentVersion: string | undefined,
): Store => {
  const store = setBranchesState({
    main: {
      model: HydraulicModelBuilder.with().aJunction(1).build(),
      demandAdjustments: activeDemandAdjustment(MAX_DAY),
    },
  });
  store.set(simulationDerivedAtom, {
    status: "success",
    report: "",
    modelVersion: store.get(stagingModelDerivedAtom).version,
    settingsVersion: store.get(simulationSettingsDerivedAtom).version,
    demandAdjustmentVersion,
  });
  return store;
};

const createFirstScenario = (store: Store) =>
  renderHook(() => useCreateScenario(), {
    wrapper: ({ children }) => (
      <JotaiProvider store={store}>{children}</JotaiProvider>
    ),
  }).result.current({ source: "test" });

describe("useCreateScenario", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
    runSimulation.mockClear();
  });

  it("runs the simulation first when it ran under another demand adjustment", () => {
    const store = storeAfterARunWith(undefined);

    createFirstScenario(store);

    expect(runSimulation).toHaveBeenCalled();
  });

  it("does not run the simulation again when it ran under the active adjustment", () => {
    const store = storeAfterARunWith(MAX_DAY.version);

    createFirstScenario(store);

    expect(runSimulation).not.toHaveBeenCalled();
  });
});
