/** @vitest-environment jsdom */
import { createStore } from "jotai";
import {
  ACTIVITY_BAR_WIDTH,
  MIN_MAP_WIDTH,
  MIN_SPLITS,
  SIDE_PANELS_MIN_WINDOW_WIDTH,
  defaultSplits,
  fitSidePanels,
  splitsAtom,
  type Splits,
} from "./layout";

const bothOpen = (left: number, right: number): Splits => ({
  ...defaultSplits,
  leftOpen: true,
  rightOpen: true,
  left,
  right,
});

const windowFor = (panelSpace: number) =>
  panelSpace + MIN_MAP_WIDTH + ACTIVITY_BAR_WIDTH;

describe("fitSidePanels", () => {
  it("leaves panels alone when they fit", () => {
    const splits = bothOpen(300, 320);

    expect(fitSidePanels(splits, windowFor(620))).toBe(splits);
  });

  it("shrinks the panel furthest above its default first", () => {
    const fitted = fitSidePanels(bothOpen(500, 320), windowFor(800));

    expect(fitted.left).toEqual(480);
    expect(fitted.right).toEqual(320);
  });

  it("evens out the distance above default before shrinking both", () => {
    const fitted = fitSidePanels(bothOpen(500, 420), windowFor(820));

    expect(fitted.left).toEqual(400);
    expect(fitted.right).toEqual(420);
  });

  it("shrinks both equally below their defaults", () => {
    const fitted = fitSidePanels(bothOpen(300, 320), windowFor(600));

    expect(fitted.left).toEqual(290);
    expect(fitted.right).toEqual(310);
  });

  it("keeps shrinking one panel once the other is at its minimum", () => {
    const fitted = fitSidePanels(bothOpen(300, 320), windowFor(450));

    expect(fitted.right).toEqual(MIN_SPLITS.right);
    expect(fitted.left).toEqual(190);
  });

  it("never closes a panel", () => {
    const fitted = fitSidePanels(bothOpen(640, 640), windowFor(100));

    expect(fitted.leftOpen).toBe(true);
    expect(fitted.rightOpen).toBe(true);
    expect(fitted.left).toEqual(MIN_SPLITS.left);
    expect(fitted.right).toEqual(MIN_SPLITS.right);
  });

  it("gives a lone open panel all the space", () => {
    const rightOnly = { ...bothOpen(640, 600), leftOpen: false };

    const fitted = fitSidePanels(rightOnly, windowFor(500));

    expect(fitted.right).toEqual(500);
    expect(fitted.left).toEqual(640);
  });
});

describe("splitsAtom", () => {
  it("fits both panels when one is opened", () => {
    window.innerWidth = windowFor(560);
    const store = createStore();
    store.set(splitsAtom, { ...bothOpen(300, 320), leftOpen: false });

    store.set(splitsAtom, (splits) => ({ ...splits, leftOpen: true }));

    const splits = store.get(splitsAtom);
    expect(splits.left).toEqual(270);
    expect(splits.right).toEqual(290);
  });

  it("fits an open panel whose width is reset", () => {
    window.innerWidth = windowFor(560);
    const store = createStore();
    store.set(splitsAtom, bothOpen(300, 320));

    store.set(splitsAtom, (splits) => ({ ...splits, left: 400 }));

    const splits = store.get(splitsAtom);
    expect(splits.left + splits.right).toEqual(560);
  });

  it("keeps sizes in the vertical layout", () => {
    window.innerWidth = SIDE_PANELS_MIN_WINDOW_WIDTH - 1;
    const store = createStore();
    store.set(splitsAtom, { ...bothOpen(300, 320), leftOpen: false });

    store.set(splitsAtom, (splits) => ({ ...splits, leftOpen: true }));

    expect(store.get(splitsAtom).left).toEqual(300);
    expect(store.get(splitsAtom).right).toEqual(320);
  });
});
