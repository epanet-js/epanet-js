import { act, render, screen } from "@testing-library/react";
import { Provider as JotaiProvider, createStore } from "jotai";
import { vi } from "vitest";
import { contentViewAtom } from "src/state/content-view";
import { ModelBuildView } from "./model-build-view";

vi.mock("src/global-config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("src/global-config")>()),
  modelBuilderUrl: "https://builder.example/?embedded=true",
}));

vi.mock("src/hooks/use-feature-flags", () => ({
  useEnabledFeatureFlags: () => [],
  useFeatureFlag: () => false,
  useReportFeatureFlagUsage: () => () => {},
}));
vi.mock("src/commands/open-project", () => ({
  useOpenProjectFile: () => vi.fn(),
}));
vi.mock("src/infra/user-tracking", () => ({
  useUserTracking: () => ({ capture: vi.fn() }),
}));

const postStepFromModelBuilder = (step: string) => {
  window.dispatchEvent(
    new MessageEvent("message", {
      data: {
        type: "contextChanged",
        data: { source: "epanet-model-builder", context: { step } },
      },
      source:
        screen.getByTitle<HTMLIFrameElement>("Import from GIS").contentWindow,
    }),
  );
};

describe("ModelBuildView", () => {
  it("does not reopen on a step change sent after exiting", () => {
    const store = createStore();
    store.set(contentViewAtom, { type: "modelBuild", step: null });
    render(
      <JotaiProvider store={store}>
        <ModelBuildView />
      </JotaiProvider>,
    );

    act(() => postStepFromModelBuilder("dataSources"));
    expect(store.get(contentViewAtom)).toEqual({
      type: "modelBuild",
      step: "dataSources",
    });

    act(() => store.set(contentViewAtom, null));
    act(() => postStepFromModelBuilder("layerAssignment"));

    expect(store.get(contentViewAtom)).toBeNull();
  });
});
