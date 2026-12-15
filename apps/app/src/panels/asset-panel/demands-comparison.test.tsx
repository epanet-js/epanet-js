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
  differsFromAny,
  useAverageDemandComparison,
  useDemandsReferences,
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

describe("useDemandsReferences", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  it("refers to the scenario's Base rows and to Main's adjusted rows", () => {
    const demands = [{ baseDemand: 12 }];
    const scenarioModel = aModel(demands);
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
      scenario: {
        model: scenarioModel,
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
    });

    const references = renderReferences(store, {
      demands,
      demandAdjustment: MIN_NIGHT,
      mainComparison: differsFrom(resolvedMainDemands),
    });

    expect(references).toEqual([
      {
        branchName: SCENARIO_NAME,
        adjustmentLabel: "Base",
        demands,
        patterns: scenarioModel.patterns,
        hasChanged: true,
      },
      {
        branchName: "Main",
        adjustmentLabel: "Min night",
        demands: resolvedMainDemands,
        patterns: mainModel.patterns,
        hasChanged: true,
      },
    ]);
  });

  it("names Base when Main has no adjustment active", () => {
    const mainDemands = [{ baseDemand: 10 }];
    const store = setBranchesState({
      main: { model: aModel(mainDemands) },
      scenario: { model: aModel([{ baseDemand: 12 }]) },
    });

    const references = renderReferences(store, {
      demands: [{ baseDemand: 12 }],
      mainComparison: differsFrom(mainDemands),
    });

    expect(references).toEqual([
      expect.objectContaining({
        branchName: "Main",
        adjustmentLabel: "Base",
        demands: mainDemands,
      }),
    ]);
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

    const references = renderReferences(store, {
      demands: [{ baseDemand: 12 }],
      mainComparison: differsFrom(mainDemands),
    });

    expect(references).toEqual([
      expect.objectContaining({
        branchName: "Main",
        adjustmentLabel: undefined,
        demands: mainDemands,
      }),
    ]);
  });

  it("keeps Main's rows when only the adjustment changes the scenario's demands", () => {
    const demands = [{ baseDemand: 10 }];
    const store = setBranchesState({
      main: {
        model: aModel(demands),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
      scenario: {
        model: aModel(demands),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
    });

    const references = renderReferences(store, {
      demands,
      demandAdjustment: MIN_NIGHT,
      mainComparison: { hasChanged: false, baseValue: [{ baseDemand: 5 }] },
    });

    expect(
      references.map(({ branchName, hasChanged }) => [branchName, hasChanged]),
    ).toEqual([
      [SCENARIO_NAME, true],
      ["Main", false],
    ]);
  });

  it("only refers to the Base rows outside a scenario", () => {
    const demands = [{ baseDemand: 10 }];
    const store = setBranchesState({ main: { model: aModel(demands) } });

    const references = renderReferences(store, {
      demands,
      demandAdjustment: MIN_NIGHT,
      mainComparison: unchanged,
    });

    expect(references).toEqual([
      expect.objectContaining({
        branchName: "Main",
        adjustmentLabel: "Base",
        hasChanged: true,
      }),
    ]);
  });

  it("does not differ from Base when the adjustment leaves every row at ×1", () => {
    const demands = [{ baseDemand: 10, patternId: RESIDENTIAL }];
    const store = setBranchesState({ main: { model: aModel(demands) } });

    const references = renderReferences(store, {
      demands,
      demandAdjustment: {
        ...MIN_NIGHT,
        byPattern: { [RESIDENTIAL]: { factor: 1 } },
      },
      mainComparison: unchanged,
    });

    expect(differsFromAny(references)).toBe(false);
  });

  it("does not differ from Base when only zero demands are scaled", () => {
    const demands = [{ baseDemand: 0 }];
    const store = setBranchesState({ main: { model: aModel(demands) } });

    const references = renderReferences(store, {
      demands,
      demandAdjustment: MIN_NIGHT,
      mainComparison: unchanged,
    });

    expect(differsFromAny(references)).toBe(false);
  });

  it("has no references on Main without an adjustment", () => {
    const demands = [{ baseDemand: 10 }];
    const store = setBranchesState({ main: { model: aModel(demands) } });

    const references = renderReferences(store, {
      demands,
      mainComparison: unchanged,
    });

    expect(references).toEqual([]);
  });
});

describe("useAverageDemandComparison", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  const aScenarioOnMinNight = () =>
    setBranchesState({
      main: {
        model: aModel([{ baseDemand: 10 }]),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
      scenario: {
        model: aModel([{ baseDemand: 10 }]),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
    });

  it("lists the scenario's Base value and Main's adjusted value when both differ", () => {
    const compare = renderAverageComparison(aScenarioOnMinNight());

    expect(compare({ hasChanged: true, baseValue: 5 }, 10, 6, true)).toEqual({
      hasChanged: true,
      references: [
        { label: `${SCENARIO_NAME} · Base`, value: 10 },
        { label: "Main · Min night", value: 5 },
      ],
    });
  });

  it("leaves out Main's value when it does not differ", () => {
    const compare = renderAverageComparison(aScenarioOnMinNight());

    expect(
      compare({ hasChanged: false, baseValue: 5 }, 10, 5, true).references,
    ).toEqual([{ label: `${SCENARIO_NAME} · Base`, value: 10 }]);
  });

  it("leaves out the Base value when the adjustment does not change it", () => {
    const compare = renderAverageComparison(aScenarioOnMinNight());

    expect(compare(averageChanged, 5, 5, true).references).toEqual([
      { label: "Main · Min night", value: 10 },
    ]);
  });

  it("differs when only Main's value differs", () => {
    const compare = renderAverageComparison(aScenarioOnMinNight());

    expect(compare(averageChanged, 5, 5, true).hasChanged).toBe(true);
  });

  it("does not differ when neither Base nor Main differ", () => {
    const compare = renderAverageComparison(aScenarioOnMinNight());

    expect(
      compare({ hasChanged: false, baseValue: 5 }, 5, 5, true).hasChanged,
    ).toBe(false);
  });

  it("names Main alone when demand scaling is off", () => {
    stubFeatureOff("FLAG_DEMAND_SCALING");
    const compare = renderAverageComparison(aScenarioOnMinNight());

    expect(compare(averageChanged, 12, 12, false)).toEqual({
      hasChanged: true,
      references: [{ label: "Main", value: 10 }],
    });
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

    expect(blocksOf(tooltip)).toEqual([
      {
        title: "Main · Demands: Base",
        rows: [
          ["10", "RESIDENTIAL"],
          ["4", "Constant"],
        ],
      },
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

    expect(blocksOf(tooltip)).toEqual([
      { title: "Main · Demands: Base", rows: [["10", "INDUSTRIAL"]] },
    ]);
  });

  it("lists the scenario's Base rows and Main's adjusted rows", async () => {
    const store = setBranchesState({
      main: {
        model: aModel([{ baseDemand: 10 }]),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
      scenario: {
        model: aModel([{ baseDemand: 12 }]),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
    });
    renderPanel(store);

    const tooltip = await hoverDemandCategories();

    expect(blocksOf(tooltip)).toEqual([
      { title: `${SCENARIO_NAME} · Demands: Base`, rows: [["12", "Constant"]] },
      { title: "Main · Demands: Min night", rows: [["5", "Constant"]] },
    ]);
  });

  it("leaves out the Base rows when the adjustment does not change them", async () => {
    const residentialOnly: DemandAdjustment = {
      id: "residential",
      version: "residential-v1",
      label: "Residential",
      byPattern: { [RESIDENTIAL]: { factor: 2 } },
    };
    const store = setBranchesState({
      main: { model: aModel([{ baseDemand: 10 }]) },
      scenario: {
        model: aModel([{ baseDemand: 12 }]),
        demandAdjustments: activeDemandAdjustment(residentialOnly),
      },
    });
    renderPanel(store);

    const tooltip = await hoverDemandCategories();

    expect(blocksOf(tooltip)).toEqual([
      { title: "Main · Demands: Base", rows: [["10", "Constant"]] },
    ]);
  });

  it("highlights the demands section when only the adjustment changes them", () => {
    const store = setBranchesState({
      main: {
        model: aModel([{ baseDemand: 10 }]),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
    });
    renderPanel(store);

    expect(isHighlighted(demandsSectionTitle())).toBe(true);
  });

  it("does not highlight the demands section when nothing differs", () => {
    const store = setBranchesState({
      main: { model: aModel([{ baseDemand: 10 }]) },
      scenario: { model: aModel([{ baseDemand: 10 }]) },
    });
    renderPanel(store);

    expect(isHighlighted(demandsSectionTitle())).toBe(false);
  });
});

describe("average demand tooltip", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  it("shows the scenario's Base value and Main's adjusted value", async () => {
    const store = setBranchesState({
      main: {
        model: aModel([{ baseDemand: 10 }]),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
      scenario: {
        model: aModel([{ baseDemand: 12 }]),
        demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
      },
    });
    renderPanel(store);

    const user = userEvent.setup();
    await user.hover(screen.getByLabelText(/label: Direct demand/));
    const tooltip = await screen.findByRole("tooltip");

    expect(tooltip).toHaveTextContent(`${SCENARIO_NAME} · Base: 12`);
    expect(tooltip).toHaveTextContent("Main · Min night: 5");
  });
});

const aModel = (demands: Demand[]): HydraulicModel =>
  HydraulicModelBuilder.with()
    .aDemandPattern(RESIDENTIAL, "RESIDENTIAL", [1])
    .aDemandPattern(INDUSTRIAL, "INDUSTRIAL", [1])
    .aJunction(J1, { label: "J1" })
    .aJunctionDemand(J1, demands)
    .build();

const renderReferences = (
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
      useDemandsReferences({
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

const renderAverageComparison = (store: Store) =>
  renderHook(() => useAverageDemandComparison(), {
    wrapper: ({ children }) => (
      <JotaiProvider store={store}>{children}</JotaiProvider>
    ),
  }).result.current;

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

const blocksOf = (tooltip: HTMLElement) =>
  Array.from(tooltip.firstElementChild?.children ?? []).map((block) => ({
    title: block.firstElementChild?.textContent ?? "",
    rows: Array.from(block.querySelectorAll(".contents")).map((row) =>
      Array.from(row.children).map((cell) => cell.textContent ?? ""),
    ),
  }));

const demandsSectionTitle = () =>
  screen.getByRole("button", { name: /^Demands/ });

const isHighlighted = (element: HTMLElement) =>
  Array.from(element.closest(".relative")?.children ?? []).some((child) =>
    child.classList.contains("bg-accent"),
  );
