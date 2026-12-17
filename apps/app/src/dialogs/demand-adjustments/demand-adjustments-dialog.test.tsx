import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider as JotaiProvider } from "jotai";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@epanet-js/ui-kit";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
} from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { AuthMockProvider, aUser } from "src/__helpers__/auth-mock";
import { setBranchesState } from "src/__helpers__/branches";
import { stubFeatureOn } from "src/__helpers__/feature-flags";
import { stubUserTracking } from "src/__helpers__/user-tracking";
import { Persistence } from "src/lib/persistence/persistence";
import { PersistenceContext } from "src/lib/persistence/context";
import { demandAdjustmentsDerivedAtom } from "src/state/derived-branch-state";
import type { Store } from "src/state";
import { DemandAdjustmentsDialog } from "./demand-adjustments-dialog";

const IDS = { J1: 1, J2: 2, RESIDENTIAL: 1, INDUSTRIAL: 2 } as const;

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
};

const aStoreWithMaxDayActive = (): Store =>
  setBranchesState({
    main: {
      model: HydraulicModelBuilder.with()
        .aDemandPattern(IDS.RESIDENTIAL, "RESIDENTIAL", [1])
        .aDemandPattern(IDS.INDUSTRIAL, "INDUSTRIAL", [1])
        .aJunction(IDS.J1)
        .aJunctionDemand(IDS.J1, [
          { baseDemand: 10, patternId: IDS.RESIDENTIAL },
        ])
        .aJunction(IDS.J2)
        .aJunctionDemand(IDS.J2, [{ baseDemand: 4, patternId: IDS.INDUSTRIAL }])
        .build(),
      demandAdjustments: { adjustments: [MAX_DAY], activeId: MAX_DAY.id },
    },
  });

const renderDialog = (store: Store) =>
  render(
    <AuthMockProvider user={aUser({ plan: "pro" })} isSignedIn={true}>
      <QueryClientProvider client={new QueryClient()}>
        <JotaiProvider store={store}>
          <PersistenceContext.Provider value={new Persistence(store)}>
            <TooltipProvider>
              <DemandAdjustmentsDialog />
            </TooltipProvider>
          </PersistenceContext.Provider>
        </JotaiProvider>
      </QueryClientProvider>
    </AuthMockProvider>,
  );

const setupUser = () => userEvent.setup({ pointerEventsCheck: 0 });

const itemActions = async (
  user: ReturnType<typeof setupUser>,
  label: string,
) => {
  const item = screen.getByText(label).closest("[data-item-id]") as HTMLElement;
  await user.click(within(item).getByRole("button", { name: "More actions" }));
};

const save = (user: ReturnType<typeof setupUser>) =>
  user.click(screen.getByRole("button", { name: "Save" }));

const storedOf = (store: Store) => store.get(demandAdjustmentsDerivedAtom);

describe("DemandAdjustmentsDialog", () => {
  beforeEach(() => {
    stubUserTracking();
  });

  it("creates a demand adjustment", async () => {
    const user = setupUser();
    const store = aStoreWithMaxDayActive();
    renderDialog(store);

    await user.click(
      screen.getByRole("button", { name: "Add demand adjustment" }),
    );
    await user.type(
      screen.getByLabelText("Value for: Demand adjustment name"),
      "Min night{Enter}",
    );
    await save(user);

    await waitFor(() =>
      expect(storedOf(store).adjustments.map((a) => a.label)).toEqual([
        "Max day",
        "Min night",
      ]),
    );
  });

  it("keeps a renamed active adjustment active", async () => {
    const user = setupUser();
    const store = aStoreWithMaxDayActive();
    renderDialog(store);

    await itemActions(user, "Max day");
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByDisplayValue("Max day");
    await user.clear(input);
    await user.type(input, "Peak day{Enter}");
    await save(user);

    await waitFor(() =>
      expect(storedOf(store).adjustments[0].label).toEqual("Peak day"),
    );
    expect(storedOf(store).activeId).toEqual(MAX_DAY.id);
  });

  it("falls back to Base when the active adjustment is deleted", async () => {
    const user = setupUser();
    const store = aStoreWithMaxDayActive();
    renderDialog(store);

    await itemActions(user, "Max day");
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await save(user);

    await waitFor(() =>
      expect(storedOf(store).activeId).toEqual(BASE_DEMAND_ADJUSTMENT_ID),
    );
    expect(storedOf(store).adjustments).toEqual([]);
  });

  it("adds a row for every used pattern at once", async () => {
    const user = setupUser();
    renderDialog(aStoreWithMaxDayActive());

    await user.click(
      await screen.findByRole("button", { name: "Add pattern rule" }),
    );
    await user.click(screen.getByText("Add all used patterns"));

    const grid = screen.getByRole("grid");
    expect(within(grid).getByText("INDUSTRIAL")).toBeInTheDocument();
    expect(within(grid).getByText("RESIDENTIAL")).toBeInTheDocument();
  });

  it("moves on with Tab after editing a factor", async () => {
    const user = setupUser();
    renderDialog(aStoreWithMaxDayActive());

    await user.click(
      await screen.findByRole("button", { name: "Add pattern rule" }),
    );
    await user.click(screen.getByText("Add all used patterns"));
    await user.keyboard("2");
    await user.tab();
    await user.keyboard("3");
    await user.tab();

    const grid = screen.getByRole("grid");
    expect(grid).toContainElement(document.activeElement as HTMLElement);
  });

  it("keeps a negative factor", async () => {
    const user = setupUser();
    const store = aStoreWithMaxDayActive();
    renderDialog(store);

    await user.click(
      await screen.findByRole("button", { name: "Add pattern rule" }),
    );
    await user.click(screen.getByText("RESIDENTIAL"));
    await user.keyboard("-2{Enter}");
    await save(user);

    await waitFor(() =>
      expect(storedOf(store).adjustments[0].byPattern).toEqual({
        [IDS.RESIDENTIAL]: { factor: -2 },
      }),
    );
  });

  it("swaps a pattern for another one", async () => {
    stubFeatureOn("FLAG_DEMAND_PATTERN_SWAP");
    const user = setupUser();
    const store = aStoreWithMaxDayActive();
    renderDialog(store);

    await user.click(
      await screen.findByRole("button", { name: "Add pattern rule" }),
    );
    await user.click(screen.getByText("RESIDENTIAL"));
    await user.click(
      within(screen.getByRole("grid")).getByRole("button", {
        name: "No change",
      }),
    );
    await user.click(screen.getByRole("option", { name: "INDUSTRIAL" }));
    await save(user);

    await waitFor(() =>
      expect(storedOf(store).adjustments[0].byPattern).toEqual({
        [IDS.RESIDENTIAL]: { swapTo: IDS.INDUSTRIAL },
      }),
    );
  });

  it("does not let a rule swap to its own pattern", async () => {
    stubFeatureOn("FLAG_DEMAND_PATTERN_SWAP");
    const user = setupUser();
    renderDialog(aStoreWithMaxDayActive());

    await user.click(
      await screen.findByRole("button", { name: "Add pattern rule" }),
    );
    await user.click(screen.getByText("RESIDENTIAL"));
    await user.click(
      within(screen.getByRole("grid")).getByRole("button", {
        name: "No change",
      }),
    );

    expect(screen.getByRole("option", { name: "RESIDENTIAL" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});
