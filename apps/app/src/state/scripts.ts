import { atom } from "jotai";
import type {
  ScriptConsoleLevel,
  ScriptParameterValue,
  ScriptRunOutcome,
  ScriptTargetType,
} from "src/lib/scripting";
import { USelection, type Sel } from "src/selection";

export type ScriptConsoleLine =
  | { type: "text"; level: ScriptConsoleLevel; text: string }
  | { type: "table"; columns: string[]; rows: string[][] };

export type ScriptRunState = {
  name: string;
  draft: ScriptDraft;
  status: "running" | "finished";
  lines: ScriptConsoleLine[];
  progress: number | null;
  progressMessage: string | null;
  outcome: ScriptRunOutcome | null;
  startedAt: number;
  finishedAt: number | null;
  cancel: () => void;
};

export const scriptRunAtom = atom<ScriptRunState | null>(null);

export type UserScript = {
  id: string;
  name: string;
  source: string;
  apiVersion: number;
  updatedAt: number;
};

export const userScriptsAtom = atom<UserScript[]>([]);

export type ScriptDraft = {
  scriptId: string | null;
  exampleId: string | null;
  name: string;
  source: string;
  savedAs: { name: string; source: string } | null;
};

export const scriptDraftAtom = atom<ScriptDraft | null>(null);

export type ScriptPanelView = "editor" | "parameters" | "editorFromParameters";

export const scriptPanelViewAtom = atom<ScriptPanelView>("editor");

export const isScriptAssistantOpenAtom = atom(true);

export type ScriptParameterInputs = {
  declaration: string;
  inputs: Record<string, ScriptParameterValue>;
};

export const scriptStartingSelectionAtom = atom<Sel>(USelection.none());

export const scriptParameterInputsAtom = atom<ScriptParameterInputs | null>(
  null,
);

export const withParameterInput = (
  current: ScriptParameterInputs | null,
  declaration: string,
  key: string,
  value: ScriptParameterValue,
): ScriptParameterInputs => ({
  declaration,
  inputs: {
    ...(current?.declaration === declaration ? current.inputs : {}),
    [key]: value,
  },
});

export type ScriptAssetPick = {
  declaration: string;
  key: string;
  types: ScriptTargetType[];
};

export const scriptAssetPickAtom = atom<ScriptAssetPick | null>(null);

export const isSameScript = (a: ScriptDraft, b: ScriptDraft): boolean =>
  a.scriptId === b.scriptId && a.exampleId === b.exampleId;

export const hasUnsavedChanges = (draft: ScriptDraft): boolean =>
  draft.savedAs === null ||
  draft.name !== draft.savedAs.name ||
  draft.source !== draft.savedAs.source;
