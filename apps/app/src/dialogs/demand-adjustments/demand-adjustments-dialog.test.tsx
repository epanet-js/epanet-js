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

const aProject = (): Store =>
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
      demandAdjustments: activeDemandAdjustment(MAX_DAY),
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

describe("DemandAdjustmentsDialog pattern rules paywall", () => {
  beforeEach(() => {
    permissionsRef.current = resolvePermissions("free", false, false, false);
  });

  it("opens the paywall instead of the pattern picker", async () => {
    const user = userEvent.setup();
    const store = aProject();
    renderDialog(store);

    await user.click(
      await screen.findByRole("button", {
        name: "Paid feature: Add pattern rule",
      }),
    );

    expect(store.get(dialogAtom)).toEqual({
      type: "featurePaywall",
      feature: "demandPatternRules",
    });
  });

  it("opens the paywall without asking, even with unsaved changes", async () => {
    const user = userEvent.setup();
    const store = aProject();
    renderDialog(store);
    await user.type(
      await screen.findByRole("textbox", {
        name: "Value for: Fallback factor",
      }),
      "3{Enter}",
    );

    await user.click(
      screen.getByRole("button", { name: "Paid feature: Add pattern rule" }),
    );

    expect(store.get(dialogAtom)).toEqual({
      type: "featurePaywall",
      feature: "demandPatternRules",
    });
  });

  it("keeps existing rules read-only and explains why", async () => {
    const user = userEvent.setup();
    const store = aProject();
    renderDialog(store);

    const cell = await residentialFactorCell();
    await user.dblClick(cell);

    expect(within(cell).queryByRole("textbox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove pattern rule" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Pattern rules are a paid feature."),
    ).toBeInTheDocument();
  });

  it("opens the paywall from the banner's upgrade button", async () => {
    const user = userEvent.setup();
    const store = aProject();
    renderDialog(store);

    await user.click(await screen.findByRole("button", { name: "Upgrade" }));

    expect(store.get(dialogAtom)).toEqual({
      type: "featurePaywall",
      feature: "demandPatternRules",
    });
  });

  it("offers a free trial in the banner when one is available", async () => {
    const store = aProject();
    renderDialog(store, aUser({ hasUsedTrial: false }));

    expect(
      await screen.findByRole("button", { name: "Start free trial" }),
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
