import { render } from "@testing-library/react";
import { usePaywall } from "./use-paywall";
import type { Permissions } from "./use-permissions";

const defaultPermissions: Permissions = {
  canAddCustomLayers: false,
  canUseScenarios: false,
  canUseElevations: false,
  canRefreshElevations: false,
  canUsePipeAttributes: false,
  canUseAdvancedModelBuild: false,
  canValidateModelAttributes: false,
  canUsePipeLibrary: false,
  canUseCustomAttributes: false,
  canManageCollections: false,
  canImportSynergi: false,
  canImportInfoworks: false,
  canImportSensorData: false,
  canUseDemandPatternRules: false,
  canRunScripts: false,
  canEditScripts: false,
  canUseScriptAssistant: false,
  canUpgrade: true,
  canManageOrganization: false,
};

const permissionsRef: { current: Permissions } = {
  current: defaultPermissions,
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

const captureDialog = (feature: Parameters<typeof usePaywall>[0]) => {
  let result: ReturnType<typeof usePaywall> | undefined;
  const Probe = () => {
    result = usePaywall(feature);
    return null;
  };
  render(<Probe />);
  return result;
};

describe("usePaywall", () => {
  beforeEach(() => {
    permissionsRef.current = { ...defaultPermissions };
  });

  it("returns null when the user has the matching permission", () => {
    permissionsRef.current = {
      ...defaultPermissions,
      canUsePipeAttributes: true,
    };
    expect(captureDialog("pipeAttributes")).toBeNull();
  });

  it("returns the upgrade dialog for pipeAttributes when locked", () => {
    expect(captureDialog("pipeAttributes")).toEqual({
      type: "upgrade",
      feature: "pipeAttributes",
    });
  });

  it("returns the featurePaywall dialog for scenarios when locked", () => {
    expect(captureDialog("scenarios")).toEqual({
      type: "featurePaywall",
      feature: "scenarios",
    });
  });

  it("returns the featurePaywall dialog for elevations when locked", () => {
    expect(captureDialog("elevations")).toEqual({
      type: "featurePaywall",
      feature: "elevations",
    });
  });

  it("returns the featurePaywall dialog for customLayers when locked", () => {
    expect(captureDialog("customLayers")).toEqual({
      type: "featurePaywall",
      feature: "customLayers",
    });
  });

  it("returns null for customAttributes when the user has the permission", () => {
    permissionsRef.current = {
      ...defaultPermissions,
      canUseCustomAttributes: true,
    };
    expect(captureDialog("customAttributes")).toBeNull();
  });

  it("returns the featurePaywall dialog for customAttributes when locked", () => {
    expect(captureDialog("customAttributes")).toEqual({
      type: "featurePaywall",
      feature: "customAttributes",
    });
  });

  it("returns null for convertModel when the user has the permission", () => {
    permissionsRef.current = {
      ...defaultPermissions,
      canImportSynergi: true,
    };
    expect(captureDialog("convertModel")).toBeNull();
  });

  it("returns the featurePaywall dialog for convertModel when locked", () => {
    expect(captureDialog("convertModel")).toEqual({
      type: "featurePaywall",
      feature: "convertModel",
    });
  });

  it("returns the featurePaywall dialog for sensorData when locked", () => {
    expect(captureDialog("sensorData")).toEqual({
      type: "featurePaywall",
      feature: "sensorData",
    });
  });

  it("returns null for sensorData when the user has the permission", () => {
    permissionsRef.current = {
      ...defaultPermissions,
      canImportSensorData: true,
    };
    expect(captureDialog("sensorData")).toBeNull();
  });
});
