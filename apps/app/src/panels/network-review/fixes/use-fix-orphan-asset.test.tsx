import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { CommandContainer } from "src/commands/__helpers__/command-container";
import { setInitialState } from "src/__helpers__/state";
import { stubUserTracking } from "src/__helpers__/user-tracking";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import type { Store } from "src/state";
import { useFixOrphanAsset } from "./use-fix-orphan-asset";

describe("useFixOrphanAsset", () => {
  it("removes the raw controls that name a deleted orphan node", async () => {
    const IDS = { J1: 1, J2: 2 } as const;
    stubUserTracking();
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .aJunction(IDS.J2)
      .aSimpleControl({
        template: "NODE {{0}} ABOVE 10",
        assetReferences: [{ assetId: IDS.J1 }],
      })
      .aSimpleControl({
        template: "NODE {{0}} ABOVE 20",
        assetReferences: [{ assetId: IDS.J2 }],
      })
      .build();
    const store = setInitialState({ hydraulicModel });
    renderFix(store, IDS.J1);

    await userEvent.click(screen.getByRole("button", { name: "fix" }));

    const updated = store.get(stagingModelDerivedAtom);
    expect(updated.assets.has(IDS.J1)).toBe(false);
    expect(
      updated.rawControls.simple.map((control) => control.assetReferences),
    ).toEqual([[{ assetId: IDS.J2, isActionTarget: false }]]);
  });

  const FixButton = ({ assetId }: { assetId: number }) => {
    const { fix } = useFixOrphanAsset();
    return (
      <button aria-label="fix" onClick={() => fix(assetId)}>
        Fix
      </button>
    );
  };

  const renderFix = (store: Store, assetId: number) => {
    render(
      <CommandContainer store={store}>
        <FixButton assetId={assetId} />
      </CommandContainer>,
    );
  };
});
