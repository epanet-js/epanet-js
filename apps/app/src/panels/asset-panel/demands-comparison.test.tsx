import { render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Provider as JotaiProvider } from "jotai";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@epanet-js/ui-kit";
import type { Demand, DemandAdjustment } from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { HydraulicModel } from "src/hydraulic-model";
import type { PropertyComparison } from "src/hooks/use-asset-comparison";
import type { Store } from "src/state";
import { selectionAtom } from "src/state/selection";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { PersistenceContext } from "src/lib/persistence/context";
import { Persistence } from "src/lib/persistence/persistence";
import { USelection } from "src/selection";
import { resolvePermissions } from "src/hooks/use-permissions";
import { stubFeatureOff, stubFeatureOn } from "src/__helpers__/feature-flags";
import {
  SCENARIO_NAME,
  activeDemandAdjustment,
  setBranchesState,
} from "src/__helpers__/branches";
import FeatureEditor from "../feature-editor";
import {
  useResolvedDemandComparison,
  useDemandsReference,
} from "./demands-editor";

vi.mock("src/hooks/use-permissions", async () => {
  const actual = await vi.importActual<
    typeof import("src/hooks/use-permissions")
  >("src/hooks/use-permissions");
  return {
    ...actual,
    usePermissions: () => resolvePermissions("pro", false, false, false),
  };
});

const J1 = 1;
const RESIDENTIAL = 1;
const INDUSTRIAL = 2;

const MIN_NIGHT: DemandAdjustment = {
  id: "min-night",
  version: "min-night-v1",
  label: "Min night",
  defaultFactor: 0.5,
};

const unchanged = { hasChanged: false };
const averageChanged: PropertyComparison<number> = {
  hasChanged: true,
  baseValue: 10,
};
const differsFrom = (mainDemands: Demand[]): PropertyComparison<Demand[]> => ({
  hasChanged: true,
  baseValue: mainDemands,
});

describe("useDemandsReference", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  it("refers to all of Main's rows with Main's adjustment when they differ", () => {
    const mainModel = aModel([
      { baseDemand: 10, patternId: RESIDENTIAL },
      { baseDemand: 4 },
    ]);
    const resolvedMainDemands = [
      { baseDemand: 5, patternId: RESIDENTIAL },
      { baseDemand: 2 },
    ];
    const store = setBranchesState({
      main: {
        model: mainModel,
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
      scenario: { model: aModel([{ baseDemand: 12 }]) },
    });

    const reference = renderReference(store, {
      demands: [{ baseDemand: 12 }],
      demandAdjustment: MIN_NIGHT,
      mainComparison: differsFrom(resolvedMainDemands),
    });

    expect(reference).toEqual({
      branchName: "Main",
      adjustmentLabel: "Min night",
      demands: resolvedMainDemands,
      patterns: mainModel.patterns,
    });
  });

  it("names Base when Main has no adjustment active", () => {
    const mainDemands = [{ baseDemand: 10 }];
    const store = setBranchesState({
      main: { model: aModel(mainDemands) },
      scenario: { model: aModel([{ baseDemand: 12 }]) },
    });

    const reference = renderReference(store, {
      demands: [{ baseDemand: 12 }],
      mainComparison: differsFrom(mainDemands),
    });

    expect(reference?.adjustmentLabel).toEqual("Base");
    expect(reference?.demands).toEqual(mainDemands);
  });

  it("leaves the adjustment out when demand scaling is off", () => {
    stubFeatureOff("FLAG_DEMAND_SCALING");
    const mainDemands = [{ baseDemand: 10 }];
    const store = setBranchesState({
      main: {
        model: aModel(mainDemands),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
      scenario: { model: aModel([{ baseDemand: 12 }]) },
    });

    const reference = renderReference(store, {
      demands: [{ baseDemand: 12 }],
      mainComparison: differsFrom(mainDemands),
    });

    expect(reference?.branchName).toEqual("Main");
    expect(reference?.adjustmentLabel).toBeUndefined();
    expect(reference?.demands).toEqual(mainDemands);
  });

  it("refers to the scenario's own Base rows when only the adjustment changes them", () => {
    const demands = [
      { baseDemand: 10, patternId: RESIDENTIAL },
      { baseDemand: 4 },
    ];
    const scenarioModel = aModel(demands);
    const store = setBranchesState({
      main: {
        model: aModel(demands),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
      scenario: {
        model: scenarioModel,
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
    });

    const reference = renderReference(store, {
      demands,
      demandAdjustment: MIN_NIGHT,
      mainComparison: { hasChanged: false, baseValue: demands },
    });

    expect(reference).toEqual({
      branchName: SCENARIO_NAME,
      adjustmentLabel: "Base",
      demands,
      patterns: scenarioModel.patterns,
    });
  });

  it("names Main as the branch outside a scenario", () => {
    const demands = [{ baseDemand: 10 }];
    const store = setBranchesState({ main: { model: aModel(demands) } });

    const reference = renderReference(store, {
      demands,
      demandAdjustment: MIN_NIGHT,
      mainComparison: unchanged,
    });

    expect(reference?.branchName).toEqual("Main");
    expect(reference?.adjustmentLabel).toEqual("Base");
  });

  it("has no reference when the adjustment leaves every row at ×1", () => {
    const demands = [{ baseDemand: 10, patternId: RESIDENTIAL }];
    const store = setBranchesState({ main: { model: aModel(demands) } });

    const reference = renderReference(store, {
      demands,
      demandAdjustment: {
        ...MIN_NIGHT,
        byPattern: { [RESIDENTIAL]: { factor: 1 } },
      },
      mainComparison: unchanged,
    });

    expect(reference).toBeUndefined();
  });

  it("has no reference when only zero demands are scaled", () => {
    const demands = [{ baseDemand: 0 }];
    const store = setBranchesState({ main: { model: aModel(demands) } });

    const reference = renderReference(store, {
      demands,
      demandAdjustment: MIN_NIGHT,
      mainComparison: unchanged,
    });

    expect(reference).toBeUndefined();
  });

  it("has no reference without a difference or an adjustment", () => {
    const demands = [{ baseDemand: 10 }];
    const store = setBranchesState({ main: { model: aModel(demands) } });

    const reference = renderReference(store, {
      demands,
      mainComparison: unchanged,
    });

    expect(reference).toBeUndefined();
  });
});

describe("useResolvedDemandComparison", () => {
  it("keeps the comparison with Main when it differs", () => {
    const resolvedComparison = renderResolvedComparison();

    expect(resolvedComparison(averageChanged, 10, 5)).toBe(averageChanged);
  });

  it("compares with Base when the adjustment changes the value", () => {
    const resolvedComparison = renderResolvedComparison();

    expect(resolvedComparison(unchanged, 10, 5)).toEqual({
      hasChanged: true,
      baseValue: 10,
      baseLabel: "Base",
    });
  });

  it("does not differ when the adjustment leaves the value alone", () => {
    const resolvedComparison = renderResolvedComparison();

    expect(resolvedComparison(unchanged, 10, 10)).toEqual(unchanged);
  });
});

describe("demand categories tooltip", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  it("lists Main's rows on the editable table of a scenario", async () => {
    const store = setBranchesState({
      main: {
        model: aModel([
          { baseDemand: 10, patternId: RESIDENTIAL },
          { baseDemand: 4 },
        ]),
      },
      scenario: {
        model: aModel([
          { baseDemand: 12, patternId: RESIDENTIAL },
          { baseDemand: 4 },
        ]),
      },
    });
    renderPanel(store);

    const tooltip = await hoverDemandCategories();

    expect(tooltip).toHaveTextContent("Main · Demands: Base");
    expect(tooltipRows(tooltip)).toEqual([
      ["10", "RESIDENTIAL"],
      ["4", "Constant"],
    ]);
  });

  it("lists the Base rows on the scaled table", async () => {
    const store = setBranchesState({
      main: {
        model: aModel([{ baseDemand: 10, patternId: INDUSTRIAL }]),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
    });
    renderPanel(store);

    const tooltip = await hoverDemandCategories();

    expect(tooltip).toHaveTextContent("Main · Demands: Base");
    expect(tooltipRows(tooltip)).toEqual([["10", "INDUSTRIAL"]]);
  });
});

const aModel = (demands: Demand[]): HydraulicModel =>
  HydraulicModelBuilder.with()
    .aDemandPattern(RESIDENTIAL, "RESIDENTIAL", [1])
    .aDemandPattern(INDUSTRIAL, "INDUSTRIAL", [1])
    .aJunction(J1, { label: "J1" })
    .aJunctionDemand(J1, demands)
    .build();

const renderReference = (
  store: Store,
  {
    demands,
    demandAdjustment,
    mainComparison,
  }: {
    demands: Demand[];
    demandAdjustment?: DemandAdjustment;
    mainComparison: PropertyComparison<Demand[]>;
  },
) => {
  const patterns = store.get(stagingModelDerivedAtom).patterns;
  return renderHook(
    () =>
      useDemandsReference({
        demands,
        patterns,
        demandAdjustment,
        mainComparison,
      }),
    {
      wrapper: ({ children }) => (
        <JotaiProvider store={store}>{children}</JotaiProvider>
      ),
    },
  ).result.current;
};

const renderResolvedComparison = () =>
  renderHook(() => useResolvedDemandComparison()).result.current;

const renderPanel = (store: Store) => {
  store.set(selectionAtom, USelection.fromAssetIds([J1]));
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <JotaiProvider store={store}>
        <PersistenceContext.Provider value={new Persistence(store)}>
          <TooltipProvider>
            <FeatureEditor />
          </TooltipProvider>
        </PersistenceContext.Provider>
      </JotaiProvider>
    </QueryClientProvider>,
  );
};

const hoverDemandCategories = async () => {
  const user = userEvent.setup();
  await user.hover(screen.getAllByText("Demand categories")[0]);
  return screen.findByRole("tooltip");
};

const tooltipRows = (tooltip: HTMLElement): string[][] =>
  Array.from(tooltip.querySelectorAll(".contents")).map((row) =>
    Array.from(row.children).map((cell) => cell.textContent ?? ""),
  );
