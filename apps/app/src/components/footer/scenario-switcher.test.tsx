import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider as JotaiProvider, useAtom } from "jotai";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@epanet-js/ui-kit";
import {
  nullBranchingRules,
  type BranchingRules,
  type Worktree,
} from "@epanet-js/worktree";
import { stubUserTracking } from "src/__helpers__/user-tracking";
import { AuthMockProvider, aUser } from "src/__helpers__/auth-mock";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { setInitialState } from "src/__helpers__/state";
import { registerBranchingRules } from "src/lib/branching";
import { branchStateAtom, type BranchState } from "src/state/branch-state";
import { dialogAtom } from "src/state/dialog";
import { worktreeAtom } from "src/state/scenarios";
import { Store } from "src/state";
import { DeleteScenarioConfirmationDialog } from "src/dialogs/delete-scenario-confirmation";
import { RenameScenarioDialog } from "src/dialogs/rename-scenario";
import { ScenarioSwitcher } from "./scenario-switcher";

describe("ScenarioSwitcher", () => {
  beforeEach(() => {
    stubUserTracking();
    registerBranchingRules(switchingRules);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(320);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(256);
  });

  afterEach(() => {
    registerBranchingRules(nullBranchingRules);
    vi.restoreAllMocks();
  });

  it("asks to delete an inactive scenario without switching to it", async () => {
    const store = aStoreOnMainWithUnloadedScenario();
    renderComponent(store);

    await openScenarioActions();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));

    await waitFor(() =>
      expect(store.get(dialogAtom)).toMatchObject({
        type: "deleteScenarioConfirmation",
        scenarioId: "scenario-1",
      }),
    );
    expect(store.get(worktreeAtom).activeBranchId).toEqual("main");
  });

  it("asks to rename an inactive scenario without switching to it", async () => {
    const store = aStoreOnMainWithUnloadedScenario();
    renderComponent(store);

    await openScenarioActions();
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));

    await waitFor(() =>
      expect(store.get(dialogAtom)).toMatchObject({
        type: "renameScenario",
        scenarioId: "scenario-1",
      }),
    );
    expect(store.get(worktreeAtom).activeBranchId).toEqual("main");
  });

  it("confirms the delete dialog with Enter", async () => {
    const store = aStoreOnMainWithUnloadedScenario();
    const onDelete = vi.fn();
    renderComponent(store, { onDelete });

    await openScenarioActions();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByRole("dialog");
    expect(
      screen.queryByRole("menu", { hidden: true }),
    ).not.toBeInTheDocument();

    await userEvent.keyboard("{Enter}");

    expect(onDelete).toHaveBeenCalledWith("scenario-1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("confirms the rename dialog with Enter", async () => {
    const store = aStoreOnMainWithUnloadedScenario();
    const onRename = vi.fn();
    renderComponent(store, { onRename });

    await openScenarioActions();
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await screen.findByRole("dialog");
    expect(
      screen.queryByRole("menu", { hidden: true }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("textbox"));
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.keyboard("Renamed{Enter}");

    await waitFor(() =>
      expect(onRename).toHaveBeenCalledWith("scenario-1", "Renamed"),
    );
  });
});

const switchingRules: BranchingRules = {
  ...nullBranchingRules,
  isAvailable: true,
  switchToBranch: (worktree, branchId) => ({
    worktree: { ...worktree, activeBranchId: branchId },
    activated: worktree.branches.get(branchId) ?? null,
  }),
};

const worktreeWithScenario: Worktree = {
  activeBranchId: "main",
  lastActiveBranchId: "main",
  mainId: "main",
  branches: new Map([
    ["main", { id: "main", name: "Main", parentId: null, status: "locked" }],
    [
      "scenario-1",
      {
        id: "scenario-1",
        name: "Scenario #1",
        parentId: "main",
        status: "open",
      },
    ],
  ]),
  scenarios: ["scenario-1"],
  highestScenarioNumber: 1,
};

const aStoreOnMainWithUnloadedScenario = (): Store => {
  const store = setInitialState({
    hydraulicModel: HydraulicModelBuilder.with().build(),
  });
  const branchStates = new Map(store.get(branchStateAtom));
  const {
    hydraulicModel: _hydraulicModel,
    labelManager: _labelManager,
    ...unloaded
  } = branchStates.get("main") as BranchState;
  branchStates.set("scenario-1", unloaded);
  store.set(branchStateAtom, branchStates);
  store.set(worktreeAtom, worktreeWithScenario);
  return store;
};

const openScenarioActions = async () => {
  await userEvent.click(screen.getByRole("button", { name: /Main/ }));
  const row = screen.getByRole("menuitem", {
    name: /Scenario #1/,
  }).parentElement!;
  await userEvent.click(within(row).getByRole("button"));
};

const DialogHost = ({
  onDelete,
  onRename,
}: {
  onDelete: (scenarioId: string) => void;
  onRename: (scenarioId: string, newName: string) => void;
}) => {
  const [dialog, setDialog] = useAtom(dialogAtom);
  const onClose = () => setDialog(null);

  if (dialog?.type === "deleteScenarioConfirmation")
    return (
      <DeleteScenarioConfirmationDialog
        scenarioId={dialog.scenarioId}
        scenarioName={dialog.scenarioName}
        onConfirm={onDelete}
        onClose={onClose}
      />
    );

  if (dialog?.type === "renameScenario")
    return (
      <RenameScenarioDialog
        scenarioId={dialog.scenarioId}
        currentName={dialog.currentName}
        onConfirm={onRename}
        onClose={onClose}
      />
    );

  return null;
};

const renderComponent = (
  store: Store,
  {
    onDelete = vi.fn(),
    onRename = vi.fn(),
  }: {
    onDelete?: (scenarioId: string) => void;
    onRename?: (scenarioId: string, newName: string) => void;
  } = {},
) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <JotaiProvider store={store}>
        <AuthMockProvider user={aUser({ plan: "pro" })}>
          <TooltipProvider>
            <ScenarioSwitcher />
            <DialogHost onDelete={onDelete} onRename={onRename} />
          </TooltipProvider>
        </AuthMockProvider>
      </JotaiProvider>
    </QueryClientProvider>,
  );
};
