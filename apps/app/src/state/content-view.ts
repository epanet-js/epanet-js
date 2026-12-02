import { atom } from "jotai";

export type ModelBuildStart = {
  startedFromId: string | null;
  modelSettings: unknown;
};

export type ContentView = {
  type: "modelBuild";
  step: string | null;
  start?: ModelBuildStart;
  openId?: number;
} | null;

export const contentViewAtom = atom<ContentView>(null);
