import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider as JotaiProvider } from "jotai";
import { LabelManager } from "@epanet-js/hydraulic-model";
import { initializeModelFactories } from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { setInitialState } from "src/__helpers__/state";
import { buildIdPools } from "src/lib/id-pools";
import { Persistence } from "src/lib/persistence/persistence";
import { PersistenceContext } from "src/lib/persistence/context";
import { modelFactoriesAtom } from "src/state/model-factories";
import {
  demandAdjustmentsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import { stubFeatureOn } from "src/__helpers__/feature-flags";
import type { Store } from "src/state";
import { notify } from "src/components/notifications";
import { PatternsDialog } from "./patterns-dialog";

vi.mock("src/components/notifications", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("src/components/notifications")>();
  return { ...original, notify: vi.fn() };
});

const IDS = { J1: 1, PAT1: 1, PAT3: 3 } as const;

const aProjectWithAPatternIdGap = (): Store => {
  const hydraulicModel = HydraulicModelBuilder.with()
    .aJunction(IDS.J1)
    .aDemandPattern(IDS.PAT1, "PAT1", [1])
    .aDemandPattern(IDS.PAT3, "PAT3", [1])
    .build();
  const store = setInitialState({ hydraulicModel });
  store.set(
    modelFactoriesAtom,
    initializeModelFactories({
      idPools: buildIdPools({
        asset: IDS.J1,
        customerPoint: IDS.J1,
        pattern: IDS.PAT3,
        curve: IDS.J1,
        zone: IDS.J1,
      }),
      labelManager: new LabelManager(),
    }),
  );
  return store;
};

const renderDialog = (store: Store) =>
  render(
    <JotaiProvider store={store}>
      <PersistenceContext.Provider value={new Persistence(store)}>
        <PatternsDialog />
      </PersistenceContext.Provider>
    </JotaiProvider>,
  );

const addAPattern = async (label: string) => {
  const user = userEvent.setup();
  await user.click(screen.getByLabelText(/add demand pattern/i));
  await user.type(screen.getByLabelText("Value for: New pattern name"), label);
  await user.keyboard("{Enter}");
  await user.click(screen.getByText("Save"));
};

const patternIdsOf = (store: Store) => [
  ...store.get(stagingModelDerivedAtom).patterns.keys(),
];

describe("PatternsDialog id pools", () => {
  it("draws a new pattern from the pattern pool", async () => {
    const store = aProjectWithAPatternIdGap();
    renderDialog(store);

    await addAPattern("NEW");

    expect(patternIdsOf(store)).toEqual([IDS.PAT1, IDS.PAT3, IDS.PAT3 + 1]);
  });
});

describe("PatternsDialog deleting a pattern", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  const withARuleFor = (store: Store, patternId: number) =>
    store.set(demandAdjustmentsDerivedAtom, {
      adjustments: [
        {
          id: "max-day",
          version: "v1",
          label: "Max day",
          byPattern: { [patternId]: { factor: 2 } },
        },
      ],
      activeId: "max-day",
    });

  const deletePattern = async (label: string) => {
    const user = userEvent.setup();
    const item = screen.getByText(label).closest("[data-item-id]")!;
    await user.click(
      within(item as HTMLElement).getByRole("button", {
        name: "More actions",
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await user.click(screen.getByText("Save"));
  };

  it("deletes a pattern that no demand adjustment refers to", async () => {
    const store = aProjectWithAPatternIdGap();
    withARuleFor(store, IDS.PAT3);
    renderDialog(store);

    await deletePattern("PAT1");

    expect(patternIdsOf(store)).toEqual([IDS.PAT3]);
  });

  it("keeps a pattern that a demand adjustment has a rule for", async () => {
    const store = aProjectWithAPatternIdGap();
    withARuleFor(store, IDS.PAT3);
    renderDialog(store);

    await deletePattern("PAT3");

    expect(patternIdsOf(store)).toEqual([IDS.PAT1, IDS.PAT3]);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Demand adjustment "Max day" has a pattern rule for it.',
      }),
    );
  });
});
