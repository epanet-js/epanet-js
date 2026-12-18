import { AssetId, LinkAsset, NodeAsset } from "../asset-types";
import { AssetsMap } from "../assets-map";
import {
  Control,
  Controls,
  FlowModulatingValveControl,
  VariableSpeedPumpControl,
  buildDefaultVspFlowControl,
  buildDefaultVspPressureControl,
} from "./types";

export const detachControlReferences = (
  controls: Controls,
  removedIds: ReadonlySet<AssetId>,
  assets: AssetsMap,
): Controls | null => {
  let changed = false;
  const next: Controls = [];
  for (const control of controls) {
    const detached = detachControl(control, removedIds, assets);
    if (detached !== control) changed = true;
    if (detached) next.push(detached);
  }
  return changed ? next : null;
};

export const remapControlLinkReference = (
  controls: Controls,
  from: AssetId,
  to: AssetId,
): Controls | null => {
  let changed = false;
  const next = controls.map((control) => {
    const remapped = remapLinkReference(control, from, to);
    if (remapped !== control) changed = true;
    return remapped;
  });
  return changed ? next : null;
};

export const remapControlNodeReference = (
  controls: Controls,
  from: AssetId,
  to: NodeAsset,
): Controls | null => {
  let changed = false;
  const next: Controls = [];
  for (const control of controls) {
    const remapped = remapNodeReference(control, from, to);
    if (remapped !== control) changed = true;
    if (remapped) next.push(remapped);
  }
  return changed ? next : null;
};

const detachControl = (
  control: Control,
  removedIds: ReadonlySet<AssetId>,
  assets: AssetsMap,
): Control | null => {
  if (removedIds.has(control.linkId)) return null;
  switch (control.type) {
    case "timed-setting":
    case "valve-timed-setting":
      return control;
    case "level-setting":
      return removedIds.has(control.tankId) ? null : control;
    case "variable-speed-pump":
      return detachVariableSpeedPump(control, removedIds, assets);
    case "flow-modulating-valve":
      return detachFlowModulatingValve(control, removedIds, assets);
    case "level-opening":
      return removedIds.has(control.tankId) ? null : control;
  }
};

const detachFlowModulatingValve = (
  control: FlowModulatingValveControl,
  removedIds: ReadonlySet<AssetId>,
  assets: AssetsMap,
): FlowModulatingValveControl | null => {
  let next = control;
  if (removedIds.has(next.sensorLinkId)) {
    next = { ...next, sensorLinkId: next.linkId };
  }
  if (removedIds.has(next.controlNodeId)) {
    const outlet = outletOf(next.linkId, removedIds, assets);
    if (!outlet) return null;
    next = { ...next, controlNodeId: outlet.id };
  }
  return next;
};

const detachVariableSpeedPump = (
  control: VariableSpeedPumpControl,
  removedIds: ReadonlySet<AssetId>,
  assets: AssetsMap,
): VariableSpeedPumpControl | null => {
  let next = control;
  if (removedIds.has(next.targetId)) {
    const fallback = defaultTargetOf(next, removedIds, assets);
    if (!fallback) return null;
    next = fallback;
  }
  if (next.tankLevels && removedIds.has(next.tankLevels.tankId)) {
    next = withoutTankLevels(next);
  }
  if (next.laggedPumpIds.some((id) => removedIds.has(id))) {
    next = {
      ...next,
      laggedPumpIds: next.laggedPumpIds.filter((id) => !removedIds.has(id)),
    };
  }
  return next;
};

const defaultTargetOf = (
  control: VariableSpeedPumpControl,
  removedIds: ReadonlySet<AssetId>,
  assets: AssetsMap,
): VariableSpeedPumpControl | null => {
  if (control.quantity === "flow") {
    return buildDefaultVspFlowControl(control.linkId, control, control.id);
  }
  const outlet = outletOf(control.linkId, removedIds, assets);
  if (!outlet) return null;
  return buildDefaultVspPressureControl(
    control.linkId,
    outlet,
    control,
    control.id,
  );
};

const outletOf = (
  linkId: AssetId,
  removedIds: ReadonlySet<AssetId>,
  assets: AssetsMap,
): NodeAsset | null => {
  const link = assets.get(linkId);
  if (!link || !link.isLink) return null;
  const outletId = (link as LinkAsset).connections[1];
  if (removedIds.has(outletId)) return null;
  const outlet = assets.get(outletId);
  return outlet && outlet.isNode ? (outlet as NodeAsset) : null;
};

const withoutTankLevels = (
  control: VariableSpeedPumpControl,
): VariableSpeedPumpControl => {
  const next = { ...control };
  delete next.tankLevels;
  return next;
};

const remapNodeReference = (
  control: Control,
  from: AssetId,
  to: NodeAsset,
): Control | null => {
  const isTank = to.type === "tank";
  switch (control.type) {
    case "timed-setting":
    case "valve-timed-setting":
      return control;
    case "level-setting":
      if (control.tankId !== from) return control;
      return isTank ? { ...control, tankId: to.id } : null;
    case "variable-speed-pump":
      return remapVariableSpeedPumpNode(control, from, to);
    case "flow-modulating-valve":
      if (control.controlNodeId !== from) return control;
      return { ...control, controlNodeId: to.id };
    case "level-opening":
      if (control.tankId !== from) return control;
      return isTank ? { ...control, tankId: to.id } : null;
  }
};

const remapVariableSpeedPumpNode = (
  control: VariableSpeedPumpControl,
  from: AssetId,
  to: NodeAsset,
): VariableSpeedPumpControl => {
  const isTank = to.type === "tank";
  let next = control;
  if (next.quantity !== "flow" && next.targetId === from) {
    next = {
      ...next,
      targetId: to.id,
      quantity: isTank ? "level" : "pressure",
    };
  }
  if (next.tankLevels?.tankId === from) {
    next = isTank
      ? { ...next, tankLevels: { ...next.tankLevels, tankId: to.id } }
      : withoutTankLevels(next);
  }
  return next;
};

const remapLinkReference = (
  control: Control,
  from: AssetId,
  to: AssetId,
): Control => {
  if (control.type === "flow-modulating-valve") {
    if (control.sensorLinkId !== from) return control;
    return { ...control, sensorLinkId: to };
  }
  if (control.type !== "variable-speed-pump") return control;
  const remapsTarget = control.targetId === from;
  const remapsLaggedPump = control.laggedPumpIds.includes(from);
  if (!remapsTarget && !remapsLaggedPump) return control;
  return {
    ...control,
    ...(remapsTarget && { targetId: to }),
    ...(remapsLaggedPump && {
      laggedPumpIds: control.laggedPumpIds.map((id) => (id === from ? to : id)),
    }),
  };
};
