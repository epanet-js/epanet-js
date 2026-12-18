import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Provider, createStore } from "jotai";
import {
  FlowModulatingValveControl,
  LinkAsset,
  NodeAsset,
} from "@epanet-js/hydraulic-model";
import type { UnitsSpec } from "@epanet-js/project-settings";
import { dialogAtom } from "src/state/dialog";
import { FlowModulatingValveTargets } from "./flow-modulating-valve-controls-editor";
import { ValveControlsEditor } from "./valve-controls-editor";

vi.mock("echarts-for-react", () => ({
  default: () => <div data-testid="curve-chart" />,
}));

const IDS = { V1: 1, J1: 2, J2: 3, J3: 4, P1: 5, PU1: 6 } as const;
const SETTING = 25;

const aNode = (id: number, label: string) =>
  ({
    id,
    label,
    type: "junction",
    isNode: true,
    isActive: true,
    coordinates: [0, 0],
    feature: { properties: { type: "junction" } },
  }) as unknown as NodeAsset;

const aLink = (id: number, label: string, type: string) =>
  ({ id, label, type, isNode: false, isActive: true }) as unknown as LinkAsset;

const TARGETS: FlowModulatingValveTargets = {
  isValid: () => true,
  nodes: [aNode(IDS.J1, "J1"), aNode(IDS.J2, "J2"), aNode(IDS.J3, "J3")],
  links: [
    aLink(IDS.V1, "V1", "valve"),
    aLink(IDS.P1, "P1", "pipe"),
    aLink(IDS.PU1, "PU1", "pump"),
  ],
  outletNodeId: IDS.J2,
  units: { pressure: "m", flow: "l/s" } as unknown as UnitsSpec,
};

const Harness = ({
  initialControl = null,
  hasRawControls = false,
  onChange,
}: {
  initialControl?: FlowModulatingValveControl | null;
  hasRawControls?: boolean;
  onChange: (control: FlowModulatingValveControl | null) => void;
}) => {
  const [control, setControl] = useState(initialControl);
  return (
    <ValveControlsEditor
      valveId={IDS.V1}
      setting={SETTING}
      control={control}
      flowModulating={TARGETS}
      hasRawControls={hasRawControls}
      onControlChange={(next) => {
        if (next !== null && next.type !== "flow-modulating-valve") return;
        onChange(next);
        setControl(next);
      }}
    />
  );
};

const renderFlowModulated = async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  await selectOption(user, "Type", "Flow modulated");
  return { user, onChange, lastControl: () => lastControlOf(onChange) };
};

describe("valve controls editor", () => {
  it("creates the control with its defaults and removes it", async () => {
    const { user, onChange } = await renderFlowModulated();

    expect(onChange).toHaveBeenLastCalledWith({
      id: expect.any(String),
      type: "flow-modulating-valve",
      linkId: IDS.V1,
      points: [
        { flow: 0, pressure: SETTING },
        { flow: 1, pressure: SETTING + 1 },
      ],
      interpolate: true,
      sensorLinkId: IDS.V1,
      controlNodeId: IDS.J2,
    });

    await selectOption(user, "Type", "None");

    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("adds a point past the last flow, edits it and deletes it", async () => {
    const { user, lastControl } = await renderFlowModulated();

    await user.click(screen.getByRole("button", { name: /add point/i }));
    expect(lastControl().points).toEqual([
      { flow: 0, pressure: SETTING },
      { flow: 1, pressure: SETTING + 1 },
      { flow: 2, pressure: SETTING + 1 },
    ]);

    await editCell(user, 2, 0, "4");
    await editCell(user, 2, 1, "30");
    await user.click(screen.getByRole("button", { name: /add point/i }));
    expect(lastControl().points).toEqual([
      { flow: 0, pressure: SETTING },
      { flow: 1, pressure: SETTING + 1 },
      { flow: 4, pressure: 30 },
      { flow: 7, pressure: 30 },
    ]);

    await openRowActions(user, 2);
    await user.click(screen.getByRole("menuitem", { name: /delete/i }));
    expect(lastControl().points).toEqual([
      { flow: 0, pressure: SETTING },
      { flow: 1, pressure: SETTING + 1 },
      { flow: 7, pressure: 30 },
    ]);
  });

  it("keeps an out-of-sequence value and flags the cell until the table is fixed", async () => {
    const { user, lastControl } = await renderFlowModulated();

    await editCell(user, 0, 0, "5");
    expect(lastControl().points.map((p) => p.flow)).toEqual([5, 1]);
    expect(getCell(0, 0)).toHaveClass("bg-warning-subtle");
    expect(getCell(1, 0)).toHaveClass("bg-warning-subtle");

    await editCell(user, 1, 0, "8");
    expect(lastControl().points.map((p) => p.flow)).toEqual([5, 8]);
    expect(getCell(0, 0)).not.toHaveClass("bg-warning-subtle");
    expect(getCell(1, 0)).not.toHaveClass("bg-warning-subtle");
  });

  it("accepts pressures that decrease", async () => {
    const { user, lastControl } = await renderFlowModulated();

    await editCell(user, 0, 1, "30");
    expect(lastControl().points.map((p) => p.pressure)).toEqual([
      30,
      SETTING + 1,
    ]);
    expect(getCell(0, 1)).not.toHaveClass("bg-warning-subtle");
    expect(getCell(1, 1)).not.toHaveClass("bg-warning-subtle");
  });

  it("inserts a row below halfway to the next flow", async () => {
    const { user, lastControl } = await renderFlowModulated();
    await editCell(user, 1, 0, "6");

    await openRowActions(user, 0);
    await user.click(
      screen.getByRole("menuitem", { name: /insert row below/i }),
    );

    expect(lastControl().points.map((p) => p.flow)).toEqual([0, 3, 6]);
  });

  it("reads the flow from another link and returns to the valve", async () => {
    const { user, lastControl } = await renderFlowModulated();

    await selectOption(user, "Flow through", "PU1");
    expect(lastControl().sensorLinkId).toBe(IDS.PU1);

    await clearSelector(user, "Flow through", "This valve");
    expect(lastControl().sensorLinkId).toBe(IDS.V1);
  });

  it("holds a remote node and returns to the outlet", async () => {
    const { user, lastControl } = await renderFlowModulated();

    await selectOption(user, "Control node", "J3");
    expect(lastControl().controlNodeId).toBe(IDS.J3);

    await clearSelector(user, "Control node", "J2 (outlet of this valve)");
    expect(lastControl().controlNodeId).toBe(IDS.J2);
  });

  it("toggles linear interpolation", async () => {
    const { user, lastControl } = await renderFlowModulated();

    await user.click(
      screen.getByRole("checkbox", { name: "Linear interpolation" }),
    );

    expect(lastControl().interpolate).toBe(false);
  });

  it("opens the controls dialog from the legacy controls notice", async () => {
    const user = userEvent.setup();
    const store = createStore();
    render(
      <Provider store={store}>
        <Harness hasRawControls onChange={vi.fn()} />
      </Provider>,
    );

    await user.click(
      screen.getByRole("button", { name: /legacy epanet controls detected/i }),
    );

    expect(store.get(dialogAtom)).toEqual({ type: "controls" });
  });
});

const lastControlOf = (onChange: ReturnType<typeof vi.fn>) =>
  onChange.mock.lastCall![0] as FlowModulatingValveControl;

const selectOption = async (
  user: ReturnType<typeof userEvent.setup>,
  combobox: string,
  option: string,
) => {
  await user.click(screen.getByRole("combobox", { name: combobox }));
  await user.click(await screen.findByRole("option", { name: option }));
};

const clearSelector = async (
  user: ReturnType<typeof userEvent.setup>,
  combobox: string,
  clearLabel: string,
) => {
  await user.click(screen.getByRole("combobox", { name: combobox }));
  await user.click(await screen.findByRole("button", { name: clearLabel }));
};

const getRows = () => screen.getAllByRole("row").slice(1);

const getCell = (rowIndex: number, colIndex: number) =>
  within(getRows()[rowIndex]).getAllByRole("gridcell")[colIndex];

const editCell = async (
  user: ReturnType<typeof userEvent.setup>,
  rowIndex: number,
  colIndex: number,
  value: string,
) => {
  const cell = getCell(rowIndex, colIndex);
  await user.click(cell);
  await user.dblClick(cell);
  const input = within(cell).getByRole<HTMLInputElement>("textbox");
  await user.clear(input);
  await user.keyboard(`${value}{Enter}`);
};

const openRowActions = async (
  user: ReturnType<typeof userEvent.setup>,
  rowIndex: number,
) => {
  const buttons = screen.getAllByRole("button", { name: /actions/i });
  await user.click(buttons[rowIndex]);
};
