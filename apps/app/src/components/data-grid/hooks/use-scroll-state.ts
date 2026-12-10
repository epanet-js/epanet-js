import { RefObject, useEffect, useState } from "react";

export type ScrollState = {
  hasVerticalScroll: boolean;
  hasHorizontalScroll: boolean;
  scrollbarWidth: number;
  scrollbarHeight: number;
};

const initialState: ScrollState = {
  hasVerticalScroll: false,
  hasHorizontalScroll: false,
  scrollbarWidth: 0,
  scrollbarHeight: 0,
};

export function useScrollState(ref: RefObject<HTMLElement | null>) {
  const [state, setState] = useState<ScrollState>(initialState);

  useEffect(
    function captureScrollState() {
      const el = ref.current;
      if (!el) return;

      const update = () => {
        const style = getComputedStyle(el);
        const borderX =
          (parseFloat(style.borderLeftWidth) || 0) +
          (parseFloat(style.borderRightWidth) || 0);
        const borderY =
          (parseFloat(style.borderTopWidth) || 0) +
          (parseFloat(style.borderBottomWidth) || 0);
        const next: ScrollState = {
          hasVerticalScroll: el.scrollHeight > el.clientHeight,
          hasHorizontalScroll: el.scrollWidth > el.clientWidth,
          scrollbarWidth: Math.max(
            0,
            el.offsetWidth - el.clientWidth - borderX,
          ),
          scrollbarHeight: Math.max(
            0,
            el.offsetHeight - el.clientHeight - borderY,
          ),
        };
        // Avoid re-render loop by bailing out when nothing changed
        setState((prev) =>
          prev.hasVerticalScroll === next.hasVerticalScroll &&
          prev.hasHorizontalScroll === next.hasHorizontalScroll &&
          prev.scrollbarWidth === next.scrollbarWidth &&
          prev.scrollbarHeight === next.scrollbarHeight
            ? prev
            : next,
        );
      };

      update();
      const resizeObserver = new ResizeObserver(update);
      resizeObserver.observe(el);
      return () => resizeObserver.disconnect();
    },
    [ref],
  );

  return state;
}
