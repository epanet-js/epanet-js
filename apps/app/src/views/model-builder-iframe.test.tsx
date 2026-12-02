import { render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { ModelBuilderFrame } from "./model-builder-iframe";

const builderUrl = vi.hoisted(() => "https://builder.example/?embedded=true");
const openProjectFile = vi.hoisted(() => vi.fn());
const enabledFlags = vi.hoisted(() => ({ value: [] as string[] }));
const reportFeatureFlagUsage = vi.hoisted(() => vi.fn());

vi.mock("src/global-config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("src/global-config")>()),
  modelBuilderUrl: builderUrl,
}));

vi.mock("src/hooks/use-feature-flags", () => ({
  useEnabledFeatureFlags: () => enabledFlags.value,
  useFeatureFlag: (name: string) => enabledFlags.value.includes(name),
  useReportFeatureFlagUsage: () => reportFeatureFlagUsage,
}));

vi.mock("src/commands/open-project", () => ({
  useOpenProjectFile: () => openProjectFile,
}));
vi.mock("src/commands/save-project", () => ({
  projectExtension: ".ejsdb",
}));
vi.mock("src/commands/check-unsaved-changes", () => ({
  // run the guarded callback immediately
  useUnsavedChangesCheck: () => (cb: () => void) => cb(),
}));
vi.mock("src/infra/user-tracking", () => ({
  useUserTracking: () => ({ capture: vi.fn() }),
}));

// The iframe envelope is { type, data: { source, ... } }.
const postMessageToWindow = (
  envelope: {
    type: string;
    data: Record<string, unknown>;
  },
  source: Window | null = builderWindow(),
) => {
  window.dispatchEvent(new MessageEvent("message", { data: envelope, source }));
};

const builderWindow = () =>
  screen.getByTitle<HTMLIFrameElement>("Import from GIS").contentWindow;

const postFromModelBuilder = (type: string, data: Record<string, unknown>) =>
  postMessageToWindow({
    type,
    data: { ...data, source: "epanet-model-builder" },
  });

describe("ModelBuilderFrame", () => {
  beforeEach(() => {
    openProjectFile.mockReset();
    reportFeatureFlagUsage.mockReset();
    enabledFlags.value = [];
  });

  it("loads the model-builder URL", () => {
    render(<ModelBuilderFrame onContextChange={vi.fn()} />);

    const src = new URL(
      screen.getByTitle<HTMLIFrameElement>("Import from GIS").src,
    );
    expect(`${src.origin}${src.pathname}`).toBe("https://builder.example/");
    expect(src.searchParams.get("embedded")).toBe("true");
  });

  it("forwards the host locale onto the iframe URL", () => {
    render(<ModelBuilderFrame onContextChange={vi.fn()} />);

    const src = new URL(
      screen.getByTitle<HTMLIFrameElement>("Import from GIS").src,
    );
    expect(src.searchParams.get("locale")).toBe("en");
  });

  it("forwards the host's enabled feature flags onto the iframe URL", () => {
    enabledFlags.value = ["FLAG_TEST_ERRORS", "FLAG_NULL_VALUES"];

    render(<ModelBuilderFrame onContextChange={vi.fn()} />);

    const src = new URL(
      screen.getByTitle<HTMLIFrameElement>("Import from GIS").src,
    );
    expect(src.searchParams.get("embedded")).toBe("true");
    expect(src.searchParams.get("FLAG_TEST_ERRORS")).toBe("true");
    expect(src.searchParams.get("FLAG_NULL_VALUES")).toBe("true");
  });

  it("opens the received .ejsdb as a project", async () => {
    render(<ModelBuilderFrame onContextChange={vi.fn()} />);

    const ejsdbBytes = new Uint8Array([1, 2, 3, 4]);
    postFromModelBuilder("modelBuildEjsdbComplete", {
      ejsdbBytes,
      timestamp: "2026-06-03T00:00:00.000Z",
    });

    await waitFor(() => expect(openProjectFile).toHaveBeenCalledTimes(1));
    const [file, source] = openProjectFile.mock.calls[0];
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toMatch(/\.ejsdb$/);
    expect(source).toBe("modelBuilder");
  });

  it("reports the flags the model builder reads as used", () => {
    render(<ModelBuilderFrame onContextChange={vi.fn()} />);

    postFromModelBuilder("featureFlagCalled", { name: "FLAG_TEST_ERRORS" });

    expect(reportFeatureFlagUsage).toHaveBeenCalledWith("FLAG_TEST_ERRORS");
  });

  it("ignores messages from other windows", () => {
    render(<ModelBuilderFrame onContextChange={vi.fn()} />);

    postMessageToWindow(
      {
        type: "modelBuildEjsdbComplete",
        data: {
          ejsdbBytes: new Uint8Array([1]),
          timestamp: "2026-06-03T00:00:00.000Z",
          source: "epanet-model-builder",
        },
      },
      window,
    );

    expect(openProjectFile).not.toHaveBeenCalled();
  });

  it("ignores messages from other sources", () => {
    render(<ModelBuilderFrame onContextChange={vi.fn()} />);

    postMessageToWindow({
      type: "modelBuildEjsdbComplete",
      data: {
        ejsdbBytes: new Uint8Array([1]),
        timestamp: "2026-06-03T00:00:00.000Z",
        source: "someone-else",
      },
    });

    expect(openProjectFile).not.toHaveBeenCalled();
  });
});
