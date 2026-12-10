import { RefObject, useLayoutEffect, useState } from "react";

export function useElementHeight(
  element: HTMLElement | null,
  box: "content" | "border" = "content",
) {
  const [height, setHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(
    function captureElementHeight() {
      if (!element) return;
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        setHeight(
          box === "border"
            ? (entry.borderBoxSize?.[0]?.blockSize ??
                element.getBoundingClientRect().height)
            : entry.contentRect.height,
        );
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        setHeight(undefined);
      };
    },
    [element, box],
  );

  return height;
}

export function useContainerHeight(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(
    function captureContainerHeight() {
      const container = ref.current;
      if (!container) return;

      let lastHeight: number | undefined;
      const observer = new ResizeObserver((entries) => {
        const next = entries[0]?.contentRect.height;
        if (lastHeight === undefined || next !== lastHeight) {
          lastHeight = next;
          setHeight(next);
        }
      });
      observer.observe(container);
      return () => observer.disconnect();
    },
    [ref],
  );

  return height;
}
