import { throwIfAborted } from "./abort";

export const yieldToMain = (): Promise<void> => {
  const scheduler = (globalThis as Record<string, unknown>)["scheduler"] as
    | {
        postTask?: (
          cb: () => void,
          opts: { priority: string },
        ) => Promise<void>;
      }
    | undefined;
  if (scheduler?.postTask) {
    return scheduler.postTask(() => {}, { priority: "user-visible" });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
};

export const waitForPaint = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") {
      setTimeout(resolve, 0);
      return;
    }
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });

const MAIN_THREAD_SLICE_MS = 16;

export const createTimeSlicer = (
  sliceMs: number = MAIN_THREAD_SLICE_MS,
): (() => Promise<void>) => {
  let sliceStart = performance.now();
  return async () => {
    if (performance.now() - sliceStart > sliceMs) {
      await yieldToMain();
      sliceStart = performance.now();
    }
  };
};

export const runSteps = async <T>(
  steps: Generator<void, T>,
  signal?: AbortSignal,
): Promise<T> => {
  throwIfAborted(signal);
  const yieldIfSliceElapsed = createTimeSlicer();
  let step = steps.next();
  while (!step.done) {
    await yieldIfSliceElapsed();
    throwIfAborted(signal);
    step = steps.next();
  }
  return step.value;
};
