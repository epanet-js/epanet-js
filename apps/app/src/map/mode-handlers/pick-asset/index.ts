import { useAtomValue, useSetAtom } from "jotai";
import noop from "lodash/noop";
import throttle from "lodash/throttle";
import type { HandlerContext } from "src/types";
import type { ScriptTargets } from "src/lib/scripting";
import { cursorStyleAtom } from "src/state/map";
import { Mode, modeAtom } from "src/state/mode";
import {
  scriptAssetPickAtom,
  scriptParameterInputsAtom,
  withParameterInput,
} from "src/state/scripts";
import { useClickedAsset, useClickedCustomerPoint } from "../utils";

export function usePickAssetHandlers({
  hydraulicModel,
  map,
}: HandlerContext): Handlers {
  const { getClickedAsset } = useClickedAsset(map, hydraulicModel.assets);
  const { getClickedCustomerPoint } = useClickedCustomerPoint(map);
  const pick = useAtomValue(scriptAssetPickAtom);
  const setInputs = useSetAtom(scriptParameterInputsAtom);
  const setMode = useSetAtom(modeAtom);
  const setCursor = useSetAtom(cursorStyleAtom);

  const targetAt = (
    e: mapboxgl.MapMouseEvent | mapboxgl.MapTouchEvent,
  ): ScriptTargets | "forbidden" | null => {
    if (!pick) return null;
    const asset = getClickedAsset(e);
    if (asset && pick.types.includes(asset.type)) {
      return { assetIds: [asset.id], customerPointIds: [] };
    }
    const customerPoint = getClickedCustomerPoint(e);
    if (customerPoint && pick.types.includes("customerPoint")) {
      return { assetIds: [], customerPointIds: [customerPoint.id] };
    }
    return asset || customerPoint ? "forbidden" : null;
  };

  const exit = () => {
    setCursor("");
    setMode({ mode: Mode.NONE });
  };

  return {
    click: (e) => {
      e.preventDefault();
      const target = targetAt(e);
      if (!pick || target === null || target === "forbidden") return;
      setInputs((current) =>
        withParameterInput(current, pick.declaration, pick.key, target),
      );
      exit();
    },
    move: throttle(
      (e: mapboxgl.MapMouseEvent | mapboxgl.MapTouchEvent) => {
        const target = targetAt(e);
        if (target === null) return setCursor("");
        setCursor(target === "forbidden" ? "not-allowed" : "pointer");
      },
      16,
      { trailing: false },
    ),
    down: noop,
    up: noop,
    double: noop,
    keydown: noop,
    keyup: noop,
    exit,
  };
}
