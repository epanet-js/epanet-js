import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { TooltipProvider } from "@epanet-js/ui-kit";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { presets, type UnitsSpec } from "@epanet-js/project-settings";
import {
  changePatterns,
  changeProperty,
  deleteAssets,
  removeZones,
} from "@epanet-js/hydraulic-model-operations";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  type HydraulicModel,
  type Pipe,
} from "@epanet-js/hydraulic-model";
import { AuthMockProvider } from "src/__helpers__/auth-mock";
import { stubFeatureOff, stubFeaturesOn } from "src/__helpers__/feature-flags";
import { setInitialState } from "src/__helpers__/state";
import { CommandContainer } from "src/commands/__helpers__/command-container";
import {
  resolvePermissions,
  type Permissions,
} from "src/hooks/use-permissions";
import {
  registerScripting,
  type ScriptDemandAdjustmentChanges,
  type ScriptParameter,
  type ScriptParametersReading,
  type ScriptRunOutcome,
} from "src/lib/scripting";
import { Store } from "src/state";
import {
  demandAdjustmentsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import { highlightsAtom } from "src/state/highlights";
import { selectionAtom } from "src/state/selection";
import { worktreeAtom } from "src/state/scenarios";
import { dialogAtom } from "src/state/dialog";
import { projectSettingsAtom } from "src/state/project-settings";
import { useModelTransaction } from "src/hooks/persistence/use-model-transaction";
import { useUndoableTransactions } from "src/hooks/persistence/use-undoable-transactions";
import { USelection } from "src/selection";
import { modelFactoriesAtom } from "src/state/model-factories";
import { userScriptsAtom, type UserScript } from "src/state/scripts";
import { ScriptsPanel } from "./scripts-panel";
import { captureError, captureWarning } from "src/infra/error-tracking";
import type {
  ScriptAssistant,
  ScriptAssistantFailure,
  ScriptAssistantRequest,
  ScriptSyntaxError,
  WrittenScript,
} from "src/lib/script-assistant";

vi.mock("src/hooks/use-auth", async () => {
  const { useAuthMock } = await vi.importActual<
    typeof import("src/__helpers__/auth-mock")
  >("src/__helpers__/auth-mock");
  return { useAuth: useAuthMock };
});

const assistantRef: { current: ScriptAssistant | null } = { current: null };

vi.mock("src/lib/script-assistant", async () => ({
  ...(await vi.importActual<typeof import("src/lib/script-assistant")>(
    "src/lib/script-assistant",
  )),
  getScriptAssistant: () => assistantRef.current,
}));

const writes: {
  request: ScriptAssistantRequest;
  signal: AbortSignal;
  token: string | null;
  resolve: (
    written: WrittenScript,
    syntaxError?: ScriptSyntaxError | null,
  ) => void;
  fail: (
    reason: ScriptAssistantFailure,
    detail: string,
    httpStatus: number,
  ) => void;
  reject: (error: Error) => void;
}[] = [];

vi.mock("src/infra/error-tracking", async () => ({
  ...(await vi.importActual<typeof import("src/infra/error-tracking")>(
    "src/infra/error-tracking",
  )),
  captureError: vi.fn(),
  captureWarning: vi.fn(),
}));

vi.mock("./code-editor", () => ({
  CodeEditor: ({
    initialSource,
    locked,
    onChange,
  }: {
    initialSource: string;
    locked: boolean;
    onChange: (source: string) => void;
  }) => (
    <textarea
      aria-label="Source"
      defaultValue={initialSource}
      readOnly={locked}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const permissionsRef: { current: Permissions } = {
  current: resolvePermissions("pro", false, false, false),
};

vi.mock("src/hooks/use-permissions", async () => {
  const actual = await vi.importActual<
    typeof import("src/hooks/use-permissions")
  >("src/hooks/use-permissions");
  return {
    ...actual,
    usePermissions: () => permissionsRef.current,
  };
});

const startUpgrade = vi.fn();
vi.mock("src/hooks/use-paywall", async () => {
  const actual = await vi.importActual<typeof import("src/hooks/use-paywall")>(
    "src/hooks/use-paywall",
  );
  return {
    ...actual,
    useStartUpgrade: () => startUpgrade,
  };
});

const readScriptParameters = () => ({ status: "none" as const });

describe("ScriptsPanel", () => {
  beforeEach(() => {
    startUpgrade.mockClear();
    permissionsRef.current = resolvePermissions("pro", false, false, false);
    registerScripting({
      readScriptParameters,
      startScriptRun: vi.fn(),
      exampleScripts: [
        {
          id: "select-small-pipes",
          name: "Select small pipes",
          source: "console.log(1);",
          paid: false,
        },
      ],
    });
  });

  it("saves a new script under my scripts", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    renderPanel(store);

    await user.click(screen.getByRole("button", { name: /new/i }));
    await user.clear(
      screen.getByRole("textbox", { name: "Value for: Script name" }),
    );
    await user.type(
      screen.getByRole("textbox", { name: "Value for: Script name" }),
      "Pipe audit",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(store.get(userScriptsAtom).map((s) => s.name)).toEqual([
      "Pipe audit",
    ]);
    expect(screen.getByRole("button", { name: "Pipe audit" })).toBeVisible();
  });

  it("focuses the name field when creating a script", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    renderPanel(store);

    await user.click(screen.getByRole("button", { name: /new/i }));

    expect(
      screen.getByRole("textbox", { name: "Value for: Script name" }),
    ).toHaveFocus();
  });

  describe("with the scripting assistant", () => {
    beforeEach(() => {
      writes.length = 0;
      vi.mocked(captureError).mockClear();
      vi.mocked(captureWarning).mockClear();
      assistantRef.current = {
        writeScript: (request, { signal, token }) =>
          new Promise((resolve, reject) => {
            writes.push({
              request,
              signal,
              token,
              resolve: (script, syntaxError = null) =>
                resolve({
                  status: "written",
                  script,
                  syntaxError,
                  repaired: false,
                }),
              fail: (reason, detail, httpStatus) =>
                resolve({ status: "failed", reason, detail, httpStatus }),
              reject,
            });
            signal.addEventListener("abort", () => reject(signal.reason));
          }),
      };
    });

    afterEach(() => {
      assistantRef.current = null;
    });

    it("asks for a description before opening the editor", async () => {
      const user = userEvent.setup();
      const store = setInitialState({
        hydraulicModel: HydraulicModelBuilder.with().build(),
      });
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: /new/i }));

      expect(screen.getByText("What should the script do?")).toBeVisible();
      expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
      await user.type(
        screen.getByRole("textbox", {
          name: "What should the script do?",
        }),
        "Select small pipes",
      );
      expect(screen.getByRole("button", { name: "Create" })).toBeEnabled();

      await user.click(
        screen.getByRole("button", { name: "Write script myself" }),
      );

      expect(
        screen.getByRole("textbox", { name: "Value for: Script name" }),
      ).toHaveFocus();
    });

    it("lists what the AI can see with the current scope checked", async () => {
      const user = userEvent.setup();
      const store = setInitialState({
        hydraulicModel: HydraulicModelBuilder.with().build(),
      });
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: /new/i }));
      await user.click(
        screen.getByRole("button", {
          name: "What the assistant can see: Script only",
        }),
      );

      expect(
        screen.getByRole("dialog", { name: "What the assistant can see" }),
      ).toBeVisible();
      expect(
        screen.getByRole("option", { name: /Script only/ }),
      ).toHaveAttribute("aria-selected", "true");
      expect(
        screen.getByRole("option", { name: /Script only/ }),
      ).toHaveTextContent("Shares your request and this script.");
      expect(
        screen.getByRole("option", { name: /Script and full network/ }),
      ).toHaveAttribute("aria-disabled", "true");
    });

    it("starts the assistant collapsed on a script written by hand", async () => {
      const user = userEvent.setup();
      const store = setInitialState({
        hydraulicModel: HydraulicModelBuilder.with().build(),
      });
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: /new/i }));
      await user.click(
        screen.getByRole("button", { name: "Write script myself" }),
      );

      expect(
        screen.queryByRole("textbox", { name: "Describe a change" }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();

      await user.click(
        screen.getByRole("button", { name: "Scripting assistant" }),
      );

      expect(
        screen.getByRole("textbox", { name: "Describe a change" }),
      ).toBeVisible();
    });

    it("opens a script with the assistant as it was last left", async () => {
      const user = userEvent.setup();
      const store = setInitialState({
        hydraulicModel: HydraulicModelBuilder.with().build(),
      });
      store.set(userScriptsAtom, [
        { id: "1", name: "Saved", source: "", apiVersion: 1, updatedAt: 0 },
      ]);
      renderPanel(store);
      const openSaved = async () => {
        await user.click(
          screen.getByRole("button", { name: "More actions for Saved" }),
        );
        await user.click(screen.getByRole("menuitem", { name: "Edit" }));
      };

      await openSaved();
      expect(
        screen.getByRole("textbox", { name: "Describe a change" }),
      ).toBeVisible();

      await user.click(
        screen.getByRole("button", { name: "Scripting assistant" }),
      );
      await user.click(screen.getByRole("button", { name: "Back" }));
      await openSaved();

      expect(
        screen.queryByRole("textbox", { name: "Describe a change" }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();
    });

    describe("during a trial", () => {
      beforeEach(() => {
        permissionsRef.current = resolvePermissions("free", true, false, false);
      });

      it("offers an upgrade instead of the assistant when creating a script", async () => {
        const user = userEvent.setup();
        const store = setInitialState({
          hydraulicModel: HydraulicModelBuilder.with().build(),
        });
        renderPanel(store);

        await user.click(screen.getByRole("button", { name: /new/i }));

        expect(
          screen.queryByRole("textbox", { name: "What should the script do?" }),
        ).not.toBeInTheDocument();
        expect(
          screen.getByText("Write scripts faster with the assistant"),
        ).toBeVisible();
        expect(
          screen.getByText(
            "“Select every pipe at or below 100 mm and export them as CSV”",
          ),
        ).toBeVisible();

        await user.click(screen.getByRole("button", { name: "Upgrade" }));
        expect(startUpgrade).toHaveBeenLastCalledWith("scriptAssistant");

        await user.click(
          screen.getByRole("button", { name: "Write script myself" }),
        );
        expect(
          screen.getByRole("textbox", { name: "Value for: Script name" }),
        ).toHaveFocus();
      });

      it("offers an upgrade inside the editor's assistant section", async () => {
        const user = userEvent.setup();
        const store = setInitialState({
          hydraulicModel: HydraulicModelBuilder.with().build(),
        });
        store.set(userScriptsAtom, [
          { id: "1", name: "Saved", source: "", apiVersion: 1, updatedAt: 0 },
        ]);
        renderPanel(store);

        await user.click(
          screen.getByRole("button", { name: "More actions for Saved" }),
        );
        await user.click(screen.getByRole("menuitem", { name: "Edit" }));

        expect(
          screen.getByRole("button", {
            name: "Paid feature: Scripting assistant",
          }),
        ).toBeVisible();
        expect(
          screen.queryByRole("textbox", { name: "Describe a change" }),
        ).not.toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Upgrade" }));
        expect(startUpgrade).toHaveBeenLastCalledWith("scriptAssistant");
      });
    });

    describe("while the assistant writes", () => {
      it("opens the written script in the editor", async () => {
        const user = userEvent.setup();
        const store = setInitialState({
          hydraulicModel: HydraulicModelBuilder.with().build(),
        });
        renderPanel(store);

        await user.click(screen.getByRole("button", { name: /new/i }));
        await user.type(
          screen.getByRole("textbox", {
            name: "What should the script do?",
          }),
          "Select small pipes",
        );
        await user.click(screen.getByRole("button", { name: "Create" }));

        expect(writes[0].request).toEqual({
          prompt: "Select small pipes",
          source: "",
          scope: "script",
          docsFeatures: [],
          locale: "en",
        });
        expect(writes[0].token).toEqual("session-token");
        expect(screen.getByText("Writing script…")).toBeVisible();
        expect(
          screen.queryByRole("button", { name: "Write script myself" }),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole("textbox", { name: "Source" }),
        ).not.toBeInTheDocument();

        writes[0].resolve({
          source: "selectSmallPipes();",
          name: "Small pipes",
        });

        expect(
          await screen.findByRole("textbox", { name: "Source" }),
        ).toHaveValue("selectSmallPipes();");
        expect(
          screen.getByRole("textbox", { name: "Value for: Script name" }),
        ).toHaveValue("Small pipes");
        expect(
          screen.getByRole("textbox", { name: "Value for: Script name" }),
        ).not.toHaveFocus();
        expect(screen.getByRole("button", { name: "Run" })).toBeEnabled();

        await user.type(
          screen.getByRole("textbox", { name: "Describe a change" }),
          "Also export a CSV",
        );
        await user.click(screen.getByRole("button", { name: "Update" }));

        expect(writes[1].request).toEqual({
          prompt: "Also export a CSV",
          source: "selectSmallPipes();",
          scope: "script",
          docsFeatures: [],
          locale: "en",
        });
        expect(screen.getByText("Updating script…")).toBeVisible();
        expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();

        writes[1].resolve({
          source: "selectSmallPipes();\nexportCsv();",
          name: "Small pipes",
        });

        await waitFor(() =>
          expect(screen.getByRole("textbox", { name: "Source" })).toHaveValue(
            "selectSmallPipes();\nexportCsv();",
          ),
        );
        expect(
          screen.getByRole("textbox", { name: "Describe a change" }),
        ).toHaveValue("");
      });

      const sendDescription = async () => {
        const user = userEvent.setup();
        const store = setInitialState({
          hydraulicModel: HydraulicModelBuilder.with().build(),
        });
        renderPanel(store);

        await user.click(screen.getByRole("button", { name: /new/i }));
        await user.type(
          screen.getByRole("textbox", {
            name: "What should the script do?",
          }),
          "Select small pipes",
        );
        await user.click(screen.getByRole("button", { name: "Create" }));
      };

      it("names a script the assistant left unnamed", async () => {
        await sendDescription();

        writes[0].resolve({ source: "run();", name: null });

        expect(
          await screen.findByRole("textbox", {
            name: "Value for: Script name",
          }),
        ).toHaveValue("Untitled script");
      });

      it("warns of a syntax error left in the script until it is edited", async () => {
        const user = userEvent.setup();
        await sendDescription();

        writes[0].resolve(
          { source: "run(;", name: "Broken" },
          { message: "Unexpected token", line: 1, column: 5 },
        );

        expect(
          await screen.findByText("This script has a syntax error"),
        ).toBeVisible();
        expect(
          screen.getByText(
            "Line 1, column 5. Describe the fix, or edit the script.",
          ),
        ).toBeVisible();

        await user.type(screen.getByRole("textbox", { name: "Source" }), ")");

        expect(
          screen.queryByText("This script has a syntax error"),
        ).not.toBeInTheDocument();
      });

      describe("as time passes", () => {
        beforeEach(() => {
          vi.useFakeTimers({ shouldAdvanceTime: true });
        });

        afterEach(() => {
          vi.useRealTimers();
        });

        const wait = (ms: number) =>
          act(() => {
            vi.advanceTimersByTime(ms);
          });

        it("says what it is doing while it writes and updates", async () => {
          await sendDescription();

          expect(screen.getByText("Writing script…")).toBeVisible();
          wait(3_000);
          expect(screen.getByText("Reading request…")).toBeVisible();
          wait(77_000);
          expect(screen.getByText("Almost done…")).toBeVisible();

          writes[0].resolve({ source: "selectSmallPipes();", name: "Pipes" });
          const user = userEvent.setup({
            advanceTimers: vi.advanceTimersByTime,
          });
          await user.type(
            await screen.findByRole("textbox", { name: "Describe a change" }),
            "Also export a CSV",
          );
          await user.click(screen.getByRole("button", { name: "Update" }));

          expect(screen.getByText("Updating script…")).toBeVisible();
          wait(3_000);
          expect(screen.getByText("Reading script…")).toBeVisible();
        });
      });

      it("says why it failed and hands the description back", async () => {
        await sendDescription();

        writes[0].fail("limitReached", "402 limitReached", 402);

        expect(
          await screen.findByText("You've used all your assistant credit"),
        ).toBeVisible();
        expect(captureWarning).toHaveBeenCalledWith(
          "The script assistant refused: 402 limitReached",
        );
        expect(captureError).not.toHaveBeenCalled();
        expect(
          await screen.findByRole("textbox", {
            name: "What should the script do?",
          }),
        ).toHaveValue("Select small pipes");
        expect(
          screen.queryByRole("textbox", { name: "Source" }),
        ).not.toBeInTheDocument();
      });

      it("reports an unavailable router as a warning", async () => {
        await sendDescription();

        writes[0].fail("unavailable", "502 unavailable", 502);

        expect(
          await screen.findByText("We couldn't write the script"),
        ).toBeVisible();
        expect(captureWarning).toHaveBeenCalledWith(
          "The script assistant is unavailable",
          undefined,
          { response: { status: 502, detail: "502 unavailable" } },
        );
        expect(captureError).not.toHaveBeenCalled();
      });

      it("reports a request the router cannot read as an error", async () => {
        await sendDescription();

        writes[0].fail("unavailable", "400 invalidRequest", 400);

        expect(
          await screen.findByText("We couldn't write the script"),
        ).toBeVisible();
        expect(captureError).toHaveBeenCalledWith(
          new Error("The script assistant failed: 400 invalidRequest"),
        );
        expect(captureWarning).not.toHaveBeenCalled();
      });

      it("treats a request that never arrives as unavailable", async () => {
        await sendDescription();
        const error = new TypeError("Failed to fetch");

        writes[0].reject(error);

        expect(
          await screen.findByText("We couldn't write the script"),
        ).toBeVisible();
        expect(captureWarning).toHaveBeenCalledWith(
          "The script assistant could not be reached",
          error,
        );
        expect(captureError).not.toHaveBeenCalled();
      });

      it("stays quiet when the user stops it", async () => {
        const user = userEvent.setup();
        await sendDescription();

        await user.click(screen.getByRole("button", { name: "Stop" }));

        expect(writes[0].signal.aborted).toBe(true);
        expect(
          screen.queryByText("We couldn't write the script"),
        ).not.toBeInTheDocument();
        expect(captureError).not.toHaveBeenCalled();
      });

      it("says the answer was too long next to the change it was asked for", async () => {
        const user = userEvent.setup();
        await sendDescription();
        writes[0].resolve({
          source: "selectSmallPipes();",
          name: "Small pipes",
        });
        await user.type(
          await screen.findByRole("textbox", { name: "Describe a change" }),
          "Rewrite everything",
        );
        await user.click(screen.getByRole("button", { name: "Update" }));

        writes[1].fail("answerTooLong", "502 answerTooLong", 502);

        expect(
          await screen.findByText("The answer was too long"),
        ).toBeVisible();
        expect(
          screen.getByRole("textbox", { name: "Describe a change" }),
        ).toHaveValue("Rewrite everything");
        expect(screen.getByRole("textbox", { name: "Source" })).toHaveValue(
          "selectSmallPipes();",
        );

        await user.click(screen.getByRole("button", { name: "Update" }));

        expect(
          screen.queryByText("The answer was too long"),
        ).not.toBeInTheDocument();
      });

      it("stops and hands the description back", async () => {
        const user = userEvent.setup();
        const store = setInitialState({
          hydraulicModel: HydraulicModelBuilder.with().build(),
        });
        renderPanel(store);

        await user.click(screen.getByRole("button", { name: /new/i }));
        await user.type(
          screen.getByRole("textbox", {
            name: "What should the script do?",
          }),
          "Select small pipes",
        );
        await user.click(screen.getByRole("button", { name: "Create" }));
        await user.click(screen.getByRole("button", { name: "Stop" }));

        expect(writes[0].signal.aborted).toBe(true);
        expect(
          screen.queryByRole("textbox", { name: "Source" }),
        ).not.toBeInTheDocument();
        expect(
          screen.getByRole("textbox", {
            name: "What should the script do?",
          }),
        ).toHaveValue("Select small pipes");
        expect(
          screen.getByRole("button", { name: "Write script myself" }),
        ).toBeVisible();
      });
    });
  });

  it("saves an example as a copy", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    renderPanel(store);

    await user.click(
      screen.getByRole("button", {
        name: "More actions for Select small pipes",
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(store.get(userScriptsAtom)).toEqual([
      expect.objectContaining({
        name: "Select small pipes (copy)",
        source: "console.log(1);",
      }),
    ]);
    expect(
      screen.getByRole("button", { name: "Select small pipes (copy)" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Select small pipes" }),
    ).toBeVisible();
  });

  it("renames a saved script in place", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    store.set(userScriptsAtom, [
      { id: "1", name: "Old name", source: "", apiVersion: 1, updatedAt: 0 },
    ]);
    renderPanel(store);

    await user.click(
      screen.getByRole("button", { name: "More actions for Old name" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    await user.clear(
      screen.getByRole("textbox", { name: "Value for: Script name" }),
    );
    await user.type(
      screen.getByRole("textbox", { name: "Value for: Script name" }),
      "New name",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(store.get(userScriptsAtom)).toEqual([
      expect.objectContaining({ id: "1", name: "New name" }),
    ]);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("asks before discarding unsaved changes", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    renderPanel(store);

    await user.click(screen.getByRole("button", { name: /new/i }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByText(
        "You have unsaved changes. Are you sure you want to discard them?",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Discard changes" }));

    expect(store.get(userScriptsAtom)).toEqual([]);
    expect(screen.getByText("My scripts")).toBeVisible();
  });

  it("saves unsaved changes before going back", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    renderPanel(store);

    await user.click(screen.getByRole("button", { name: /new/i }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(store.get(userScriptsAtom)).toEqual([
      expect.objectContaining({ name: "Untitled script" }),
    ]);
    expect(screen.getByText("My scripts")).toBeVisible();
  });

  it("runs a script from its row without opening the editor", async () => {
    const user = userEvent.setup();
    const startScriptRun = vi.fn().mockReturnValue({
      finished: new Promise(() => {}),
      cancel: vi.fn(),
    });
    registerScripting({
      readScriptParameters,
      startScriptRun,
      exampleScripts: [],
    });
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    store.set(userScriptsAtom, [
      {
        id: "1",
        name: "Pipe audit",
        source: "console.log(1);",
        apiVersion: 1,
        updatedAt: 0,
      },
    ]);
    renderPanel(store);

    await user.click(screen.getByRole("button", { name: "Run Pipe audit" }));

    expect(startScriptRun).toHaveBeenCalledWith(
      expect.objectContaining({ source: "console.log(1);" }),
    );
    expect(screen.getByText("My scripts")).toBeVisible();
  });

  describe("with script edits", () => {
    const IDS = { J1: 1, J2: 2, P1: 3 } as const;

    const aRunThatSetsTheDiameter = () =>
      vi.fn(({ model }: { model: HydraulicModel }) => ({
        finished: Promise.resolve<ScriptRunOutcome>({
          status: "success",
          currentRunId: null,
          demandAdjustments: { edited: null, switchedTo: null },
          edits: changeProperty(model, {
            assetIds: [IDS.P1],
            property: "diameter",
            value: 150,
          }).bytes,
          selection: null,
          zoomTo: null,
          attachments: [],
          selectionSets: [],
          bookmarks: [],
          usage: [],
        }),
        cancel: vi.fn(),
      }));

    const aStoreWithAPipe = () => {
      const store = setInitialState({
        hydraulicModel: HydraulicModelBuilder.with()
          .aJunction(IDS.J1)
          .aJunction(IDS.J2)
          .aPipe(IDS.P1, {
            startNodeId: IDS.J1,
            endNodeId: IDS.J2,
            diameter: 100,
          })
          .build(),
      });
      store.set(userScriptsAtom, [
        {
          id: "1",
          name: "Resize",
          source: "network.getLink('P1').set({ diameter: 150 });",
          apiVersion: 1,
          updatedAt: 0,
        },
      ]);
      return store;
    };

    const diameterOf = (store: Store) =>
      (store.get(stagingModelDerivedAtom).assets.get(IDS.P1) as Pipe).diameter;

    it("passes whether zones can be deleted to the run", async () => {
      stubFeaturesOn(["FLAG_DELETE_ZONE"]);
      const user = userEvent.setup();
      const startScriptRun = aRunThatSetsTheDiameter();
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      renderPanel(aStoreWithAPipe());

      await user.click(screen.getByRole("button", { name: "Run Resize" }));

      expect(startScriptRun).toHaveBeenCalledWith(
        expect.objectContaining({ isDeleteZoneOn: true }),
      );
    });

    const lockMain = (store: Store) => {
      const worktree = store.get(worktreeAtom);
      const main = worktree.branches.get(worktree.mainId)!;
      store.set(worktreeAtom, {
        ...worktree,
        branches: new Map(worktree.branches).set(worktree.mainId, {
          ...main,
          status: "locked",
        }),
      });
      return store;
    };

    it("tells the run why it cannot edit on a locked Main", async () => {
      const user = userEvent.setup();
      const startScriptRun = aRunThatSetsTheDiameter();
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      renderPanel(lockMain(aStoreWithAPipe()));

      await user.click(screen.getByRole("button", { name: "Run Resize" }));

      expect(startScriptRun).toHaveBeenCalledWith(
        expect.objectContaining({
          editsBlockedReason:
            "This script cannot change Main while the project has scenarios. Switch to a scenario and run it again.",
        }),
      );
    });

    it("applies nothing else from a run whose edits are refused", async () => {
      const user = userEvent.setup();
      const run = aRunThatSetsTheDiameter();
      const startScriptRun = vi.fn(({ model }: { model: HydraulicModel }) => {
        const handle = run({ model });
        return {
          ...handle,
          finished: handle.finished.then(
            (outcome) =>
              ({
                ...outcome,
                selection: { assetIds: [IDS.P1], customerPointIds: [] },
              }) as ScriptRunOutcome,
          ),
        };
      });
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      const store = lockMain(aStoreWithAPipe());
      renderPanel(store);
      const selectionBefore = store.get(selectionAtom);

      await user.click(screen.getByRole("button", { name: "Run Resize" }));

      await waitFor(() =>
        expect(store.get(dialogAtom)).toMatchObject({
          type: "changeNotApplied",
        }),
      );
      expect(diameterOf(store)).toEqual(100);
      expect(store.get(selectionAtom)).toBe(selectionBefore);
    });

    it("runs with no reason when the model can be edited", async () => {
      const user = userEvent.setup();
      const startScriptRun = aRunThatSetsTheDiameter();
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      renderPanel(aStoreWithAPipe());

      await user.click(screen.getByRole("button", { name: "Run Resize" }));

      expect(startScriptRun).toHaveBeenCalledWith(
        expect.objectContaining({ editsBlockedReason: null }),
      );
    });

    it("keeps a zone the script deleted out of the selection", async () => {
      stubFeaturesOn(["FLAG_DELETE_ZONE"]);
      const user = userEvent.setup();
      const ZONES = { DELETED: 10, KEPT: 11 } as const;
      const square = {
        geometry: {
          type: "MultiPolygon" as const,
          coordinates: [
            [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ],
            ],
          ],
        },
        bbox: [0, 0, 1, 1] as [number, number, number, number],
      };
      const store = setInitialState({
        hydraulicModel: HydraulicModelBuilder.with()
          .aZone({ id: ZONES.DELETED, label: "NORTH", ...square })
          .aZone({ id: ZONES.KEPT, label: "SOUTH", ...square })
          .build(),
      });
      store.set(
        selectionAtom,
        USelection.fromIds([], [], [ZONES.DELETED, ZONES.KEPT]),
      );
      store.set(userScriptsAtom, [
        {
          id: "1",
          name: "Remove zone",
          source: "zones.delete('NORTH');",
          apiVersion: 1,
          updatedAt: 0,
        },
      ]);
      registerScripting({
        readScriptParameters,
        startScriptRun: vi.fn(({ model }: { model: HydraulicModel }) => ({
          finished: Promise.resolve<ScriptRunOutcome>({
            status: "success",
            currentRunId: null,
            demandAdjustments: { edited: null, switchedTo: null },
            edits: removeZones(model, { zoneIds: [ZONES.DELETED] }).bytes,
            selection: null,
            zoomTo: null,
            attachments: [],
            selectionSets: [],
            bookmarks: [],
            usage: [],
          }),
          cancel: vi.fn(),
        })),
        exampleScripts: [],
      });
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Run Remove zone" }));

      await waitFor(() =>
        expect(
          store.get(stagingModelDerivedAtom).zones.has(ZONES.DELETED),
        ).toBe(false),
      );
      expect(USelection.getZoneIds(store.get(selectionAtom))).toEqual([
        ZONES.KEPT,
      ]);
    });

    it("applies the edits a script hands back to the network", async () => {
      const user = userEvent.setup();
      const startScriptRun = aRunThatSetsTheDiameter();
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      const store = aStoreWithAPipe();
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Run Resize" }));

      await vi.waitFor(() => expect(diameterOf(store)).toEqual(150));
    });

    it("keeps the app from reusing the id of a pattern the script added", async () => {
      const user = userEvent.setup();
      const startScriptRun = vi.fn(({ model }: { model: HydraulicModel }) => ({
        finished: Promise.resolve<ScriptRunOutcome>({
          status: "success",
          currentRunId: null,
          demandAdjustments: { edited: null, switchedTo: null },
          edits: changePatterns(
            model,
            new Map([[9, { id: 9, label: "NIGHT", multipliers: [1] }]]),
          ).bytes,
          selection: null,
          zoomTo: null,
          attachments: [],
          selectionSets: [],
          bookmarks: [],
          usage: [],
        }),
        cancel: vi.fn(),
      }));
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      const store = aStoreWithAPipe();
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Run Resize" }));

      await vi.waitFor(() =>
        expect(
          store.get(stagingModelDerivedAtom).patterns.get(9),
        ).toBeDefined(),
      );
      expect(store.get(modelFactoriesAtom).idPools.newId("pattern")).toEqual(
        10,
      );
    });

    const MAX_DAY: DemandAdjustment = {
      id: "max-day",
      version: "max-day-v1",
      label: "Max day",
      defaultFactor: 1.5,
    };

    const aRunThatHandsBack = (
      {
        edited = null,
        switchedTo = null,
      }: Partial<ScriptDemandAdjustmentChanges>,
      whileRunning: () => void = () => {},
    ) =>
      vi.fn(() => {
        whileRunning();
        return {
          finished: Promise.resolve<ScriptRunOutcome>({
            status: "success",
            currentRunId: null,
            demandAdjustments: { edited, switchedTo },
            edits: null,
            selection: null,
            zoomTo: null,
            attachments: [],
            selectionSets: [],
            bookmarks: [],
            usage: [],
          }),
          cancel: vi.fn(),
        };
      });

    const aRunThatSwitchesTo = (switchedTo: string) =>
      aRunThatHandsBack({ switchedTo });

    const aStoreWithMaxDay = () => {
      const store = aStoreWithAPipe();
      store.set(demandAdjustmentsDerivedAtom, {
        adjustments: [MAX_DAY],
        activeId: BASE_DEMAND_ADJUSTMENT_ID,
      });
      return store;
    };

    it("switches to the demand adjustment a script hands back", async () => {
      const user = userEvent.setup();
      registerScripting({
        readScriptParameters,
        startScriptRun: aRunThatSwitchesTo(MAX_DAY.id),
        exampleScripts: [],
      });
      const store = aStoreWithMaxDay();
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Run Resize" }));

      await vi.waitFor(() =>
        expect(store.get(demandAdjustmentsDerivedAtom).activeId).toEqual(
          MAX_DAY.id,
        ),
      );
    });

    it("does not switch to a demand adjustment deleted while the script ran", async () => {
      const user = userEvent.setup();
      registerScripting({
        readScriptParameters,
        startScriptRun: aRunThatSwitchesTo("deleted"),
        exampleScripts: [],
      });
      const store = aStoreWithMaxDay();
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Run Resize" }));

      await vi.waitFor(() =>
        expect(store.get(dialogAtom)).toEqual({ type: "changeNotApplied" }),
      );
      expect(store.get(demandAdjustmentsDerivedAtom).activeId).toEqual(
        BASE_DEMAND_ADJUSTMENT_ID,
      );
    });

    const PEAK: DemandAdjustment = {
      id: "peak",
      version: "peak-v1",
      label: "Peak",
      defaultFactor: 2,
    };

    const runAndSettle = async (
      store: ReturnType<typeof aStoreWithMaxDay>,
      startScriptRun: ReturnType<typeof aRunThatHandsBack>,
    ) => {
      const user = userEvent.setup();
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      renderPanel(store);
      await user.click(screen.getByRole("button", { name: "Run Resize" }));
      await vi.waitFor(() => expect(startScriptRun).toHaveBeenCalled());
    };

    it("saves the demand adjustments a script edited, versions included", async () => {
      const store = aStoreWithMaxDay();
      const edited = [{ ...MAX_DAY, defaultFactor: 2, version: "max-day-v2" }];

      await runAndSettle(store, aRunThatHandsBack({ edited }));

      await vi.waitFor(() =>
        expect(store.get(demandAdjustmentsDerivedAtom)).toEqual({
          adjustments: edited,
          activeId: BASE_DEMAND_ADJUSTMENT_ID,
        }),
      );
    });

    it("switches to a demand adjustment the script added", async () => {
      const store = aStoreWithMaxDay();

      await runAndSettle(
        store,
        aRunThatHandsBack({
          edited: [MAX_DAY, PEAK],
          switchedTo: PEAK.id,
        }),
      );

      await vi.waitFor(() =>
        expect(store.get(demandAdjustmentsDerivedAtom)).toEqual({
          adjustments: [MAX_DAY, PEAK],
          activeId: PEAK.id,
        }),
      );
    });

    it("deletes the active demand adjustment and runs on the base demands", async () => {
      const store = aStoreWithMaxDay();
      store.set(demandAdjustmentsDerivedAtom, {
        adjustments: [MAX_DAY],
        activeId: MAX_DAY.id,
      });

      await runAndSettle(
        store,
        aRunThatHandsBack({
          edited: [],
          switchedTo: BASE_DEMAND_ADJUSTMENT_ID,
        }),
      );

      await vi.waitFor(() =>
        expect(store.get(demandAdjustmentsDerivedAtom)).toEqual({
          adjustments: [],
          activeId: BASE_DEMAND_ADJUSTMENT_ID,
        }),
      );
    });

    it("keeps demand adjustments changed in the app while the script ran", async () => {
      const store = aStoreWithMaxDay();
      const changedInApp = {
        adjustments: [{ ...MAX_DAY, label: "Max day 2030" }],
        activeId: BASE_DEMAND_ADJUSTMENT_ID,
      };

      await runAndSettle(
        store,
        aRunThatHandsBack(
          {
            edited: [MAX_DAY, PEAK],
            switchedTo: PEAK.id,
          },
          () => store.set(demandAdjustmentsDerivedAtom, changedInApp),
        ),
      );

      await vi.waitFor(() =>
        expect(store.get(dialogAtom)).toEqual({ type: "changeNotApplied" }),
      );
      expect(store.get(demandAdjustmentsDerivedAtom)).toEqual(changedInApp);
    });
  });

  it("renames a script from its actions menu", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    store.set(userScriptsAtom, [
      {
        id: "1",
        name: "Pipe audit",
        source: "console.log(1);",
        apiVersion: 1,
        updatedAt: 0,
      },
    ]);
    renderPanel(store);

    await user.click(
      screen.getByRole("button", { name: "More actions for Pipe audit" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", {
      name: "Value for: Script name",
    });
    await user.clear(input);
    await user.type(input, "Valve audit{Enter}");

    expect(store.get(userScriptsAtom)).toEqual([
      expect.objectContaining({
        id: "1",
        name: "Valve audit",
        source: "console.log(1);",
      }),
    ]);
    expect(screen.getByRole("button", { name: "Valve audit" })).toBeVisible();
  });

  it("deletes a script after confirming", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    store.set(userScriptsAtom, [
      { id: "1", name: "Pipe audit", source: "", apiVersion: 1, updatedAt: 0 },
    ]);
    renderPanel(store);

    await user.click(
      screen.getByRole("button", { name: "More actions for Pipe audit" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(store.get(userScriptsAtom)).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Delete script" }));

    expect(store.get(userScriptsAtom)).toEqual([]);
  });

  it("deletes the open script from the editor and returns to the list", async () => {
    const user = userEvent.setup();
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    store.set(userScriptsAtom, [
      { id: "1", name: "Pipe audit", source: "", apiVersion: 1, updatedAt: 0 },
    ]);
    renderPanel(store);

    await user.click(
      screen.getByRole("button", { name: "More actions for Pipe audit" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete script" }));

    expect(store.get(userScriptsAtom)).toEqual([]);
    expect(screen.getByText("My scripts")).toBeVisible();
  });

  describe("on a free plan", () => {
    beforeEach(() => {
      permissionsRef.current = resolvePermissions("free", false, false, false);
    });

    it("opens a script read-only and offers the paywall instead of running it", async () => {
      const user = userEvent.setup();
      const startScriptRun = vi.fn();
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      const store = aStoreWith([
        {
          id: "1",
          name: "Pipe audit",
          source: "console.log(1);",
          apiVersion: 1,
          updatedAt: 0,
        },
      ]);
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Pipe audit" }));

      expect(screen.getByRole("textbox", { name: "Source" })).toHaveValue(
        "console.log(1);",
      );
      expect(screen.getByRole("textbox", { name: "Source" })).toHaveAttribute(
        "readonly",
      );

      await user.click(screen.getByRole("button", { name: "Run" }));

      expect(startScriptRun).not.toHaveBeenCalled();
      expect(startUpgrade).toHaveBeenLastCalledWith("runScripts");
    });

    it("offers the paywall instead of running a script from its row", async () => {
      const user = userEvent.setup();
      const startScriptRun = vi.fn();
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      const store = aStoreWith([
        {
          id: "1",
          name: "Pipe audit",
          source: "console.log(1);",
          apiVersion: 1,
          updatedAt: 0,
        },
      ]);
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Run Pipe audit" }));

      expect(startScriptRun).not.toHaveBeenCalled();
      expect(startUpgrade).toHaveBeenLastCalledWith("runScripts");
    });

    it("runs an example script", async () => {
      const user = userEvent.setup();
      const startScriptRun = vi.fn().mockReturnValue({
        finished: new Promise(() => {}),
        cancel: vi.fn(),
      });
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [
          {
            id: "select-small-pipes",
            name: "Select small pipes",
            source: "console.log(1);",
            paid: false,
          },
        ],
      });
      const store = aStoreWith([]);
      renderPanel(store);

      await user.click(
        screen.getByRole("button", { name: "Run Select small pipes" }),
      );

      expect(startUpgrade).not.toHaveBeenCalled();
      expect(startScriptRun).toHaveBeenCalledWith(
        expect.objectContaining({ source: "console.log(1);" }),
      );
    });

    it("hides paid examples", () => {
      registerScripting({
        readScriptParameters,
        startScriptRun: vi.fn(),
        exampleScripts: [
          {
            id: "select-small-pipes",
            name: "Select small pipes",
            source: "",
            paid: false,
          },
          {
            id: "network-review",
            name: "Network review report",
            source: "",
            paid: true,
          },
        ],
      });
      renderPanel(aStoreWith([]));

      expect(
        screen.getByRole("button", { name: "Select small pipes" }),
      ).toBeVisible();
      expect(
        screen.queryByRole("button", { name: "Network review report" }),
      ).not.toBeInTheDocument();
    });

    it("offers the paywall instead of creating a script", async () => {
      const user = userEvent.setup();
      const store = aStoreWith([]);
      renderPanel(store);

      await user.click(
        screen.getByRole("button", { name: "Paid feature: Create a script" }),
      );

      expect(startUpgrade).toHaveBeenLastCalledWith("editScripts");
      expect(screen.getByText("My scripts")).toBeVisible();
    });

    it.each(["Rename", "Delete"])(
      "offers the paywall instead of %s from the row menu",
      async (action) => {
        const user = userEvent.setup();
        const store = aStoreWith([
          {
            id: "1",
            name: "Pipe audit",
            source: "",
            apiVersion: 1,
            updatedAt: 0,
          },
        ]);
        renderPanel(store);

        await user.click(
          screen.getByRole("button", { name: "More actions for Pipe audit" }),
        );
        await user.click(screen.getByRole("menuitem", { name: action }));

        expect(startUpgrade).toHaveBeenLastCalledWith("editScripts");
        expect(store.get(userScriptsAtom)).toEqual([
          expect.objectContaining({ id: "1", name: "Pipe audit" }),
        ]);
      },
    );

    it("offers the paywall instead of saving or renaming in the editor", async () => {
      const user = userEvent.setup();
      const store = aStoreWith([
        {
          id: "1",
          name: "Pipe audit",
          source: "",
          apiVersion: 1,
          updatedAt: 0,
        },
      ]);
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Pipe audit" }));
      await user.click(screen.getByRole("button", { name: "Save" }));

      expect(startUpgrade).toHaveBeenLastCalledWith("editScripts");

      startUpgrade.mockClear();
      await user.click(screen.getByRole("button", { name: "Pipe audit" }));

      expect(startUpgrade).toHaveBeenLastCalledWith("editScripts");
    });
  });

  describe("on a free plan with the demo network open", () => {
    beforeEach(() => {
      permissionsRef.current = resolvePermissions("free", false, false, true);
    });

    it("creates, saves and runs a script without the paywall", async () => {
      const user = userEvent.setup();
      const startScriptRun = vi.fn().mockReturnValue({
        finished: new Promise(() => {}),
        cancel: vi.fn(),
      });
      registerScripting({
        readScriptParameters,
        startScriptRun,
        exampleScripts: [],
      });
      const store = aStoreWith([]);
      renderPanel(store);

      await user.click(screen.getByRole("button", { name: "Create a script" }));
      await user.clear(screen.getByRole("textbox", { name: "Source" }));
      await user.type(
        screen.getByRole("textbox", { name: "Source" }),
        "console.log(2);",
      );
      await user.click(screen.getByRole("button", { name: "Save" }));
      await user.click(screen.getByRole("button", { name: "Run" }));

      expect(startUpgrade).not.toHaveBeenCalled();
      expect(store.get(userScriptsAtom)).toEqual([
        expect.objectContaining({ source: "console.log(2);" }),
      ]);
      expect(startScriptRun).toHaveBeenCalledWith(
        expect.objectContaining({ source: "console.log(2);" }),
      );
    });
  });

  describe("with script parameters", () => {
    const SOURCE = "parameters({ ... }); // renew";
    const READINGS: Record<string, ScriptParametersReading> = {
      [SOURCE]: {
        status: "valid",
        parameters: [
          {
            key: "minDiameter",
            type: "number",
            label: "Minimum diameter",
            description: "In the project's diameter unit",
            default: 100,
            options: null,
            optional: false,
          },
          {
            key: "tag",
            type: "text",
            label: "Tag",
            description: null,
            default: "renewal",
            options: null,
            optional: true,
          },
          {
            key: "zone",
            type: "text",
            label: "Zone",
            description: null,
            default: null,
            options: null,
            optional: false,
          },
          {
            key: "dryRun",
            type: "boolean",
            label: "Dry run",
            description: null,
            default: true,
          },
        ],
      },
      [`${SOURCE}!`]: {
        status: "valid",
        parameters: [
          {
            key: "zone",
            type: "text",
            label: "Zone",
            description: null,
            default: "SOUTH",
            options: null,
            optional: false,
          },
        ],
      },
      "parameters(spec);": {
        status: "invalid",
        message: "parameters() takes one object",
        line: 3,
      },
    };

    const startScriptRun = vi.fn();

    beforeEach(() => {
      stubFeaturesOn(["FLAG_SCRIPT_PARAMETERS"]);
      startScriptRun.mockReset().mockReturnValue({
        finished: new Promise(() => {}),
        cancel: vi.fn(),
      });
      registerScripting({
        readScriptParameters: (source) =>
          READINGS[source] ?? { status: "none" },
        startScriptRun,
        exampleScripts: [],
      });
    });

    const openScript = async (source: string) => {
      const user = userEvent.setup();
      renderPanel(
        aStoreWith([
          { id: "1", name: "Renew", source, apiVersion: 1, updatedAt: 0 },
        ]),
      );
      await user.click(screen.getByRole("button", { name: "Renew" }));
      return user;
    };

    const openEditor = async (source: string) => {
      const user = await openScript(source);
      await user.click(screen.getByRole("button", { name: "Edit" }));
      return user;
    };

    const runButton = () => screen.getByRole("button", { name: "Run" });

    it("shows a field for each parameter, filled with its default", async () => {
      await openScript(SOURCE);

      expect(screen.getByLabelText("Value for: Minimum diameter")).toHaveValue(
        "100",
      );
      expect(screen.getByLabelText("Value for: Tag")).toHaveValue("renewal");
      expect(screen.getByLabelText("Value for: Zone")).toHaveValue("");
      expect(screen.getByLabelText("Dry run")).toBeChecked();
      expect(
        screen.getByRole("button", {
          name: "About Minimum diameter: In the project's diameter unit",
        }),
      ).toBeVisible();
    });

    it("hands the run the values entered, null for a cleared optional one", async () => {
      const user = await openScript(SOURCE);

      await user.clear(screen.getByLabelText("Value for: Minimum diameter"));
      await user.type(
        screen.getByLabelText("Value for: Minimum diameter"),
        "150.5",
      );
      await user.clear(screen.getByLabelText("Value for: Tag"));
      await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");
      await user.click(screen.getByLabelText("Dry run"));
      await user.click(runButton());

      expect(startScriptRun).toHaveBeenCalledWith(
        expect.objectContaining({
          parameterValues: {
            minDiameter: 150.5,
            tag: null,
            zone: "NORTH",
            dryRun: false,
          },
        }),
      );
    });

    it("leaves untouched parameters out, so the script takes their defaults", async () => {
      const user = await openScript(SOURCE);

      await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");
      await user.click(runButton());

      expect(startScriptRun).toHaveBeenCalledWith(
        expect.objectContaining({ parameterValues: { zone: "NORTH" } }),
      );
    });

    it("shows the default as a placeholder when a required value is cleared", async () => {
      const user = await openScript(SOURCE);

      await user.clear(screen.getByLabelText("Value for: Minimum diameter"));

      expect(
        screen.getByLabelText("Value for: Minimum diameter"),
      ).toHaveAttribute("placeholder", "100");
    });

    describe("with assets", () => {
      const IDS = { J1: 1, J2: 2, P1: 3, P2: 4 };

      const openWithSelection = async (
        selectedIds: number[],
        overrides: Partial<{
          type: "asset" | "assets";
          startsFromSelection: boolean;
          optional: boolean;
        }> = {},
      ) => {
        registerScripting({
          readScriptParameters: () => ({
            status: "valid",
            parameters: [
              {
                key: "pipes",
                type: "assets",
                label: "Pipes to close",
                description: null,
                types: ["pipe"],
                startsFromSelection: true,
                optional: false,
                ...overrides,
              },
            ],
          }),
          startScriptRun,
          exampleScripts: [],
        });
        const user = userEvent.setup();
        const store = setInitialState({
          hydraulicModel: HydraulicModelBuilder.with()
            .aJunction(IDS.J1)
            .aJunction(IDS.J2)
            .aPipe(IDS.P1, {
              label: "P1",
              startNodeId: IDS.J1,
              endNodeId: IDS.J2,
            })
            .aPipe(IDS.P2, {
              label: "P2",
              startNodeId: IDS.J1,
              endNodeId: IDS.J2,
            })
            .build(),
        });
        store.set(userScriptsAtom, [
          {
            id: "1",
            name: "Close",
            source: "close",
            apiVersion: 1,
            updatedAt: 0,
          },
        ]);
        store.set(selectionAtom, USelection.fromAssetIds(selectedIds));
        renderPanel(store);
        await user.click(screen.getByRole("button", { name: "Close" }));
        const select = (ids: number[]) =>
          act(() => store.set(selectionAtom, USelection.fromAssetIds(ids)));
        return { user, select, store };
      };

      const field = () =>
        screen.getByRole("combobox", { name: "Value for: Pipes to close" });
      const choose = async (user: UserEvent, name: string) => {
        await user.click(field());
        await user.click(screen.getByRole("button", { name }));
      };

      const expectRunWith = (pipes: unknown) =>
        expect(startScriptRun).toHaveBeenCalledWith(
          expect.objectContaining({ parameterValues: { pipes } }),
        );

      it("starts with the selected assets it accepts", async () => {
        const { user } = await openWithSelection([IDS.J1, IDS.P1, IDS.P2]);

        expect(field()).toHaveTextContent("2 pipes");
        await user.click(runButton());

        expectRunWith({
          assetIds: [IDS.P1, IDS.P2],
          customerPointIds: [],
        });
      });

      it("keeps its assets when the selection changes, until told to use it", async () => {
        const { user, select } = await openWithSelection([IDS.P1, IDS.P2]);

        select([IDS.P2]);
        expect(field()).toHaveTextContent("2 pipes");

        await choose(user, "Use selection (1 pipe)");
        expect(field()).toHaveTextContent("1 pipe");
        await user.click(runButton());

        expectRunWith({ assetIds: [IDS.P2], customerPointIds: [] });
      });

      it("starts empty when the selection could be meant for another parameter", async () => {
        const { user } = await openWithSelection([IDS.P1], {
          startsFromSelection: false,
        });

        expect(field()).toHaveTextContent("Select...");
        await user.click(runButton());

        expect(startScriptRun).not.toHaveBeenCalled();
        expect(field()).toHaveFocus();
        expect(field()).toHaveAccessibleDescription(
          'Required. Select pipes on the map, then choose "Use selection".',
        );
      });

      it("cannot use a selection with nothing it accepts", async () => {
        const { user } = await openWithSelection([IDS.J1]);

        expect(field()).toHaveTextContent("Select...");
        await choose(user, "Use selection (no pipes selected)");
        expect(
          screen.getByRole("button", {
            name: "Use selection (no pipes selected)",
          }),
        ).toHaveAttribute("aria-disabled", "true");
        expect(field()).toHaveTextContent("Select...");
      });

      it("hands the run null for an optional one that is cleared", async () => {
        const { user } = await openWithSelection([IDS.P1], { optional: true });

        await choose(user, "None");
        expect(field()).toHaveTextContent("Optional");
        await user.click(runButton());

        expectRunWith(null);
      });

      it("goes back to the selection it was opened with when reset", async () => {
        const { user, select } = await openWithSelection([IDS.P1, IDS.P2]);

        select([IDS.P1]);
        await choose(user, "Use selection (1 pipe)");
        await user.click(screen.getByRole("button", { name: "More actions" }));
        await user.click(
          screen.getByRole("menuitem", { name: "Reset to defaults" }),
        );

        expect(field()).toHaveTextContent("2 pipes");
      });

      it("leaves out a pipe deleted meanwhile, until the delete is undone", async () => {
        const { user, store } = await openWithSelection([IDS.P1, IDS.P2]);
        const { result } = renderHook(
          () => ({ ...useModelTransaction(), ...useUndoableTransactions() }),
          {
            wrapper: ({ children }: { children: React.ReactNode }) => (
              <JotaiProvider store={store}>{children}</JotaiProvider>
            ),
          },
        );

        act(() => {
          result.current.transact(() =>
            deleteAssets(store.get(stagingModelDerivedAtom), {
              assetIds: [IDS.P1],
            }),
          );
        });
        expect(field()).toHaveTextContent("1 pipe");

        act(() => {
          result.current.historyControl("undo");
        });
        expect(field()).toHaveTextContent("2 pipes");

        act(() => {
          result.current.transact(() =>
            deleteAssets(store.get(stagingModelDerivedAtom), {
              assetIds: [IDS.P1, IDS.P2],
            }),
          );
        });
        expect(field()).toHaveTextContent("Select...");
        await user.click(runButton());
        expect(startScriptRun).not.toHaveBeenCalled();
      });

      describe("choosing a single one", () => {
        const openSingle = (selectedIds: number[]) =>
          openWithSelection(selectedIds, { type: "asset" });
        it("starts with the selected asset when only one fits", async () => {
          await openSingle([IDS.J1, IDS.P1]);

          expect(field()).toHaveTextContent("P1");
        });

        it("starts empty when several fit", async () => {
          const { user } = await openSingle([IDS.P1, IDS.P2]);

          expect(field()).toHaveTextContent("Select...");
          await user.click(runButton());

          expect(startScriptRun).not.toHaveBeenCalled();
          expect(field()).toHaveFocus();
          expect(field()).toHaveAccessibleDescription("Required");
        });

        it("takes one from the list of those it accepts", async () => {
          const { user, store } = await openSingle([]);

          await user.click(field());
          expect(
            screen.getAllByRole("option").map((option) => option.textContent),
          ).toEqual(["P1", "P2"]);
          await user.hover(screen.getByRole("option", { name: "P2" }));
          expect(store.get(highlightsAtom)).toEqual([
            { type: "asset", assetId: IDS.P2 },
          ]);
          await user.click(screen.getByRole("option", { name: "P2" }));

          expect(store.get(highlightsAtom)).toEqual([]);
          expect(field()).toHaveTextContent("P2");
          await user.click(runButton());

          expectRunWith({ assetIds: [IDS.P2], customerPointIds: [] });
        });

        it("uses the selection when it holds only one", async () => {
          const { user, select } = await openSingle([]);

          select([IDS.J1, IDS.P2]);
          await choose(user, "Use selection (P2)");

          expect(field()).toHaveTextContent("P2");
        });

        it("cannot use a selection of several", async () => {
          const { user } = await openSingle([IDS.P1, IDS.P2]);

          await user.click(field());

          expect(
            screen.getByRole("button", {
              name: "Use selection (2 pipes selected)",
            }),
          ).toHaveAttribute("aria-disabled", "true");
        });
      });

      it("starts again from the selection when the script is reopened", async () => {
        const { user, select } = await openWithSelection([IDS.P1, IDS.P2]);

        select([IDS.P1]);
        await user.click(screen.getByRole("button", { name: /back/i }));
        await user.click(screen.getByRole("button", { name: "Close" }));

        expect(field()).toHaveTextContent("1 pipe");
      });
    });

    describe("with a quantity", () => {
      const openWithUnits = async (units: UnitsSpec) => {
        registerScripting({
          readScriptParameters: (_source, { diameter }) => ({
            status: "valid",
            parameters: [
              {
                key: "mainDiameter",
                type: "diameter",
                label: "Main diameter",
                description: null,
                default: diameter === "in" ? 12 : 300,
                options: null,
                unit: diameter,
                optional: false,
              },
            ],
          }),
          startScriptRun,
          exampleScripts: [],
        });
        const user = userEvent.setup();
        const store = aStoreWith([
          {
            id: "1",
            name: "Trace",
            source: "trace",
            apiVersion: 1,
            updatedAt: 0,
          },
        ]);
        store.set(projectSettingsAtom, {
          ...store.get(projectSettingsAtom),
          units,
        });
        renderPanel(store);
        await user.click(screen.getByRole("button", { name: "Trace" }));
        return user;
      };

      it.each([
        ["mm", presets.LPS.units, "300"],
        ["in", presets.GPM.units, "12"],
      ])("shows it in the project's unit, %s", async (unit, units, value) => {
        await openWithUnits(units);

        expect(screen.getByText(`Main diameter (${unit})`)).toBeVisible();
        expect(
          screen.getByLabelText(`Value for: Main diameter (${unit})`),
        ).toHaveValue(value);
      });

      it("hands the run the number entered", async () => {
        const user = await openWithUnits(presets.GPM.units);
        const field = screen.getByLabelText("Value for: Main diameter (in)");

        await user.clear(field);
        expect(field).toHaveAttribute("placeholder", "12");
        await user.type(field, "8");
        await user.click(runButton());

        expect(startScriptRun).toHaveBeenCalledWith(
          expect.objectContaining({ parameterValues: { mainDiameter: 8 } }),
        );
      });
    });

    describe("with options", () => {
      const openWithOptions = async (parameter: ScriptParameter) => {
        registerScripting({
          readScriptParameters: () => ({
            status: "valid",
            parameters: [parameter],
          }),
          startScriptRun,
          exampleScripts: [],
        });
        const user = userEvent.setup();
        renderPanel(
          aStoreWith([
            {
              id: "1",
              name: "Trace",
              source: "trace",
              apiVersion: 1,
              updatedAt: 0,
            },
          ]),
        );
        await user.click(screen.getByRole("button", { name: "Trace" }));
        return user;
      };

      const percent: ScriptParameter = {
        key: "percent",
        type: "number",
        label: "Increase",
        description: null,
        default: 50,
        options: [20, 40, 50, 80],
        optional: false,
      };
      const kind: ScriptParameter = {
        key: "kind",
        type: "text",
        label: "Kind",
        description: null,
        default: null,
        options: [
          { value: "pipe", label: "Pipes" },
          { value: "pump", label: "Pumps" },
        ],
        optional: false,
      };

      const dropdown = (label: string) =>
        screen.getByRole("combobox", { name: `Value for: ${label}` });

      const expectRunWith = (parameterValues: object) =>
        expect(startScriptRun).toHaveBeenCalledWith(
          expect.objectContaining({ parameterValues }),
        );

      it("starts with the default and hands the run the option chosen", async () => {
        const user = await openWithOptions(percent);

        expect(dropdown("Increase")).toHaveTextContent("50");
        await user.click(dropdown("Increase"));
        await user.click(screen.getByRole("option", { name: "80" }));
        await user.click(runButton());

        expectRunWith({ percent: 80 });
      });

      it("asks for a choice when there is no default", async () => {
        const user = await openWithOptions(kind);

        await user.click(runButton());
        expect(startScriptRun).not.toHaveBeenCalled();
        expect(dropdown("Kind")).toHaveFocus();
        expect(dropdown("Kind")).toHaveAccessibleDescription("Required");

        await user.click(dropdown("Kind"));
        await user.click(screen.getByRole("option", { name: "Pumps" }));
        await user.click(runButton());

        expectRunWith({ kind: "pump" });
      });

      it("can be cleared when optional", async () => {
        const user = await openWithOptions({ ...percent, optional: true });

        await user.click(dropdown("Increase"));
        await user.click(screen.getByRole("button", { name: "None" }));
        expect(dropdown("Increase")).toHaveTextContent("Optional");
        await user.click(runButton());

        expectRunWith({ percent: null });
      });
    });

    describe("with library items", () => {
      const openWithLibrary = async (parameter: ScriptParameter) => {
        registerScripting({
          readScriptParameters: () => ({
            status: "valid",
            parameters: [parameter],
          }),
          startScriptRun,
          exampleScripts: [],
        });
        const user = userEvent.setup();
        const store = setInitialState({
          hydraulicModel: HydraulicModelBuilder.with()
            .aPumpCurve({ id: 1, label: "LIFT", points: [{ x: 1, y: 1 }] })
            .aCurve({ id: 2, label: "BASIN", type: "volume", points: [] })
            .aDemandPattern(3, "DAILY", [1])
            .aPipeMaterial({ label: "PVC", entries: [] })
            .build(),
        });
        store.set(userScriptsAtom, [
          {
            id: "1",
            name: "Renew",
            source: "renew",
            apiVersion: 1,
            updatedAt: 0,
          },
        ]);
        renderPanel(store);
        await user.click(screen.getByRole("button", { name: "Renew" }));
        return { user, store };
      };

      const common = {
        key: "item",
        label: "Item",
        description: null,
        optional: false,
      };
      const dropdown = () =>
        screen.getByRole("combobox", { name: "Value for: Item" });
      const optionNames = () =>
        screen.getAllByRole("option").map((option) => option.textContent);

      it("lists the ones it accepts and hands the run the one chosen", async () => {
        const { user } = await openWithLibrary({
          ...common,
          type: "curve",
          itemTypes: ["pump"],
        });

        await user.click(runButton());
        expect(startScriptRun).not.toHaveBeenCalled();
        expect(dropdown()).toHaveFocus();

        await user.click(dropdown());
        expect(optionNames()).toEqual(["LIFT"]);
        await user.click(screen.getByRole("option", { name: "LIFT" }));
        await user.click(runButton());

        expect(startScriptRun).toHaveBeenCalledWith(
          expect.objectContaining({ parameterValues: { item: 1 } }),
        );
      });

      it.each<[ScriptParameter, string, object]>([
        [
          { ...common, type: "curve", itemTypes: ["efficiency"] },
          "Open pump library...",
          { type: "pumpLibrary", initialSection: "efficiency" },
        ],
        [
          { ...common, type: "curve", itemTypes: null },
          "Open curve library...",
          { type: "curveLibrary" },
        ],
        [
          { ...common, type: "pattern", itemTypes: ["demand"] },
          "Open pattern library...",
          { type: "patternsLibrary", initialSection: "demand" },
        ],
        [
          { ...common, type: "pipeMaterial" },
          "Open pipe library...",
          { type: "pipeLibrary" },
        ],
      ])("opens the library of %o", async (parameter, action, dialog) => {
        const { user, store } = await openWithLibrary(parameter);

        await user.click(dropdown());
        await user.click(screen.getByRole("button", { name: action }));

        expect(store.get(dialogAtom)).toMatchObject(dialog);
      });

      it("offers a material added to the library, and drops one deleted", async () => {
        const { user, store } = await openWithLibrary({
          ...common,
          type: "pipeMaterial",
        });
        const setMaterials = (labels: string[]) =>
          act(() => {
            setInitialState({
              store,
              hydraulicModel: labels
                .reduce(
                  (builder, label) =>
                    builder.aPipeMaterial({ label, entries: [] }),
                  HydraulicModelBuilder.with(),
                )
                .build(),
            });
          });

        setMaterials(["PVC", "PE100"]);
        await user.click(dropdown());
        await user.click(screen.getByRole("option", { name: "PE100" }));
        expect(dropdown()).toHaveTextContent("PE100");

        setMaterials(["PVC"]);
        expect(dropdown()).toHaveTextContent("Select...");
        expect(dropdown()).toHaveAccessibleDescription("Required");
      });
    });

    describe("resetting to the defaults", () => {
      const resetItem = async (user: UserEvent) => {
        await user.click(screen.getByRole("button", { name: "More actions" }));
        return screen.getByRole("menuitem", { name: "Reset to defaults" });
      };

      it.each([
        ["parameters view", openScript],
        ["editor", openEditor],
      ])("puts every value back from the %s", async (_, open) => {
        const user = await open(SOURCE);
        const diameter = screen.getByLabelText("Value for: Minimum diameter");

        await user.clear(diameter);
        await user.type(diameter, "250");
        await user.clear(screen.getByLabelText("Value for: Tag"));
        await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");
        await user.click(screen.getByLabelText("Dry run"));
        await user.click(await resetItem(user));

        expect(diameter).toHaveValue("100");
        expect(screen.getByLabelText("Value for: Tag")).toHaveValue("renewal");
        expect(screen.getByLabelText("Value for: Zone")).toHaveValue("");
        expect(screen.getByLabelText("Dry run")).toBeChecked();
      });

      it("is unavailable until a value changes", async () => {
        const user = await openScript(SOURCE);

        expect(await resetItem(user)).toHaveAttribute("aria-disabled", "true");
      });
    });

    it("marks a required value without a default", async () => {
      await openScript(SOURCE);

      expect(
        screen.getByLabelText("Value for: Zone"),
      ).toHaveAccessibleDescription("Required");
      expect(runButton()).toBeEnabled();
    });

    it("focuses the missing value instead of running", async () => {
      const user = await openScript(SOURCE);

      await user.click(runButton());

      expect(startScriptRun).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Value for: Zone")).toHaveFocus();
    });

    it("runs once the missing value is filled in", async () => {
      const user = await openScript(SOURCE);

      await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");
      await user.click(runButton());

      expect(startScriptRun).toHaveBeenCalledWith(
        expect.objectContaining({ parameterValues: { zone: "NORTH" } }),
      );
    });

    it("ignores characters that cannot be part of a number", async () => {
      const user = await openScript(SOURCE);

      await user.type(
        screen.getByLabelText("Value for: Minimum diameter"),
        "x",
      );

      expect(screen.getByLabelText("Value for: Minimum diameter")).toHaveValue(
        "100",
      );
    });

    it("puts back the last number when what was typed cannot be read", async () => {
      const user = await openScript(SOURCE);

      await user.type(
        screen.getByLabelText("Value for: Minimum diameter"),
        "1-2",
      );
      await user.tab();

      expect(screen.getByLabelText("Value for: Minimum diameter")).toHaveValue(
        "100",
      );
    });

    it("resets the values entered when the declaration changes", async () => {
      const user = await openEditor(SOURCE);
      await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");

      await user.type(screen.getByRole("textbox", { name: "Source" }), "!");

      expect(screen.getByLabelText("Value for: Zone")).toHaveValue("SOUTH");
    });

    it("shows a declaration it cannot read, and blocks the run", async () => {
      await openScript("parameters(spec);");

      expect(screen.getByRole("alert")).toHaveTextContent(
        "Line 3: parameters() takes one object",
      );
      expect(runButton()).toBeDisabled();
    });

    it("shows no parameters for a script that declares none", async () => {
      await openScript("console.log(1);");

      expect(
        screen.queryByRole("region", { name: "Parameters" }),
      ).not.toBeInTheDocument();
      expect(runButton()).toBeEnabled();
    });

    it("shows no parameters with the feature off", async () => {
      stubFeatureOff("FLAG_SCRIPT_PARAMETERS");

      await openScript(SOURCE);

      expect(
        screen.queryByLabelText("Value for: Zone"),
      ).not.toBeInTheDocument();
      expect(runButton()).toBeEnabled();
    });

    describe("with an example", () => {
      const openExample = async () => {
        registerScripting({
          readScriptParameters: (source) =>
            source.includes("parameters({")
              ? READINGS[SOURCE]
              : { status: "none" },
          startScriptRun,
          exampleScripts: [
            {
              id: "select-small-pipes",
              name: "Select small pipes",
              source: "console.log(1);",
              paid: false,
            },
          ],
        });
        const user = userEvent.setup();
        renderPanel(aStoreWith([]));
        await user.click(
          screen.getByRole("button", { name: "Select small pipes" }),
        );
      };

      it("opens the version that declares parameters", async () => {
        await openExample();

        expect(screen.getByLabelText("Value for: Zone")).toBeVisible();
      });

      it("opens the version without them with the feature off", async () => {
        stubFeatureOff("FLAG_SCRIPT_PARAMETERS");

        await openExample();

        expect(screen.getByRole("textbox", { name: "Source" })).toHaveValue(
          "console.log(1);",
        );
      });
    });

    describe("with the scripting assistant", () => {
      beforeEach(() => {
        assistantRef.current = { writeScript: () => new Promise(() => {}) };
      });

      afterEach(() => {
        assistantRef.current = null;
      });

      it("starts with the assistant collapsed when the script has parameters", async () => {
        await openEditor(SOURCE);

        expect(
          screen.queryByRole("textbox", { name: "Describe a change" }),
        ).not.toBeInTheDocument();
        expect(screen.getByLabelText("Value for: Zone")).toBeVisible();
      });

      it("keeps the assistant as it was for a script without parameters", async () => {
        await openScript("console.log(1);");

        expect(
          screen.getByRole("textbox", { name: "Describe a change" }),
        ).toBeVisible();
      });

      it("focuses the missing value from the footer's run", async () => {
        const user = await openEditor(SOURCE);

        await user.click(runButton());

        expect(startScriptRun).not.toHaveBeenCalled();
        expect(screen.getByLabelText("Value for: Zone")).toHaveFocus();
      });
    });

    it("opens a collapsed parameters section to focus the missing value", async () => {
      const user = await openEditor(SOURCE);
      await user.click(screen.getByRole("button", { name: "Parameters" }));
      expect(
        screen.queryByLabelText("Value for: Zone"),
      ).not.toBeInTheDocument();

      await user.click(runButton());

      expect(startScriptRun).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Value for: Zone")).toHaveFocus();
    });

    describe("opening a script from the list", () => {
      const aStoreWithScripts = () =>
        aStoreWith([
          {
            id: "1",
            name: "Renew",
            source: SOURCE,
            apiVersion: 1,
            updatedAt: 0,
          },
          {
            id: "2",
            name: "Count",
            source: "console.log(1);",
            apiVersion: 1,
            updatedAt: 0,
          },
          {
            id: "3",
            name: "Broken",
            source: "parameters(spec);",
            apiVersion: 1,
            updatedAt: 0,
          },
          {
            id: "4",
            name: "Empty",
            source: "parameters({});",
            apiVersion: 1,
            updatedAt: 0,
          },
        ]);

      beforeEach(() => {
        registerScripting({
          readScriptParameters: (source) =>
            source === "parameters({});"
              ? { status: "valid", parameters: [] }
              : (READINGS[source] ?? { status: "none" }),
          startScriptRun,
          exampleScripts: [],
        });
      });

      const isInParametersView = () =>
        screen.queryByRole("button", { name: "Edit" }) !== null &&
        screen.queryByRole("textbox", { name: "Source" }) === null;

      it("opens the parameters view for a script with parameters", async () => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());

        await user.click(screen.getByRole("button", { name: "Renew" }));

        expect(isInParametersView()).toBe(true);
        expect(screen.getByRole("heading", { name: "Renew" })).toBeVisible();
        expect(screen.getByLabelText("Value for: Zone")).toBeVisible();
        expect(
          screen.queryByRole("button", { name: "Scripting API" }),
        ).not.toBeInTheDocument();
      });

      it.each([
        ["no parameters", "Count"],
        ["an empty declaration", "Empty"],
        ["a declaration it cannot read", "Broken"],
      ])("opens the editor for a script with %s", async (_, name) => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());

        await user.click(screen.getByRole("button", { name }));

        expect(screen.getByRole("textbox", { name: "Source" })).toBeVisible();
      });

      it("opens the parameters view instead of running a script with parameters", async () => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());

        await user.click(screen.getByRole("button", { name: "Run Renew" }));

        expect(startScriptRun).not.toHaveBeenCalled();
        expect(isInParametersView()).toBe(true);
      });

      it("opens the editor instead of running a script whose declaration it cannot read", async () => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());

        await user.click(screen.getByRole("button", { name: "Run Broken" }));

        expect(startScriptRun).not.toHaveBeenCalled();
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Line 3: parameters() takes one object",
        );
      });

      it.each([
        ["no parameters", "Count", "console.log(1);"],
        ["an empty declaration", "Empty", "parameters({});"],
      ])(
        "runs a script with %s straight from the list",
        async (_, name, source) => {
          const user = userEvent.setup();
          renderPanel(aStoreWithScripts());

          await user.click(screen.getByRole("button", { name: `Run ${name}` }));

          expect(startScriptRun).toHaveBeenCalledWith(
            expect.objectContaining({ source, parameterValues: {} }),
          );
          expect(screen.getByText("My scripts")).toBeVisible();
        },
      );

      it("runs from the parameters view with the values entered", async () => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());
        await user.click(screen.getByRole("button", { name: "Run Renew" }));

        await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");
        await user.click(runButton());

        expect(startScriptRun).toHaveBeenCalledWith(
          expect.objectContaining({
            source: SOURCE,
            parameterValues: { zone: "NORTH" },
          }),
        );
      });

      it("keeps the values entered through a visit to the editor", async () => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());
        await user.click(screen.getByRole("button", { name: "Renew" }));
        await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");

        await user.click(screen.getByRole("button", { name: "Edit" }));

        expect(screen.getByRole("textbox", { name: "Source" })).toBeVisible();
        expect(screen.getByLabelText("Value for: Zone")).toHaveValue("NORTH");

        await user.click(screen.getByRole("button", { name: "Back" }));

        expect(isInParametersView()).toBe(true);
        expect(screen.getByLabelText("Value for: Zone")).toHaveValue("NORTH");
      });

      it("returns to the saved script's parameters after discarding changes in the editor", async () => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());
        await user.click(screen.getByRole("button", { name: "Renew" }));
        await user.click(screen.getByRole("button", { name: "Edit" }));
        await user.type(screen.getByRole("textbox", { name: "Source" }), "!");

        await user.click(screen.getByRole("button", { name: "Back" }));
        await user.click(
          screen.getByRole("button", { name: "Discard changes" }),
        );

        expect(isInParametersView()).toBe(true);
        expect(
          screen.getByLabelText("Value for: Minimum diameter"),
        ).toBeVisible();
      });

      it("returns to the list when the saved script no longer has parameters", async () => {
        const user = userEvent.setup();
        const store = aStoreWithScripts();
        renderPanel(store);
        await user.click(screen.getByRole("button", { name: "Renew" }));
        await user.click(screen.getByRole("button", { name: "Edit" }));
        await user.clear(screen.getByRole("textbox", { name: "Source" }));
        await user.type(
          screen.getByRole("textbox", { name: "Source" }),
          "console.log(2);",
        );
        await user.click(screen.getByRole("button", { name: "Save" }));

        await user.click(screen.getByRole("button", { name: "Back" }));

        expect(screen.getByText("My scripts")).toBeVisible();
      });

      it("returns to the list from the parameters view", async () => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());
        await user.click(screen.getByRole("button", { name: "Renew" }));

        await user.click(screen.getByRole("button", { name: "Back" }));

        expect(screen.getByText("My scripts")).toBeVisible();
      });

      it("deletes the script from the parameters view, below the reset", async () => {
        const user = userEvent.setup();
        const store = aStoreWithScripts();
        renderPanel(store);
        await user.click(screen.getByRole("button", { name: "Renew" }));

        await user.click(screen.getByRole("button", { name: "More actions" }));
        expect(
          screen.getAllByRole("menuitem").map((item) => item.textContent),
        ).toEqual(["Reset to defaults", "Delete"]);
        await user.click(screen.getByRole("menuitem", { name: "Delete" }));
        await user.click(screen.getByRole("button", { name: "Delete script" }));

        expect(
          store.get(userScriptsAtom).map((script) => script.name),
        ).not.toContain("Renew");
        expect(screen.getByText("My scripts")).toBeVisible();
      });

      it("opens the editor directly from the row's edit action", async () => {
        const user = userEvent.setup();
        renderPanel(aStoreWithScripts());

        await user.click(
          screen.getByRole("button", { name: "More actions for Renew" }),
        );
        await user.click(screen.getByRole("menuitem", { name: "Edit" }));

        expect(screen.getByRole("textbox", { name: "Source" })).toBeVisible();
      });
    });

    describe("on a free plan", () => {
      beforeEach(() => {
        permissionsRef.current = resolvePermissions(
          "free",
          false,
          false,
          false,
        );
      });

      it.each([
        ["parameters view", openScript],
        ["editor", openEditor],
      ])(
        "offers the paywall instead of asking for missing values in the %s",
        async (_, open) => {
          const user = await open(SOURCE);

          expect(screen.queryByText("Required")).not.toBeInTheDocument();

          await user.click(runButton());

          expect(startScriptRun).not.toHaveBeenCalled();
          expect(startUpgrade).toHaveBeenLastCalledWith("runScripts");
        },
      );

      it.each([
        ["parameters view", openScript],
        ["editor", openEditor],
      ])(
        "offers the paywall instead of changing a value in the %s",
        async (_, open) => {
          const user = await open(SOURCE);

          for (const label of ["Minimum diameter", "Zone", "Dry run"]) {
            startUpgrade.mockClear();
            await user.click(
              screen.getByRole("button", { name: `Paid feature: ${label}` }),
            );
            expect(startUpgrade).toHaveBeenLastCalledWith("runScripts");
          }

          expect(screen.getByLabelText("Dry run")).toBeChecked();
          await user.click(
            screen.getByRole("button", { name: "More actions" }),
          );
          expect(
            screen.getByRole("menuitem", { name: "Reset to defaults" }),
          ).toHaveAttribute("aria-disabled", "true");
        },
      );

      it("offers the paywall from the row instead of opening the parameters", async () => {
        const user = userEvent.setup();
        renderPanel(
          aStoreWith([
            {
              id: "1",
              name: "Renew",
              source: SOURCE,
              apiVersion: 1,
              updatedAt: 0,
            },
          ]),
        );

        await user.click(screen.getByRole("button", { name: "Run Renew" }));

        expect(startUpgrade).toHaveBeenLastCalledWith("runScripts");
        expect(screen.getByText("My scripts")).toBeVisible();
      });

      it("offers the paywall instead of deleting the script", async () => {
        const user = await openScript(SOURCE);

        await user.click(screen.getByRole("button", { name: "More actions" }));
        await user.click(screen.getByRole("menuitem", { name: "Delete" }));

        expect(startUpgrade).toHaveBeenLastCalledWith("editScripts");
      });

      it("lets an example's values be changed and run", async () => {
        const user = userEvent.setup();
        registerScripting({
          readScriptParameters: (source) =>
            source.includes("parameters({")
              ? READINGS[SOURCE]
              : { status: "none" },
          startScriptRun,
          exampleScripts: [
            {
              id: "select-small-pipes",
              name: "Select small pipes",
              source: SOURCE,
              paid: false,
            },
          ],
        });
        renderPanel(aStoreWith([]));

        await user.click(
          screen.getByRole("button", { name: "Run Select small pipes" }),
        );
        await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");
        await user.click(runButton());

        expect(startUpgrade).not.toHaveBeenCalled();
        expect(startScriptRun).toHaveBeenCalledWith(
          expect.objectContaining({ parameterValues: { zone: "NORTH" } }),
        );
      });
    });

    it("forgets the values entered once the script is closed", async () => {
      const user = await openScript(SOURCE);
      await user.type(screen.getByLabelText("Value for: Zone"), "NORTH");

      await user.click(screen.getByRole("button", { name: "Back" }));
      await user.click(screen.getByRole("button", { name: "Renew" }));

      expect(screen.getByLabelText("Value for: Zone")).toHaveValue("");
    });
  });

  const aStoreWith = (scripts: UserScript[]) => {
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().build(),
    });
    store.set(userScriptsAtom, scripts);
    return store;
  };

  const renderPanel = (store: Store) =>
    render(
      <AuthMockProvider isSignedIn>
        <CommandContainer store={store}>
          <TooltipProvider>
            <ScriptsPanel />
          </TooltipProvider>
        </CommandContainer>
      </AuthMockProvider>,
    );
});
