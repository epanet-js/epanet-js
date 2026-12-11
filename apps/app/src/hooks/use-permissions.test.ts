import { describe, it, expect } from "vitest";
import { resolvePermissions } from "./use-permissions";
import { Plan } from "@epanet-js/account-plans";

describe("resolvePermissions", () => {
  it("free plan cannot use paid features but can upgrade", () => {
    const p = resolvePermissions("free", false, false, false);
    expect(p.canAddCustomLayers).toBe(false);
    expect(p.canUseScenarios).toBe(false);
    expect(p.canUseElevations).toBe(false);
    expect(p.canUsePipeAttributes).toBe(false);
    expect(p.canValidateModelAttributes).toBe(false);
    expect(p.canUsePipeLibrary).toBe(false);
    expect(p.canUseCustomAttributes).toBe(false);
    expect(p.canImportSynergi).toBe(false);
    expect(p.canImportInfoworks).toBe(false);
    expect(p.canImportSensorData).toBe(false);
    expect(p.canUseDemandPatternRules).toBe(false);
    expect(p.canUpgrade).toBe(true);
    expect(p.canManageOrganization).toBe(false);
  });

  it.each(["pro", "personal", "teams"] satisfies Plan[])(
    "%s plan can use all features (including early access) but cannot upgrade",
    (plan) => {
      const p = resolvePermissions(plan, false, false, false);
      expect(p.canAddCustomLayers).toBe(true);
      expect(p.canUseScenarios).toBe(true);
      expect(p.canUseElevations).toBe(true);
      expect(p.canUsePipeAttributes).toBe(true);
      expect(p.canValidateModelAttributes).toBe(true);
      expect(p.canUsePipeLibrary).toBe(true);
      expect(p.canUseCustomAttributes).toBe(true);
      expect(p.canImportSynergi).toBe(true);
      expect(p.canImportInfoworks).toBe(true);
      expect(p.canImportSensorData).toBe(true);
      expect(p.canUseDemandPatternRules).toBe(true);
      expect(p.canUpgrade).toBe(false);
      expect(p.canManageOrganization).toBe(false);
    },
  );

  it("education plan has paid features but not early-access features", () => {
    const p = resolvePermissions("education", false, false, false);
    expect(p.canAddCustomLayers).toBe(true);
    expect(p.canImportSensorData).toBe(true);
    expect(p.canUseDemandPatternRules).toBe(true);
    expect(p.canUseScenarios).toBe(true);
    expect(p.canUseElevations).toBe(true);
    expect(p.canUsePipeAttributes).toBe(true);
    expect(p.canValidateModelAttributes).toBe(true);
    expect(p.canUpgrade).toBe(false);
    expect(p.canManageOrganization).toBe(false);
  });

  it("free plan with active trial can use paid features but can still upgrade", () => {
    const p = resolvePermissions("free", true, false, false);
    expect(p.canAddCustomLayers).toBe(true);
    expect(p.canUseScenarios).toBe(true);
    expect(p.canUseElevations).toBe(true);
    expect(p.canUsePipeAttributes).toBe(true);
    expect(p.canUseAdvancedModelBuild).toBe(true);
    expect(p.canValidateModelAttributes).toBe(true);
    expect(p.canUseCustomAttributes).toBe(true);
    expect(p.canImportSynergi).toBe(true);
    expect(p.canImportInfoworks).toBe(true);
    expect(p.canImportSensorData).toBe(true);
    expect(p.canUseDemandPatternRules).toBe(true);
    expect(p.canUpgrade).toBe(true);
    expect(p.canManageOrganization).toBe(false);
  });

  it("free plan on a demo network can use the features the demo showcases", () => {
    const p = resolvePermissions("free", false, false, true);
    expect(p.canUsePipeAttributes).toBe(true);
    expect(p.canUsePipeLibrary).toBe(true);
    expect(p.canUseCustomAttributes).toBe(true);
    expect(p.canUseScenarios).toBe(true);
    expect(p.canImportSensorData).toBe(true);
    expect(p.canUseDemandPatternRules).toBe(true);
    expect(p.canAddCustomLayers).toBe(false);
    expect(p.canUseElevations).toBe(false);
    expect(p.canValidateModelAttributes).toBe(false);
    expect(p.canImportSynergi).toBe(false);
    expect(p.canImportInfoworks).toBe(false);
    expect(p.canUpgrade).toBe(true);
  });

  it.each(["pro", "teams", "education"] satisfies Plan[])(
    "%s plan can use the v2 model builder",
    (plan) => {
      expect(
        resolvePermissions(plan, false, false, false).canUseAdvancedModelBuild,
      ).toBe(true);
    },
  );

  it.each(["free", "personal"] satisfies Plan[])(
    "%s plan cannot use the v2 model builder",
    (plan) => {
      expect(
        resolvePermissions(plan, false, false, false).canUseAdvancedModelBuild,
      ).toBe(false);
    },
  );

  it.each(["pro", "personal", "teams", "education"] satisfies Plan[])(
    "%s plan can run and edit scripts",
    (plan) => {
      const p = resolvePermissions(plan, false, false, false);
      expect(p.canRunScripts).toBe(true);
      expect(p.canEditScripts).toBe(true);
    },
  );

  it("free plan with active trial can run and edit scripts", () => {
    const p = resolvePermissions("free", true, false, false);
    expect(p.canRunScripts).toBe(true);
    expect(p.canEditScripts).toBe(true);
  });

  it("free plan can run and edit scripts only on a demo network", () => {
    expect(resolvePermissions("free", false, false, false)).toMatchObject({
      canRunScripts: false,
      canEditScripts: false,
    });
    expect(resolvePermissions("free", false, false, true)).toMatchObject({
      canRunScripts: true,
      canEditScripts: true,
    });
  });

  it.each(["pro", "teams"] satisfies Plan[])(
    "%s plan can use the scripting assistant",
    (plan) => {
      expect(
        resolvePermissions(plan, false, false, false).canUseScriptAssistant,
      ).toBe(true);
    },
  );

  it.each(["free", "personal", "education"] satisfies Plan[])(
    "%s plan cannot use the scripting assistant, even on a demo network",
    (plan) => {
      expect(
        resolvePermissions(plan, false, false, true).canUseScriptAssistant,
      ).toBe(false);
    },
  );

  it("an active trial cannot use the scripting assistant", () => {
    expect(
      resolvePermissions("free", true, false, false).canUseScriptAssistant,
    ).toBe(false);
    expect(
      resolvePermissions("pro", true, false, false).canUseScriptAssistant,
    ).toBe(false);
  });

  it("org admin can manage organization", () => {
    const p = resolvePermissions("teams", false, true, false);
    expect(p.canManageOrganization).toBe(true);
  });

  it("non-admin cannot manage organization", () => {
    const p = resolvePermissions("teams", false, false, false);
    expect(p.canManageOrganization).toBe(false);
  });
});
