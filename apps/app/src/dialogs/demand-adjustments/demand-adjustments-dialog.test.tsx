import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider as JotaiProvider } from "jotai";
import { TooltipProvider } from "@epanet-js/ui-kit";
import type { DemandAdjustment } from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { Store } from "src/state";
import { dialogAtom } from "src/state/dialog";
import { PersistenceContext } from "src/lib/persistence/context";
import { Persistence } from "src/lib/persistence/persistence";
import {
  type Permissions,
  resolvePermissions,
} from "src/hooks/use-permissions";
import {
  activeDemandAdjustment,
  setBranchesState,
} from "src/__helpers__/branches";
import { AuthMockProvider, aUser } from "src/__helpers__/auth-mock";
import type { User } from "src/auth-types";
import { DemandAdjustmentsDialog } from "./demand-adjustments-dialog";

const permissionsRef: { current: Permissions } = {
  current: resolvePermissions("pro", false, false, false),
};

vi.mock("src/hooks/use-auth", async () => {
  const { useAuthMock } = await vi.importActual<
    typeof import("src/__helpers__/auth-mock")
  >("src/__helpers__/auth-mock");
  return { useAuth: useAuthMock };
});

vi.mock("src/hooks/use-permissions", async () => {
  const actual = await vi.importActual<
    typeof import("src/hooks/use-permissions")
  >("src/hooks/use-permissions");
  return {
    ...actual,
    usePermissions: () => permissionsRef.current,
  };
});

const IDS = { J1: 1, RESIDENTIAL: 100, INDUSTRIAL: 101 };

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  byPattern: { [IDS.RESIDENTIAL]: { factor: 2 } },
};

const aProject = (adjustment: DemandAdjustment = MAX_DAY): Store =>
  setBranchesState({
    main: {
      model: HydraulicModelBuilder.with()
        .aDemandPattern(IDS.RESIDENTIAL, "RESIDENTIAL", [1])
        .aDemandPattern(IDS.INDUSTRIAL, "INDUSTRIAL", [1])
        .aJunction(IDS.J1)
        .aJunctionDemand(IDS.J1, [
          { baseDemand: 10, patternId: IDS.RESIDENTIAL },
          { baseDemand: 5, patternId: IDS.INDUSTRIAL },
        ])
        .build(),
      demandAdjustments: activeDemandAdjustment(adjustment),
    },
  });

const renderDialog = (
  store: Store,
  user: User = aUser({ hasUsedTrial: true }),
) => {
  store.set(dialogAtom, { type: "demandAdjustments" });
  return render(
    <JotaiProvider store={store}>
      <AuthMockProvider user={user}>
        <PersistenceContext.Provider value={new Persistence(store)}>
          <TooltipProvider>
            <DemandAdjustmentsDialog />
          </TooltipProvider>
        </PersistenceContext.Provider>
      </AuthMockProvider>
    </JotaiProvider>,
  );
};

const residentialFactorCell = async () => {
  const row = (await screen.findByText("RESIDENTIAL")).closest(
    "[role=row]",
  ) as HTMLElement;
  return within(row).getAllByRole("gridcell")[2];
};

const showPaywall = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole("button", { name: "Add pattern rule" }));

describe("DemandAdjustmentsDialog pattern rules paywall", () => {
  beforeEach(() => {
    permissionsRef.current = resolvePermissions("free", false, false, false);
  });

  it("shows the paywall instead of the pattern picker", async () => {
    const user = userEvent.setup();
    renderDialog(aProject());
    const addButton = await screen.findByRole("button", {
      name: "Add pattern rule",
    });
    expect(
      screen.queryByText("Pattern rules are a paid feature."),
    ).not.toBeInTheDocument();

    await user.click(addButton);

    expect(
      screen.getByText("Pattern rules are a paid feature."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("opens the upgrade dialog without asking, even with unsaved changes", async () => {
    const user = userEvent.setup();
    const store = aProject();
    renderDialog(store);
    await user.type(
      await screen.findByRole("textbox", {
        name: "Value for: Fallback factor",
      }),
      "3{Enter}",
    );

    await showPaywall(user);
    await user.click(screen.getByRole("button", { name: "Upgrade" }));

    expect(store.get(dialogAtom)).toEqual({
      type: "upgrade",
      feature: "demandPatternRules",
    });
  });

  it("shows example pattern rules when the adjustment has none", async () => {
    const user = userEvent.setup();
    renderDialog(aProject({ ...MAX_DAY, byPattern: {} }));

    await showPaywall(user);

    expect(
      screen.getByRole("img", { name: "Example of pattern rules" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Scale each demand pattern by its own factor/),
    ).toBeInTheDocument();
  });

  it("leaves out the example once the adjustment has rules", async () => {
    const user = userEvent.setup();
    renderDialog(aProject());

    await showPaywall(user);

    expect(
      screen.queryByRole("img", { name: "Example of pattern rules" }),
    ).not.toBeInTheDocument();
  });

  it("keeps existing rules read-only", async () => {
    const user = userEvent.setup();
    renderDialog(aProject());

    const cell = await residentialFactorCell();
    await user.dblClick(cell);

    expect(within(cell).queryByRole("textbox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove pattern rule" }),
    ).not.toBeInTheDocument();
  });

  it("offers a free trial in the paywall when one is available", async () => {
    const user = userEvent.setup();
    renderDialog(aProject(), aUser({ hasUsedTrial: false }));

    await showPaywall(user);

    expect(
      screen.getByRole("button", { name: "Start free trial" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Upgrade" }),
    ).not.toBeInTheDocument();
  });

  it("lets a paid account edit rules", async () => {
    permissionsRef.current = resolvePermissions("pro", false, false, false);
    const user = userEvent.setup();
    const store = aProject();
    renderDialog(store);

    const cell = await residentialFactorCell();
    await user.dblClick(cell);

    expect(within(cell).getByRole("textbox")).toBeInTheDocument();
    expect(
      screen.queryByText("Pattern rules are a paid feature."),
    ).not.toBeInTheDocument();
  });
});
