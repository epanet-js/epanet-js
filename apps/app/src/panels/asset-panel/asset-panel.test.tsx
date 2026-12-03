import {
  render,
  renderHook,
  screen,
  waitFor,
  act,
} from "@testing-library/react";
import { selectionAtom } from "src/state/selection";
import { projectSettingsAtom } from "src/state/project-settings";
import {
  SimulationState,
  initialSimulationState,
  simulationStepAtom,
} from "src/state/simulation";
import { branchStateAtom } from "src/state/branch-state";
import { LabelManager, Valve } from "@epanet-js/hydraulic-model";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { SessionHistory } from "src/lib/persistence/session-history";
import { Store } from "src/state";
import { Provider as JotaiProvider, createStore } from "jotai";
import { HydraulicModel, Pipe, Pump } from "src/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { createMockResultsReader, SimulationData } from "src/__helpers__/state";
import { PersistenceContext } from "src/lib/persistence/context";
import { Persistence } from "src/lib/persistence/persistence";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { useUndoableTransactions } from "src/hooks/persistence/use-undoable-transactions";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { AssetId, getLink, getPipe } from "@epanet-js/hydraulic-model";
import FeatureEditor from "../feature-editor";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@epanet-js/ui-kit";
import { USelection } from "src/selection";
import { stubFeatureOn, stubFeatureOff } from "src/__helpers__/feature-flags";

describe("AssetPanel", () => {
  describe("with a pipe", () => {
    it("can show its properties", () => {
      const IDS = { P1: 1, j1: 2, j2: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.j1, { label: "J1" })
        .aJunction(IDS.j2, { label: "J2" })
        .aPipe(IDS.P1, {
          label: "MY_PIPE",
          initialStatus: "open",
          length: 10,
          diameter: 100.1,
          roughness: 1,
          minorLoss: 0.1,
          startNodeId: IDS.j1,
          endNodeId: IDS.j2,
          year: 2010,
          material: "iron",
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.P1,
      });
      store.set(projectSettingsAtom, {
        ...store.get(projectSettingsAtom),
        headlossFormula: "D-W",
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_PIPE")).toBeInTheDocument();
      expect(screen.getByText("Pipe")).toBeInTheDocument();
      expect(
        screen.getByRole("combobox", {
          name: /initial status/i,
        }),
      ).toHaveTextContent("Open");
      expectTextPropertyDisplayed("start node", "J1");
      expectTextPropertyDisplayed("end node", "J2");
      expectPropertyDisplayed("diameter (mm)", "100.1");
      expectPropertyDisplayed("roughness", "1");
      expectPropertyDisplayed("length", "10");
      expectPropertyDisplayed("loss coeff. (m)", "0.1");
      expectPropertyDisplayed("year of installation", "2010");
      expect(
        screen.getByRole("combobox", { name: /material/i }),
      ).toHaveTextContent("iron");
      expect(screen.queryAllByText("Not available").length).toBeGreaterThan(0);
    });

    it("clears roughness to empty when validation is enabled", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { roughness: 120 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: roughness/i,
      });
      await user.clear(field);
      await user.keyboard("{Enter}");

      const updated = store.get(stagingModelDerivedAtom);
      expect((getPipe(updated.assets, IDS.PIPE1) as Pipe).roughness).toBeNull();
    });

    describe("material options", () => {
      const IDS = { P1: 1, P2: 2 };

      const openMaterialOptions = async (user: UserEvent) => {
        await user.click(screen.getByRole("combobox", { name: /material/i }));
        return screen
          .getAllByRole("option")
          .map((option) => option.textContent);
      };

      it("hides a label that only differs in casing from a library material", async () => {
        const hydraulicModel = HydraulicModelBuilder.with()
          .aPipe(IDS.P1, { material: "PVC" })
          .aPipe(IDS.P2, { material: "cast iron" })
          .aPipeMaterial({
            label: "Cast Iron",
            entries: [{ age: 0, roughness: 120 }],
          })
          .build();
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
        });
        const user = userEvent.setup();

        renderComponent(store);

        const options = await openMaterialOptions(user);
        expect(options).toContain("Cast Iron");
        expect(options).not.toContain("cast iron");
      });

      it("shows the library label for a material that differs by case", async () => {
        const hydraulicModel = HydraulicModelBuilder.with()
          .aPipe(IDS.P1, { material: "cast iron" })
          .aPipeMaterial({
            label: "Cast Iron",
            entries: [{ age: 0, roughness: 120 }],
          })
          .build();
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
        });
        const user = userEvent.setup();

        renderComponent(store);

        expect(
          screen.getByRole("combobox", { name: /material/i }),
        ).toHaveTextContent("Cast Iron");
        expect(await openMaterialOptions(user)).toEqual(["Cast Iron"]);
      });

      it("offers a pipe material the library does not cover", async () => {
        const hydraulicModel = HydraulicModelBuilder.with()
          .aPipe(IDS.P1, { material: "PVC" })
          .aPipeMaterial({
            label: "Cast Iron",
            entries: [{ age: 0, roughness: 120 }],
          })
          .build();
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
        });
        const user = userEvent.setup();

        renderComponent(store);

        const options = await openMaterialOptions(user);
        expect(options).toEqual(["Cast Iron", "PVC"]);
      });
    });

    describe("roughness inferred from the pipe library", () => {
      const IDS = { PIPE1: 1 };

      const modelWithLibraryMaterial = () =>
        HydraulicModelBuilder.with()
          .aPipe(IDS.PIPE1, { roughness: null, material: "Cast Iron" })
          .aPipeMaterial({
            label: "Cast Iron",
            entries: [{ age: 0, roughness: 120 }],
          })
          .build();

      const roughnessField = () =>
        screen.getByRole("textbox", { name: /value for: roughness/i });

      it("shows the inferred value as a placeholder without flagging it", () => {
        const store = setInitialState({
          hydraulicModel: modelWithLibraryMaterial(),
          selectedAssetId: IDS.PIPE1,
        });

        renderComponent(store);

        expect(roughnessField()).toHaveValue("");
        expect(roughnessField()).toHaveAttribute("placeholder", "120");
        expect(roughnessField()).not.toHaveAttribute("aria-invalid");
      });

      it("falls back to the inferred value when an explicit one is cleared", async () => {
        const hydraulicModel = modelWithLibraryMaterial();
        (getPipe(hydraulicModel.assets, IDS.PIPE1) as Pipe).setRoughness(90);
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.PIPE1,
        });
        const user = userEvent.setup();

        renderComponent(store);

        await user.clear(roughnessField());
        await user.keyboard("{Enter}");

        const updated = store.get(stagingModelDerivedAtom);
        expect(
          (getPipe(updated.assets, IDS.PIPE1) as Pipe).roughness,
        ).toBeNull();
        await waitFor(() => {
          expect(roughnessField()).toHaveValue("");
        });
        expect(roughnessField()).toHaveAttribute("placeholder", "120");
        expect(roughnessField()).not.toHaveAttribute("aria-invalid");
      });

      it("shows the library value as the placeholder while an explicit one is set", () => {
        const hydraulicModel = modelWithLibraryMaterial();
        (getPipe(hydraulicModel.assets, IDS.PIPE1) as Pipe).setRoughness(90);
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.PIPE1,
        });

        renderComponent(store);

        expect(roughnessField()).toHaveValue("90");
        expect(roughnessField()).toHaveAttribute("placeholder", "120");
      });
    });

    it("keeps an explicit optional value even when it equals the default", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { minorLoss: 5 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: loss coeff/i,
      });
      await user.clear(field);
      await user.keyboard("0{Enter}");

      const updated = store.get(stagingModelDerivedAtom);
      expect((getPipe(updated.assets, IDS.PIPE1) as Pipe).minorLoss).toBe(0);
    });

    it("clears an optional field to undefined when emptied", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { minorLoss: 5 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: loss coeff/i,
      });
      await user.clear(field);
      await user.keyboard("{Enter}");

      const updated = store.get(stagingModelDerivedAtom);
      expect(
        (getPipe(updated.assets, IDS.PIPE1) as Pipe).minorLoss,
      ).toBeUndefined();
    });

    it("commits a negative optional value (informational) when validation is enabled", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { minorLoss: 5 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: loss coeff/i,
      });
      await user.clear(field);
      await user.keyboard("-3{Enter}");

      const updated = store.get(stagingModelDerivedAtom);
      expect((getPipe(updated.assets, IDS.PIPE1) as Pipe).minorLoss).toBe(-3);
    });

    it("keeps an optional value that differs from its default", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { minorLoss: 5 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: loss coeff/i,
      });
      await user.clear(field);
      await user.keyboard("3{Enter}");

      const updated = store.get(stagingModelDerivedAtom);
      expect((getPipe(updated.assets, IDS.PIPE1) as Pipe).minorLoss).toBe(3);
    });

    it("keeps an explicit value matching a changeable setting default", async () => {
      // The global bulk reaction coefficient defaults to 0; typing 0 must stay
      // explicit (not normalized to undefined) so it survives a setting change.
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1)
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: bulk reaction coefficient/i,
      });
      await user.clear(field);
      await user.keyboard("0{Enter}");

      const updated = store.get(stagingModelDerivedAtom);
      expect(
        (getPipe(updated.assets, IDS.PIPE1) as Pipe).bulkReactionCoeff,
      ).toBe(0);
    });

    it("can show simulation results", async () => {
      const IDS = { P1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with().aPipe(IDS.P1).build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.P1,
        simulationData: {
          pipes: {
            [IDS.P1]: {
              flow: 20.1234,
              velocity: 10.1234,
              headloss: 0.234,
              unitHeadloss: 0.1234,
              status: "open",
            },
          },
        },
      });

      renderComponent(store);

      await waitFor(() => {
        expectTextPropertyDisplayed("flow (l/s)", "20.123");
      });
      expectTextPropertyDisplayed("velocity (m/s)", "10.123");
      expectTextPropertyDisplayed("headloss (m)", "0.234");
      expectTextPropertyDisplayed("unit headloss (m/km)", "0.123");
    });

    describe("leakage", () => {
      it("edits leak area and expansion in the Leakage section", async () => {
        stubFeatureOn("FLAG_LEAKAGE");
        const IDS = { PIPE1: 1 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aPipe(IDS.PIPE1, { leakArea: 1.5 })
          .build();
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.PIPE1,
        });
        const user = userEvent.setup();

        renderComponent(store);

        expect(screen.getByText("Leakage")).toBeInTheDocument();
        const area = screen.getByRole("textbox", {
          name: /value for: leak area \(mm²\/100 m\)/i,
        });
        const expansion = screen.getByRole("textbox", {
          name: /value for: leak expansion \(mm²\/m\)/i,
        });
        expect(area).toHaveValue("1.5");
        expect(expansion).toHaveValue("");
        expect(expansion).toHaveAttribute("placeholder", "0");

        await user.click(expansion);
        await user.keyboard("0.02{Enter}");
        await user.clear(area);
        await user.keyboard("{Enter}");

        const pipe = getPipe(
          store.get(stagingModelDerivedAtom).assets,
          IDS.PIPE1,
        ) as Pipe;
        expect(pipe.leakExpansion).toBe(0.02);
        expect(pipe.leakArea).toBeUndefined();
      });

      it("shows the pipe leakage in the simulation results", async () => {
        stubFeatureOn("FLAG_LEAKAGE");
        const IDS = { P1: 1 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aPipe(IDS.P1)
          .build();
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
          simulationData: {
            pipes: { [IDS.P1]: { flow: 20, leakage: 1.2345 } },
          },
        });

        renderComponent(store);

        await waitFor(() => {
          expectTextPropertyDisplayed("leakage (l/s)", "1.235");
        });
      });

      it("shows the junction leakage in the simulation results", async () => {
        stubFeatureOn("FLAG_LEAKAGE");
        const IDS = { J1: 1 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aJunction(IDS.J1)
          .build();
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.J1,
          simulationData: {
            junctions: { [IDS.J1]: { pressure: 30, leakage: 1.2345 } },
          },
        });

        renderComponent(store);

        await waitFor(() => {
          expectTextPropertyDisplayed("leakage (l/s)", "1.235");
        });
      });

      it("hides the Leakage section when the feature is off", () => {
        stubFeatureOff("FLAG_LEAKAGE");
        const IDS = { PIPE1: 1 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aPipe(IDS.PIPE1, { leakArea: 1.5 })
          .build();
        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.PIPE1,
        });

        renderComponent(store);

        expect(screen.queryByText("Leakage")).not.toBeInTheDocument();
        expect(
          screen.queryByRole("textbox", { name: /value for: leak area/i }),
        ).not.toBeInTheDocument();
      });
    });

    describe("customer points", () => {
      it("shows Customer Demand field when pipe has customer points", () => {
        const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4, CP2: 5 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aJunction(IDS.J1, { label: "J1" })
          .aJunction(IDS.J2, { label: "J2", coordinates: [10, 0] })
          .aPipe(IDS.P1, {
            label: "MY_PIPE",
            startNodeId: IDS.J1,
            endNodeId: IDS.J2,
          })
          .aCustomerPoint(IDS.CP1, {
            label: "CP1",
            coordinates: [1, 2],
            connection: {
              pipeId: IDS.P1,
              junctionId: IDS.J1,
              snapPoint: [1, 2],
            },
          })
          .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
          .aCustomerPoint(IDS.CP2, {
            label: "CP2",
            coordinates: [3, 4],
            connection: {
              pipeId: IDS.P1,
              junctionId: IDS.J1,
              snapPoint: [3, 4],
            },
          })
          .aCustomerPointDemand(IDS.CP2, [{ baseDemand: 30 }])
          .build();

        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
        });

        renderComponent(store);

        expect(screen.getByDisplayValue("MY_PIPE")).toBeInTheDocument();
        expect(screen.getByText("Pipe")).toBeInTheDocument();

        expectTextPropertyDisplayed("customer demand (l/s)", "55");

        const connectedCustomersTrigger = screen.getByRole("button", {
          name: /connected customers/i,
        });
        expect(connectedCustomersTrigger).toBeInTheDocument();
        expect(connectedCustomersTrigger).toHaveTextContent("2");
      });

      it("opens popover when customer count button is clicked", async () => {
        const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4, CP2: 5 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aJunction(IDS.J1, { label: "J1" })
          .aJunction(IDS.J2, { label: "J2", coordinates: [10, 0] })
          .aPipe(IDS.P1, {
            label: "MY_PIPE",
            startNodeId: IDS.J1,
            endNodeId: IDS.J2,
          })
          .aCustomerPoint(IDS.CP1, {
            label: "CP1",
            coordinates: [1, 2],
            connection: {
              pipeId: IDS.P1,
              junctionId: IDS.J1,
              snapPoint: [1, 2],
            },
          })
          .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
          .aCustomerPoint(IDS.CP2, {
            label: "CP2",
            coordinates: [3, 4],
            connection: {
              pipeId: IDS.P1,
              junctionId: IDS.J1,
              snapPoint: [3, 4],
            },
          })
          .aCustomerPointDemand(IDS.CP2, [{ baseDemand: 30 }])
          .build();

        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
        });
        const user = userEvent.setup();

        renderComponent(store);

        const connectedCustomersTrigger = screen.getByRole("button", {
          name: /connected customers/i,
        });

        await user.click(connectedCustomersTrigger);

        await waitFor(() => {
          expect(screen.getByText("CP1")).toBeInTheDocument();
        });
        expect(screen.getByText("CP2")).toBeInTheDocument();
        expect(screen.getByText("2,160,000")).toBeInTheDocument();
        expect(screen.getByText("2,592,000")).toBeInTheDocument();
      });

      it("does not show Customer Demand field when pipe has no customer points", () => {
        const IDS = { J1: 1, J2: 2, P1: 3 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aJunction(IDS.J1, { label: "J1" })
          .aJunction(IDS.J2, { label: "J2", coordinates: [10, 0] })
          .aPipe(IDS.P1, {
            label: "MY_PIPE",
            startNodeId: IDS.J1,
            endNodeId: IDS.J2,
          })
          .build();

        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
        });

        renderComponent(store);

        expect(screen.getByDisplayValue("MY_PIPE")).toBeInTheDocument();
        expect(screen.getByText("Pipe")).toBeInTheDocument();

        expect(
          screen.queryByLabelText(/label: customer demand \(l\/s\)/i),
        ).not.toBeInTheDocument();
      });

      it("shows Customer Demand Pattern when customer points have a demand pattern", () => {
        const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4, PAT1: 5 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aJunction(IDS.J1, { label: "J1" })
          .aJunction(IDS.J2, { label: "J2", coordinates: [10, 0] })
          .aPipe(IDS.P1, {
            label: "MY_PIPE",
            startNodeId: IDS.J1,
            endNodeId: IDS.J2,
          })
          .aDemandPattern(IDS.PAT1, "Daily Pattern", [1, 0.8, 1.2])
          .aCustomerPoint(IDS.CP1, {
            label: "CP1",
            coordinates: [1, 2],
            connection: {
              pipeId: IDS.P1,
              junctionId: IDS.J1,
              snapPoint: [1, 2],
            },
          })
          .aCustomerPointDemand(IDS.CP1, [
            { baseDemand: 25, patternId: IDS.PAT1 },
          ])
          .build();

        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
        });

        renderComponent(store);

        expectTextPropertyDisplayed("customer demand pattern", "Daily Pattern");
      });

      it("does not show Customer Demand Pattern when customer points have no demand pattern", () => {
        const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4 };
        const hydraulicModel = HydraulicModelBuilder.with()
          .aJunction(IDS.J1, { label: "J1" })
          .aJunction(IDS.J2, { label: "J2", coordinates: [10, 0] })
          .aPipe(IDS.P1, {
            label: "MY_PIPE",
            startNodeId: IDS.J1,
            endNodeId: IDS.J2,
          })
          .aCustomerPoint(IDS.CP1, {
            label: "CP1",
            coordinates: [1, 2],
            connection: {
              pipeId: IDS.P1,
              junctionId: IDS.J1,
              snapPoint: [1, 2],
            },
          })
          .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
          .build();

        const store = setInitialState({
          hydraulicModel,
          selectedAssetId: IDS.P1,
        });

        renderComponent(store);

        expect(
          screen.queryByLabelText(/label: customer demand pattern/i),
        ).not.toBeInTheDocument();
      });
    });
  });

  describe("with a valve", () => {
    it("can show its properties", () => {
      const IDS = { V1: 1, j1: 2, j2: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.j1, { label: "J1" })
        .aJunction(IDS.j2, { label: "J2" })
        .aValve(IDS.V1, {
          label: "MY_VALVE",
          connections: [IDS.j1, IDS.j2],
          minorLoss: 14,
          diameter: 22,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.V1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_VALVE")).toBeInTheDocument();
      expect(screen.getByText("Valve")).toBeInTheDocument();
      expectTextPropertyDisplayed("start node", "J1");
      expectTextPropertyDisplayed("end node", "J2");
      expectPropertyDisplayed("diameter (mm)", "22");
      expectPropertyDisplayed("loss coeff.", "14");
    });

    it("can change its initial status", async () => {
      const IDS = { V1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aValve(IDS.V1, { initialStatus: "active" })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.V1,
      });
      const user = userEvent.setup();

      const historyControl = renderComponent(store);

      const selector = screen.getByRole("combobox", {
        name: /initial status/i,
      });

      await user.click(selector);

      await user.click(screen.getByText(/closed/i));

      const updatedHydraulicModel = store.get(stagingModelDerivedAtom);
      expect(
        (getLink(updatedHydraulicModel.assets, IDS.V1) as Valve).initialStatus,
      ).toEqual("closed");

      expect(selector).toHaveFocus();
      expect(selector).toHaveTextContent("Closed");

      historyControl("undo");
      await waitFor(() => {
        const updatedSelector = screen.getByRole("combobox", {
          name: /initial status/i,
        });
        expect(updatedSelector).toHaveTextContent("Active");
      });
    });

    it("can change valve kind", async () => {
      const IDS = { V1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aValve(IDS.V1, {
          initialStatus: "active",
          kind: "fcv",
          setting: 10,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.V1,
      });
      const user = userEvent.setup();

      const historyControl = renderComponent(store);

      expectPropertyDisplayed("setting (l/s)", "10");
      const selector = screen.getByRole("combobox", {
        name: /valve type/i,
      });

      await user.click(selector);

      await user.click(screen.getByText(/pressure sustaining valve/i));

      const updatedHydraulicModel = store.get(stagingModelDerivedAtom);
      expect(
        (getLink(updatedHydraulicModel.assets, IDS.V1) as Valve).kind,
      ).toEqual("psv");

      expect(selector).toHaveFocus();
      expect(selector).toHaveTextContent("PSV");
      expectPropertyDisplayed("setting (m)", "10");

      historyControl("undo");
      await waitFor(() => {
        const updatedSelector = screen.getByRole("combobox", {
          name: /valve type/i,
        });
        expect(updatedSelector).toHaveTextContent("FCV");
      });
      expectPropertyDisplayed("setting (l/s)", "10");
    });

    it("sets the target node when a downstream node is selected", async () => {
      const IDS = { V1: 1, up: 2, down: 3, other: 4, P1: 5 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.up, { label: "UPSTREAM" })
        .aJunction(IDS.down, { label: "DOWNSTREAM" })
        .aJunction(IDS.other, { label: "OTHER" })
        .aValve(IDS.V1, {
          kind: "prv",
          startNodeId: IDS.up,
          endNodeId: IDS.down,
        })
        .aPipe(IDS.P1, { startNodeId: IDS.down, endNodeId: IDS.other })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.V1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const selector = screen.getByRole("combobox", {
        name: /target node/i,
      });
      await user.click(selector);
      await user.click(await screen.findByText("OTHER"));

      const updated = store.get(stagingModelDerivedAtom);
      const valve = getLink(updated.assets, IDS.V1) as Valve;
      expect(valve.targetNodeId).toBe(IDS.other);
    });

    describe("level-based pcv controls", () => {
      const IDS = { V1: 1, up: 2, T1: 3 };
      const aPcvModel = () =>
        HydraulicModelBuilder.with()
          .aJunction(IDS.up, { label: "UP" })
          .aTank(IDS.T1, { label: "T1", minLevel: 1, maxLevel: 6 })
          .aValve(IDS.V1, {
            kind: "pcv",
            setting: 40,
            startNodeId: IDS.up,
            endNodeId: IDS.T1,
          })
          .build();

      it("leaves the setting free by default and locks it when regulation is continuous", async () => {
        const store = setInitialState({
          hydraulicModel: aPcvModel(),
          selectedAssetId: IDS.V1,
        });
        const user = userEvent.setup();

        renderComponent(store);
        await user.click(screen.getByRole("combobox", { name: "Type" }));
        await user.click(
          await screen.findByRole("option", { name: "Level-based" }),
        );

        expect(store.get(stagingModelDerivedAtom).controls).toEqual([
          {
            id: expect.any(String),
            type: "level-opening",
            linkId: IDS.V1,
            tankId: IDS.T1,
            level: { open: 1, close: 6 },
            continuous: false,
          },
        ]);
        expect(screen.getByRole("textbox", { name: /setting/i })).toBeEnabled();
        expect(screen.getByRole("textbox", { name: /setting/i })).toHaveValue(
          "40",
        );

        await user.click(
          screen.getByRole("checkbox", { name: "Continuous regulation" }),
        );

        const setting = screen.getByRole("textbox", { name: /setting/i });
        expect(setting).toBeDisabled();
        expect(setting).toHaveAttribute("placeholder", "Set by control");
      });
    });

    describe("flow-modulating valve controls", () => {
      const IDS = { V1: 1, up: 2, down: 3, other: 4, P1: 5 };
      const aPrvModel = () =>
        HydraulicModelBuilder.with()
          .aJunction(IDS.up, { label: "UP" })
          .aJunction(IDS.down, { label: "DOWN" })
          .aJunction(IDS.other, { label: "OTHER" })
          .aValve(IDS.V1, {
            kind: "prv",
            setting: 30,
            startNodeId: IDS.up,
            endNodeId: IDS.down,
          })
          .aPipe(IDS.P1, { startNodeId: IDS.down, endNodeId: IDS.other })
          .build();

      it("locks the target node and setting to the control while a flow-modulated control is set", async () => {
        const store = setInitialState({
          hydraulicModel: aPrvModel(),
          selectedAssetId: IDS.V1,
        });
        const user = userEvent.setup();

        renderComponent(store);
        await waitFor(() =>
          expect(
            screen.getByRole("combobox", { name: /target node/i }),
          ).toBeEnabled(),
        );
        expect(screen.getByRole("textbox", { name: /setting/i })).toHaveValue(
          "30",
        );

        await user.click(screen.getByRole("combobox", { name: "Type" }));
        await user.click(
          await screen.findByRole("option", { name: "Flow modulated" }),
        );

        expect(store.get(stagingModelDerivedAtom).controls).toEqual([
          {
            id: expect.any(String),
            type: "flow-modulating-valve",
            linkId: IDS.V1,
            points: [
              { flow: 0, pressure: 30 },
              { flow: 1, pressure: 31 },
            ],
            interpolate: true,
            sensorLinkId: IDS.V1,
            controlNodeId: IDS.down,
          },
        ]);
        const targetNode = screen.getByRole("combobox", {
          name: /target node/i,
        });
        expect(targetNode).toBeDisabled();
        expect(targetNode).toHaveTextContent("DOWN");
        const setting = screen.getByRole("textbox", { name: /setting/i });
        expect(setting).toBeDisabled();
        expect(setting).toHaveValue("");
        expect(setting).toHaveAttribute("placeholder", "Set by control");

        await user.click(screen.getByRole("combobox", { name: "Type" }));
        await user.click(await screen.findByRole("option", { name: "None" }));

        expect(store.get(stagingModelDerivedAtom).controls).toEqual([]);
        await waitFor(() =>
          expect(
            screen.getByRole("combobox", { name: /target node/i }),
          ).toBeEnabled(),
        );
        expect(screen.getByRole("textbox", { name: /setting/i })).toBeEnabled();
        expect(screen.getByRole("textbox", { name: /setting/i })).toHaveValue(
          "30",
        );
      });

      it("offers only the nodes downstream of the valve as control node", async () => {
        const store = setInitialState({
          hydraulicModel: aPrvModel(),
          selectedAssetId: IDS.V1,
        });
        const user = userEvent.setup();

        renderComponent(store);
        await user.click(screen.getByRole("combobox", { name: "Type" }));
        await user.click(
          await screen.findByRole("option", { name: "Flow modulated" }),
        );

        const controlNode = await screen.findByRole("combobox", {
          name: "Control node",
        });
        await waitFor(() => expect(controlNode).toBeEnabled());
        await user.click(controlNode);

        expect(
          await screen.findByRole("option", { name: "OTHER" }),
        ).toBeInTheDocument();
        expect(
          screen.queryByRole("option", { name: "UP" }),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole("option", { name: "DOWN" }),
        ).not.toBeInTheDocument();
      });
    });

    it("can show simulation results", async () => {
      const IDS = { v1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aValve(IDS.v1)
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.v1,
        simulationData: {
          valves: {
            [IDS.v1]: {
              flow: 20.1234,
              velocity: 10.1234,
              headloss: 98,
              status: "open",
              statusWarning: "cannot-deliver-pressure",
            },
          },
        },
      });

      renderComponent(store);

      await waitFor(() => {
        expectTextPropertyDisplayed("flow (l/s)", "20.123");
      });
      expectTextPropertyDisplayed("velocity (m/s)", "10.123");
      expectTextPropertyDisplayed("headloss (m)", "98");
      expectTextPropertyDisplayed("status", "Open - Cannot deliver pressure");
    });

    it("shows the selected headloss curve for a GPV valve", () => {
      const IDS = { V1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aCurve({
          id: 10,
          type: "headloss",
          label: "HL_CURVE",
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 10 },
          ],
        })
        .aValve(IDS.V1, { kind: "gpv", curveId: 10 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.V1,
      });

      renderComponent(store);

      expect(
        screen.getByRole("combobox", { name: /headloss curve/i }),
      ).toHaveTextContent("HL_CURVE");
    });

    it("does not select a valve-type curve for a GPV valve", () => {
      const IDS = { V1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aCurve({
          id: 10,
          type: "valve",
          label: "VALVE_CURVE",
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 100 },
          ],
        })
        .aCurve({
          id: 11,
          type: "headloss",
          label: "HL_OTHER",
          points: [
            { x: 0, y: 0 },
            { x: 50, y: 5 },
          ],
        })
        .aValve(IDS.V1, { kind: "gpv", curveId: 10 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.V1,
      });

      renderComponent(store);

      const combobox = screen.getByRole("combobox", {
        name: /headloss curve/i,
      });
      expect(combobox).not.toHaveTextContent("VALVE_CURVE");
      expect(combobox).not.toHaveTextContent("HL_OTHER");
    });

    it("does not select a headloss curve for a PCV valve", () => {
      const IDS = { V1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aCurve({
          id: 10,
          type: "headloss",
          label: "HL_CURVE",
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 10 },
          ],
        })
        .aCurve({
          id: 11,
          type: "valve",
          label: "VALVE_OTHER",
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 100 },
          ],
        })
        .aValve(IDS.V1, { kind: "pcv", curveId: 10 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.V1,
      });

      renderComponent(store);

      const combobox = screen.getByRole("combobox", { name: /curve/i });
      expect(combobox).not.toHaveTextContent("HL_CURVE");
      expect(combobox).not.toHaveTextContent("VALVE_OTHER");
    });

    it("shows the selected valve curve for a PCV valve", () => {
      const IDS = { V1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aCurve({
          id: 10,
          type: "valve",
          label: "PCV_CURVE",
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 100 },
          ],
        })
        .aValve(IDS.V1, { kind: "pcv", curveId: 10 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.V1,
      });

      renderComponent(store);

      expect(
        screen.getByRole("combobox", { name: /curve/i }),
      ).toHaveTextContent("PCV_CURVE");
    });
  });

  describe("with a pump", () => {
    it("can show its properties", () => {
      const IDS = { PU1: 1, j1: 2, j2: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.j1, { label: "J1" })
        .aJunction(IDS.j2, { label: "J2" })
        .aPump(IDS.PU1, {
          label: "MY_PUMP",
          connections: [IDS.j1, IDS.j2],
          initialStatus: "on",
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PU1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_PUMP")).toBeInTheDocument();
      expect(screen.getByText("Pump")).toBeInTheDocument();
      expectTextPropertyDisplayed("start node", "J1");
      expectTextPropertyDisplayed("end node", "J2");
      expect(
        screen.getByRole("combobox", {
          name: /initial status/i,
        }),
      ).toHaveTextContent("On");
    });

    it("shows properties for flow-vs-head definition", () => {
      const IDS = { PU1: 1, j1: 2, j2: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.j1, { label: "J1" })
        .aJunction(IDS.j2, { label: "J2" })
        .aPump(IDS.PU1, {
          label: "MY_PUMP",
          connections: [IDS.j1, IDS.j2],
          initialStatus: "on",
          definitionType: "designPointCurve",
          curve: [{ x: 20, y: 10 }],
          speed: 0.8,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PU1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_PUMP")).toBeInTheDocument();
      expect(screen.getByText("Pump")).toBeInTheDocument();
      expectPropertyDisplayed("initial speed", "0.8");
    });

    it("shows properties for power defintion", () => {
      const IDS = { PU1: 1, j1: 2, j2: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.j1, { label: "J1" })
        .aJunction(IDS.j2, { label: "J2" })
        .aPump(IDS.PU1, {
          label: "MY_PUMP",
          connections: [IDS.j1, IDS.j2],
          initialStatus: "on",
          definitionType: "power",
          power: 100,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PU1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_PUMP")).toBeInTheDocument();
      expect(screen.getByText("Pump")).toBeInTheDocument();
      expectPropertyDisplayed("power (kW)", "100");
    });

    it("can change pump definition", async () => {
      const IDS = { PU1: 1, j1: 2, j2: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.j1, { label: "J1" })
        .aJunction(IDS.j2, { label: "J2" })
        .aPump(IDS.PU1, {
          label: "MY_PUMP",
          connections: [IDS.j1, IDS.j2],
          initialStatus: "on",
          definitionType: "designPointCurve",
          curve: [{ x: 20, y: 40 }],
          power: 100,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PU1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const selector = screen.getByRole("combobox", {
        name: /pump type/i,
      });

      await user.click(selector);

      await user.click(screen.getByText(/constant power/i));

      expectPropertyDisplayed("power (kW)", "100");
    });

    it("can show simulation results", async () => {
      const IDS = { PU1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPump(IDS.PU1)
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PU1,
        simulationData: {
          pumps: {
            [IDS.PU1]: {
              flow: 20.1234,
              head: 10.1234,
              status: "on",
            },
          },
        },
      });

      renderComponent(store);

      await waitFor(() => {
        expectTextPropertyDisplayed("flow (l/s)", "20.123");
      });
      expectTextPropertyDisplayed("pump head (m)", "10.123");
      expectTextPropertyDisplayed("status", "On");
    });

    it("can change its status", async () => {
      const IDS = { PU1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPump(IDS.PU1, { initialStatus: "on" })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PU1,
      });
      const user = userEvent.setup();

      const historyControl = renderComponent(store);

      const selector = screen.getByRole("combobox", {
        name: /initial status/i,
      });

      await user.click(selector);

      await user.click(screen.getByText(/^off$/i));

      const updatedHydraulicModel = store.get(stagingModelDerivedAtom);
      expect(
        (getLink(updatedHydraulicModel.assets, IDS.PU1) as Pump).initialStatus,
      ).toEqual("off");

      expect(selector).toHaveFocus();
      expect(selector).toHaveTextContent("Of");

      historyControl("undo");
      await waitFor(() => {
        const updatedSelector = screen.getByRole("combobox", {
          name: /initial status/i,
        });
        expect(updatedSelector).toHaveTextContent("On");
      });
    });

    it("shows the controls section", () => {
      const IDS = { PU1: 1, j1: 2, j2: 3 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.j1, { label: "J1" })
        .aJunction(IDS.j2, { label: "J2" })
        .aPump(IDS.PU1, {
          label: "MY_PUMP",
          connections: [IDS.j1, IDS.j2],
          initialStatus: "on",
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PU1,
      });

      renderComponent(store);

      expect(screen.getByText("Controls")).toBeInTheDocument();
    });
  });

  describe("with a junction", () => {
    it("shows its properties", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          label: "MY_JUNCTION",
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 100 }])
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.J1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_JUNCTION")).toBeInTheDocument();
      expect(screen.getByText("Junction")).toBeInTheDocument();
      expectPropertyDisplayed("elevation (m)", "10");
      expectTextPropertyDisplayed("direct demand (l/s)", "100");
      expect(screen.queryAllByText("Not available").length).toBeGreaterThan(0);
    });

    it("can show simulation results", async () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          elevation: 10,
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 100 }])
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.J1,
        simulationData: {
          junctions: {
            [IDS.J1]: { pressure: 20, head: 10, demand: 20 },
          },
        },
      });

      renderComponent(store);

      await waitFor(() => {
        expectTextPropertyDisplayed("pressure (m)", "20");
      });
      expectTextPropertyDisplayed("head (m)", "10");
      expectTextPropertyDisplayed("actual demand (l/s)", "20");
    });

    it("shows Customer Demand field when junction has customer points", () => {
      const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4, CP2: 5 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          label: "MY_JUNCTION",
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50 }])
        .aJunction(IDS.J2, { coordinates: [10, 0] })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
        })
        .aCustomerPoint(IDS.CP1, {
          label: "CP1",
          coordinates: [1, 2],
          connection: {
            pipeId: IDS.P1,
            junctionId: IDS.J1,
            snapPoint: [1, 2],
          },
        })
        .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
        .aCustomerPoint(IDS.CP2, {
          label: "CP2",
          coordinates: [3, 4],
          connection: {
            pipeId: IDS.P1,
            junctionId: IDS.J1,
            snapPoint: [3, 4],
          },
        })
        .aCustomerPointDemand(IDS.CP2, [{ baseDemand: 30 }])
        .build();

      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.J1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_JUNCTION")).toBeInTheDocument();
      expect(screen.getByText("Junction")).toBeInTheDocument();
      expectTextPropertyDisplayed("direct demand (l/s)", "50");

      expectTextPropertyDisplayed("customer demand (l/s)", "55");

      const connectedCustomersTrigger = screen.getByRole("button", {
        name: /connected customers/i,
      });
      expect(connectedCustomersTrigger).toBeInTheDocument();
      expect(connectedCustomersTrigger).toHaveTextContent("2");
    });

    it("opens popover when Customer Demand field is clicked", async () => {
      const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4, CP2: 5 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          label: "MY_JUNCTION",
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 50 }])
        .aJunction(IDS.J2, { coordinates: [10, 0] })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
        })
        .aCustomerPoint(IDS.CP1, {
          label: "CP1",
          coordinates: [1, 2],
          connection: {
            pipeId: IDS.P1,
            junctionId: IDS.J1,
            snapPoint: [1, 2],
          },
        })
        .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
        .aCustomerPoint(IDS.CP2, {
          label: "CP2",
          coordinates: [3, 4],
          connection: {
            pipeId: IDS.P1,
            junctionId: IDS.J1,
            snapPoint: [3, 4],
          },
        })
        .aCustomerPointDemand(IDS.CP2, [{ baseDemand: 30 }])
        .build();

      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.J1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const connectedCustomersTrigger = screen.getByRole("button", {
        name: /connected customers/i,
      });

      await user.click(connectedCustomersTrigger);

      await waitFor(() => {
        expect(screen.getByText("CP1")).toBeInTheDocument();
      });
      expect(screen.getByText("CP2")).toBeInTheDocument();
      expect(screen.getByText("2,160,000")).toBeInTheDocument();
      expect(screen.getByText("2,592,000")).toBeInTheDocument();
    });

    it("does not show Customer Demand field when junction has no customer points", () => {
      const IDS = { J1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, {
          label: "MY_JUNCTION",
        })
        .aJunctionDemand(IDS.J1, [{ baseDemand: 100 }])
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.J1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_JUNCTION")).toBeInTheDocument();
      expect(screen.getByText("Junction")).toBeInTheDocument();
      expectTextPropertyDisplayed("direct demand (l/s)", "100");

      expect(
        screen.queryByLabelText(/label: customer demand \(l\/s\)/i),
      ).not.toBeInTheDocument();
    });

    it("shows Customer Demand Pattern when customer points have a demand pattern", () => {
      const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4, PAT1: 5 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { label: "MY_JUNCTION" })
        .aJunction(IDS.J2, { coordinates: [10, 0] })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
        })
        .aDemandPattern(IDS.PAT1, "Daily Pattern", [1, 0.8, 1.2])
        .aCustomerPoint(IDS.CP1, {
          label: "CP1",
          coordinates: [1, 2],
          connection: {
            pipeId: IDS.P1,
            junctionId: IDS.J1,
            snapPoint: [1, 2],
          },
        })
        .aCustomerPointDemand(IDS.CP1, [
          { baseDemand: 25, patternId: IDS.PAT1 },
        ])
        .build();

      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.J1,
      });

      renderComponent(store);

      expectTextPropertyDisplayed("customer demand pattern", "Daily Pattern");
    });

    it("does not show Customer Demand Pattern when customer points have no demand pattern", () => {
      const IDS = { J1: 1, J2: 2, P1: 3, CP1: 4 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aJunction(IDS.J1, { label: "MY_JUNCTION" })
        .aJunction(IDS.J2, { coordinates: [10, 0] })
        .aPipe(IDS.P1, {
          startNodeId: IDS.J1,
          endNodeId: IDS.J2,
        })
        .aCustomerPoint(IDS.CP1, {
          label: "CP1",
          coordinates: [1, 2],
          connection: {
            pipeId: IDS.P1,
            junctionId: IDS.J1,
            snapPoint: [1, 2],
          },
        })
        .aCustomerPointDemand(IDS.CP1, [{ baseDemand: 25 }])
        .build();

      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.J1,
      });

      renderComponent(store);

      expect(
        screen.queryByLabelText(/label: customer demand pattern/i),
      ).not.toBeInTheDocument();
    });
  });

  describe("with a reservoir", () => {
    it("shows its properties", () => {
      const IDS = { R1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.R1, {
          label: "MY_RESERVOIR",
          elevation: 10,
          head: 100,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.R1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_RESERVOIR")).toBeInTheDocument();
      expect(screen.getByText("Reservoir")).toBeInTheDocument();
      expectPropertyDisplayed("elevation (m)", "10");
      expectPropertyDisplayed("Head (m)", "100");
    });
  });

  describe("with a tank", () => {
    it("shows its properties", () => {
      const IDS = { T1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, {
          label: "MY_TANK",
          elevation: 10,
          diameter: 300,
          initialLevel: 50,
          minLevel: 0,
          maxLevel: 100,
          minVolume: 0,
          overflow: true,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.T1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_TANK")).toBeInTheDocument();
      expect(screen.getByText("Tank")).toBeInTheDocument();
      expectPropertyDisplayed("elevation (m)", "10");
      expectPropertyDisplayed("diameter (m)", "300");
      expectPropertyDisplayed("initial level (m)", "50");
      expect(
        screen.getByRole("textbox", {
          name: new RegExp(`min volume`, "i"),
        }),
      ).toHaveValue("0");
      expect(
        screen.getByRole("textbox", {
          name: new RegExp(`min level`, "i"),
        }),
      ).toHaveValue("0");
      expect(
        screen.getByRole("textbox", {
          name: new RegExp(`max level`, "i"),
        }),
      ).toHaveValue("100");
      expect(
        screen.getByRole("checkbox", { name: /can overflow/i }),
      ).toBeChecked();
    });

    it("can change the overflow setting", async () => {
      const IDS = { T1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, {
          label: "MY_TANK",
          overflow: false,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.T1,
      });

      renderComponent(store);

      expect(screen.getByDisplayValue("MY_TANK")).toBeInTheDocument();
      expect(screen.getByText("Tank")).toBeInTheDocument();
      expect(
        screen.getByRole("checkbox", { name: /overflow/i }),
      ).not.toBeChecked();

      await userEvent.click(
        screen.getByRole("checkbox", { name: /overflow/i }),
      );

      await waitFor(() => {
        expect(
          screen.getByRole("checkbox", { name: /overflow/i }),
        ).toBeChecked();
      });
    });

    it("can show simulation results", async () => {
      const IDS = { T1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with().aTank(IDS.T1).build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.T1,
        simulationData: {
          tanks: {
            [IDS.T1]: {
              pressure: 15.1234,
              head: 125.5678,
              level: 25.9876,
              volume: 1500.4321,
            },
          },
        },
      });

      renderComponent(store);

      await waitFor(() => {
        expectTextPropertyDisplayed("pressure (m)", "15.123");
      });
      expectTextPropertyDisplayed("head (m)", "125.568");
      expectTextPropertyDisplayed("level (m)", "25.988");
      expectTextPropertyDisplayed("volume (m³)", "1,500.432");
    });

    it("shows shape selector defaulting to circular", () => {
      const IDS = { T1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aTank(IDS.T1, {
          label: "TANK1",
          diameter: 300,
          minLevel: 5,
          maxLevel: 100,
          minVolume: 10,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.T1,
      });

      renderComponent(store);

      expect(
        screen.getByRole("combobox", { name: /geometry/i }),
      ).toHaveTextContent(/circular/i);
      expectPropertyDisplayed("diameter (m)", "300");
      expect(
        screen.getByRole("textbox", {
          name: new RegExp(`min volume`, "i"),
        }),
      ).toHaveValue("10");
      expect(
        screen.getByRole("textbox", {
          name: new RegExp(`min level`, "i"),
        }),
      ).toHaveValue("5");
      expect(
        screen.getByRole("textbox", {
          name: new RegExp(`max level`, "i"),
        }),
      ).toHaveValue("100");
    });

    it("shows shape selector defaulting to curve-defined when tank has volume curve", () => {
      const IDS = { T1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aCurve({
          id: 10,
          label: "VC1",
          type: "volume",
          points: [
            { x: 0, y: 0 },
            { x: 20, y: 5000 },
          ],
        })
        .aTank(IDS.T1, {
          label: "TANK1",
          volumeCurveId: 10,
          minLevel: 2,
          maxLevel: 18,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.T1,
      });

      renderComponent(store);

      expect(
        screen.getByRole("combobox", { name: /geometry/i }),
      ).toHaveTextContent(/curve/i);
      expect(
        screen.queryByRole("textbox", {
          name: /value for: diameter/i,
        }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("textbox", {
          name: /value for: min volume/i,
        }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("combobox", { name: /volume curve/i }),
      ).toHaveTextContent("VC1");
    });

    it("switches to curve-defined and submits when curve is selected", async () => {
      const user = userEvent.setup();
      const IDS = { T1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aCurve({
          id: 10,
          label: "VC1",
          type: "volume",
          points: [
            { x: 0, y: 0 },
            { x: 25, y: 8000 },
          ],
        })
        .aTank(IDS.T1, {
          label: "TANK1",
          diameter: 300,
          minLevel: 5,
          maxLevel: 100,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.T1,
      });

      renderComponent(store);

      // Switch to curve-defined
      const shapeSelector = screen.getByRole("combobox", {
        name: /geometry/i,
      });
      await user.click(shapeSelector);
      await user.click(screen.getByRole("option", { name: /curve/i }));

      // Select a volume curve
      const curveSelector = screen.getByRole("combobox", {
        name: /volume curve/i,
      });
      await user.click(curveSelector);
      await user.click(screen.getByRole("option", { name: /VC1/i }));

      // Should apply curve bounds (read-only)
      await waitFor(() => {
        expect(
          screen.getByRole("combobox", { name: /volume curve/i }),
        ).toHaveTextContent("VC1");
        expect(screen.getByText("25")).toBeInTheDocument();
        expect(screen.getByText("8,000")).toBeInTheDocument();
      });
    });

    it("switches back to circular and clears volume curve", async () => {
      const user = userEvent.setup();
      const IDS = { T1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aCurve({
          id: 10,
          label: "VC1",
          type: "volume",
          points: [
            { x: 0, y: 0 },
            { x: 20, y: 5000 },
          ],
        })
        .aTank(IDS.T1, {
          label: "TANK1",
          volumeCurveId: 10,
          diameter: 300,
          minLevel: 2,
          maxLevel: 18,
        })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.T1,
      });

      renderComponent(store);

      expect(
        screen.getByRole("combobox", { name: /geometry/i }),
      ).toHaveTextContent("Volume curve");

      // Switch back to circular
      const definitionSelector = screen.getByRole("combobox", {
        name: /geometry/i,
      });
      await user.click(definitionSelector);
      await user.click(screen.getByRole("option", { name: /circular/i }));

      // Should show diameter and minVolume again
      await waitFor(() => {
        expectPropertyDisplayed("diameter (m)", "300");
      });
      expect(
        screen.queryByRole("combobox", { name: /volume curve/i }),
      ).not.toBeInTheDocument();
    });
  });

  it("can change its status", async () => {
    const IDS = { PIPE1: 1 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aPipe(IDS.PIPE1, { initialStatus: "open" })
      .build();
    const store = setInitialState({
      hydraulicModel,
      selectedAssetId: IDS.PIPE1,
    });
    const user = userEvent.setup();

    const historyControl = renderComponent(store);

    const selector = screen.getByRole("combobox", {
      name: /initial status/i,
    });

    await user.click(selector);

    await user.click(screen.getByText(/closed/i));

    const updatedHydraulicModel = store.get(stagingModelDerivedAtom);
    expect(
      (getPipe(updatedHydraulicModel.assets, IDS.PIPE1) as Pipe).initialStatus,
    ).toEqual("closed");

    expect(selector).toHaveFocus();
    expect(selector).toHaveTextContent("Closed");

    historyControl("undo");
    await waitFor(() => {
      const updatedSelector = screen.getByRole("combobox", {
        name: /initial status/i,
      });
      expect(updatedSelector).toHaveTextContent("Open");
    });
  });

  it("can change a property", async () => {
    const IDS = { PIPE1: 1 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aPipe(IDS.PIPE1, { diameter: 10.4 })
      .build();
    const store = setInitialState({
      hydraulicModel,
      selectedAssetId: IDS.PIPE1,
    });
    const user = userEvent.setup();

    const historyControl = renderComponent(store);

    const field = screen.getByRole("textbox", {
      name: /value for: diameter/i,
    });
    await user.click(field);
    expect(field).toHaveValue("10.4");
    await user.clear(field);
    await user.type(field, "20.5");
    await user.keyboard("{Enter}");

    const updatedHydraulicModel = store.get(stagingModelDerivedAtom);
    expect(
      (getPipe(updatedHydraulicModel.assets, IDS.PIPE1) as Pipe).diameter,
    ).toEqual(20.5);

    let updatedField = screen.getByRole("textbox", {
      name: /value for: diameter/i,
    });
    expect(updatedField).toHaveValue("20.5");
    expect(updatedField).not.toHaveFocus();

    historyControl("undo");

    await waitFor(() => {
      updatedField = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      expect(updatedField).toHaveValue("10.4");
    });
  });

  it("can toggle active topology status", async () => {
    const IDS = { PIPE1: 1 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aPipe(IDS.PIPE1, { isActive: true })
      .build();
    const store = setInitialState({
      hydraulicModel,
      selectedAssetId: IDS.PIPE1,
    });

    renderComponent(store);

    expect(screen.getByRole("checkbox", { name: /enabled/i })).toBeChecked();

    await userEvent.click(screen.getByRole("checkbox", { name: /enabled/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("checkbox", { name: /enabled/i }),
      ).not.toBeChecked();
    });
  });

  it("cannot change simulation results", async () => {
    const IDS = { PIPE1: 1 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aPipe(IDS.PIPE1)
      .build();
    const store = setInitialState({
      hydraulicModel,
      selectedAssetId: IDS.PIPE1,
      simulationData: {
        pipes: { [IDS.PIPE1]: { flow: 10, status: "open" } },
      },
    });

    renderComponent(store);

    await waitFor(() => {
      expectTextPropertyDisplayed("flow (l/s)", "10");
    });
    expect(
      screen.queryByRole("textbox", {
        name: /value for: flow/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("clears group formatting when focusing input", async () => {
    const IDS = { PIPE1: 1 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aPipe(IDS.PIPE1, { length: 10000.2 })
      .build();
    const store = setInitialState({
      hydraulicModel,
      selectedAssetId: IDS.PIPE1,
    });
    const user = userEvent.setup();

    renderComponent(store);

    const field = screen.getByRole("textbox", {
      name: /value for: length/i,
    });
    expect(field).toHaveValue("10,000.2");
    await user.click(field);
    expect(field).toHaveValue("10000.2");
    await user.clear(field);
    await user.type(field, "1000.4");
    await user.keyboard("{Enter}");

    const updatedHydraulicModel = store.get(stagingModelDerivedAtom);
    expect(
      (getPipe(updatedHydraulicModel.assets, IDS.PIPE1) as Pipe).length,
    ).toEqual(1000.4);

    const updatedField = screen.getByRole("textbox", {
      name: /value for: length/i,
    });
    expect(updatedField).not.toHaveFocus();
    expect(updatedField).toHaveValue("1,000.4");
  });

  it("can edit from the keyboard", async () => {
    const IDS = { PIPE1: 1 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aPipe(IDS.PIPE1, { initialStatus: "closed" })
      .build();
    const store = setInitialState({
      hydraulicModel,
      selectedAssetId: IDS.PIPE1,
    });
    const user = userEvent.setup();

    renderComponent(store);

    const selector = screen.getByRole("combobox", {
      name: /initial status/i,
    });
    selector.focus();
    expect(selector).toHaveFocus();

    await user.keyboard("[ArrowDown]");
    expect(screen.getByText(/open/i)).toBeInTheDocument();
    await user.keyboard("[ArrowUp]");
    await user.keyboard("[Enter]");

    expect(selector).toHaveTextContent("Open");
  });

  describe("validations", () => {
    it("commits a negative value in a positive field informationally", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { diameter: 20 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      await user.clear(field);
      await user.type(field, "-10");
      await user.keyboard("{Enter}");

      const updatedHydraulicModel = store.get(stagingModelDerivedAtom);
      expect(
        (getPipe(updatedHydraulicModel.assets, IDS.PIPE1) as Pipe).diameter,
      ).toEqual(-10);

      const updatedField = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      expect(updatedField).toHaveValue("-10");
      expect(updatedField).not.toHaveFocus();
    });

    it("allows cientific notation in positive fields", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { diameter: 20 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      await user.clear(field);
      await user.type(field, "1e-3");
      await user.keyboard("{Enter}");

      const updatedField = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      expect(updatedField).toHaveValue("0.001");
      expect(updatedField).not.toHaveFocus();
    });

    it("ignores text from numeric fields", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { diameter: 20 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      await user.clear(field);
      await user.type(field, "SAM10SAM");
      await user.keyboard("{Enter}");

      const updatedField = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      expect(updatedField).toHaveValue("10");
      expect(updatedField).not.toHaveFocus();
    });

    it("doesn't accept 0 in non nullable properties", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { length: 20 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: length/i,
      });
      await user.clear(field);
      await user.type(field, "0");
      expect(
        screen.getByRole("textbox", { name: /value for: length/i }),
      ).toHaveClass(/warning/i);
      await user.type(field, "10");
      expect(
        screen.getByRole("textbox", { name: /value for: length/i }),
      ).not.toHaveClass(/warning/i);
      await user.keyboard("{Enter}");

      const updatedField = screen.getByRole("textbox", {
        name: /value for: length/i,
      });
      expect(updatedField).toHaveValue("10");
      expect(updatedField).not.toHaveFocus();
    });

    it("commits 0 in a positive field informationally", async () => {
      const IDS = { PIPE1: 1 };
      const hydraulicModel = HydraulicModelBuilder.with()
        .aPipe(IDS.PIPE1, { diameter: 10 })
        .build();
      const store = setInitialState({
        hydraulicModel,
        selectedAssetId: IDS.PIPE1,
      });
      const user = userEvent.setup();

      renderComponent(store);

      const field = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      await user.clear(field);
      await user.type(field, "0");
      expect(
        screen.getByRole("textbox", { name: /value for: diameter/i }),
      ).toHaveClass(/warning/i);
      await user.keyboard("{Enter}");

      const updatedHydraulicModel = store.get(stagingModelDerivedAtom);
      expect(
        (getPipe(updatedHydraulicModel.assets, IDS.PIPE1) as Pipe).diameter,
      ).toEqual(0);

      const updatedField = screen.getByRole("textbox", {
        name: /value for: diameter/i,
      });
      expect(updatedField).toHaveValue("0");
      expect(updatedField).not.toHaveFocus();
    });
  });

  it("updates numeric fields when switching between assets", () => {
    const IDS = { J1: 1, J2: 2, P1: 3, P2: 4 };
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1, {
        label: "Junction_1",
      })
      .aJunctionDemand(IDS.J1, [{ baseDemand: 100 }])
      .aJunction(IDS.J2, {
        label: "Junction_2",
      })
      .aJunctionDemand(IDS.J2, [{ baseDemand: 200 }])
      .aPipe(IDS.P1, {
        label: "Pipe_1",
        diameter: 150,
        length: 500,
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
      })
      .aPipe(IDS.P2, {
        label: "Pipe_2",
        diameter: 300,
        length: 1000,
        startNodeId: IDS.J1,
        endNodeId: IDS.J2,
      })
      .build();

    const store = setInitialState({
      hydraulicModel,
      selectedAssetId: IDS.J1,
    });

    renderComponent(store);

    expectTextPropertyDisplayed("direct demand (l/s)", "100");

    act(() => {
      store.set(selectionAtom, USelection.fromAssetIds([IDS.J2]));
    });

    expectTextPropertyDisplayed("direct demand (l/s)", "200");

    act(() => {
      store.set(selectionAtom, USelection.fromAssetIds([IDS.P1]));
    });

    expectPropertyDisplayed("diameter (mm)", "150");
    expectPropertyDisplayed("length (m)", "500");

    act(() => {
      store.set(selectionAtom, USelection.fromAssetIds([IDS.P2]));
    });

    expectPropertyDisplayed("diameter (mm)", "300");
    expectPropertyDisplayed("length (m)", "1,000");
  });

  const setInitialState = ({
    store = createStore(),
    hydraulicModel = HydraulicModelBuilder.with().build(),
    selectedAssetId,
    simulationData,
  }: {
    store?: Store;
    hydraulicModel?: HydraulicModel;
    selectedAssetId: AssetId;
    simulationData?: SimulationData;
  }): Store => {
    store.set(stagingModelDerivedAtom, hydraulicModel);
    store.set(selectionAtom, USelection.fromAssetIds([selectedAssetId]));

    let simulation: SimulationState = initialSimulationState;

    if (simulationData) {
      const resultsReader = createMockResultsReader(simulationData);
      store.set(simulationStepAtom, 0);
      simulation = {
        status: "success",
        report: "",
        modelVersion: hydraulicModel.version,
        settingsVersion: "",
        epsResultsReader: {
          timestepCount: 1,
          getResultsForTimestep: () => Promise.resolve(resultsReader),
        },
      } as unknown as SimulationState;
    }

    store.set(
      branchStateAtom,
      new Map([
        [
          "main",
          {
            version: hydraulicModel.version,
            hydraulicModel,
            labelManager: new LabelManager(),
            sessionHistory: new SessionHistory(),
            simulation,
            simulationSourceId: "main",
            simulationSettings: defaultSimulationSettings,
          },
        ],
      ]),
    );
    return store;
  };

  const renderComponent = (store: Store) => {
    const persistence = new Persistence(store);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <JotaiProvider store={store}>
          <PersistenceContext.Provider value={persistence}>
            <TooltipProvider>
              <FeatureEditor />
            </TooltipProvider>
          </PersistenceContext.Provider>
        </JotaiProvider>
      </QueryClientProvider>,
    );

    const { result } = renderHook(() => useUndoableTransactions(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <JotaiProvider store={store}>{children}</JotaiProvider>
      ),
    });
    const historyControl = (direction: "undo" | "redo") => {
      result.current.historyControl(direction);
    };
    return historyControl;
  };

  const expectTextPropertyDisplayed = (name: string, value: string) => {
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const label = screen.getByLabelText(
      new RegExp(`label: ${escapedName}`, "i"),
    );
    expect(label).toBeInTheDocument();
    const container = label.closest(".flex.items-center.gap-1");
    expect(container).toHaveTextContent(value);
  };

  const expectPropertyDisplayed = (name: string, value: string) => {
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    expect(
      screen.getAllByLabelText(new RegExp(`label: ${escapedName}`, "i")).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("textbox", {
        name: new RegExp(`value for: ${escapedName}`, "i"),
      }),
    ).toHaveValue(value);
  };
});
