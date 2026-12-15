import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider as JotaiProvider } from "jotai";
import { TooltipProvider } from "@epanet-js/ui-kit";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
} from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { setBranchesState } from "src/__helpers__/branches";
import { stubUserTracking } from "src/__helpers__/user-tracking";
import { demandAdjustmentsDerivedAtom } from "src/state/derived-branch-state";
import {
  initialPlaybackState,
  simulationPlaybackAtom,
} from "src/state/simulation-playback";
import type { Store } from "src/state";
import { DemandAdjustmentSwitcher } from "./demand-adjustment-switcher";

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
};

const MIN_NIGHT: DemandAdjustment = {
  id: "min-night",
  version: "min-night-v1",
  label: "Min night",
  defaultFactor: 0.4,
};

const aStoreOnBase = (): Store =>
  setBranchesState({
    main: {
      model: HydraulicModelBuilder.with().aJunction(1).build(),
      demandAdjustments: {
        adjustments: [MAX_DAY, MIN_NIGHT],
        activeId: BASE_DEMAND_ADJUSTMENT_ID,
      },
    },
  });

const renderSwitcher = (store: Store) =>
  render(
    <JotaiProvider store={store}>
      <TooltipProvider>
        <DemandAdjustmentSwitcher />
      </TooltipProvider>
    </JotaiProvider>,
  );

const trigger = () => screen.getByRole("button", { name: /Base|Max day/ });

describe("DemandAdjustmentSwitcher", () => {
  beforeEach(() => {
    stubUserTracking();
  });

  it("lists Base and every demand adjustment", async () => {
    const user = userEvent.setup();
    renderSwitcher(aStoreOnBase());

    await user.click(trigger());

    expect(
      screen
        .getAllByRole("menuitem")
        .map((item) => item.textContent)
        .slice(0, 3),
    ).toEqual(["Base", "Max day", "Min night"]);
  });

  it("makes the picked adjustment the active one", async () => {
    const user = userEvent.setup();
    const store = aStoreOnBase();
    renderSwitcher(store);

    await user.click(trigger());
    await user.click(screen.getByRole("menuitem", { name: "Max day" }));

    await waitFor(() =>
      expect(store.get(demandAdjustmentsDerivedAtom).activeId).toEqual(
        MAX_DAY.id,
      ),
    );
    expect(trigger()).toHaveTextContent("Max day");
  });

  it("cannot switch while a simulation is playing", () => {
    const store = aStoreOnBase();
    store.set(simulationPlaybackAtom, {
      ...initialPlaybackState,
      playingAtSpeedMs: 500,
    });
    renderSwitcher(store);

    expect(trigger()).toBeDisabled();
  });
});
