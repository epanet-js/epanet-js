import * as DD from "@radix-ui/react-dropdown-menu";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import clsx from "clsx";
import { useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button, DDContent, StyledItem } from "src/components/elements";
import { EditableTextField } from "src/components/form/editable-text-field";
import { CollapsibleSection } from "src/components/form/fields";
import { HeightResizer } from "src/components/resizer";
import {
  CollapsibleListSection,
  ItemInput,
  ListItem,
  NavigableList,
  rowIndent,
} from "src/components/list";
import type {
  ItemAction,
  NavItem,
  NavigableListHandle,
} from "src/components/list";
import { useRunScript } from "src/commands/run-script";
import { useFeatureLock } from "src/components/form/paywall";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import { useTranslate } from "src/hooks/use-translate";
import { useLocale } from "src/hooks/use-locale";
import { exampleSource } from "@epanet-js/scripting-docs";
import { useScriptingDocs } from "src/hooks/use-scripting-docs";
import {
  getScriptAssistant,
  type ScriptAssistantFailure,
  type ScriptSyntaxError,
  type ScriptAssistantScope,
} from "src/lib/script-assistant";
import { usePermissions } from "src/hooks/use-permissions";
import { useUserTracking } from "src/infra/user-tracking";
import { useScriptsTransaction } from "src/hooks/persistence/use-scripts-transaction";
import {
  AddIcon,
  ChevronLeftIcon,
  DeleteIcon,
  DocsIcon,
  MoreActionsIcon,
  PaywallLockIcon,
  PencilIcon,
  PlayIcon,
  RenameIcon,
  SaveIcon,
} from "src/icons";
import { getScripting } from "src/lib/scripting";
import { dialogAtom } from "src/state/dialog";
import { Mode, modeAtom } from "src/state/mode";
import { projectSettingsAtom } from "src/state/project-settings";
import { selectionAtom } from "src/state/selection";
import {
  hasUnsavedChanges,
  isScriptAssistantOpenAtom,
  scriptDraftAtom,
  scriptPanelViewAtom,
  scriptStartingSelectionAtom,
  scriptParameterInputsAtom,
  scriptRunAtom,
  userScriptsAtom,
  type ScriptDraft,
  type ScriptPanelView,
} from "src/state/scripts";
import { CodeEditor } from "./code-editor";
import { exampleNameKey } from "./example-names";
import {
  AssistantComposer,
  AssistantFooter,
  AssistantUpgrade,
  ScriptAssistant,
} from "./script-assistant";
import {
  useScriptGeneration,
  type ScriptGeneration,
} from "./use-script-generation";
import { useGenerationStatus } from "./use-generation-status";
import {
  declaresParameters,
  readParameters,
  useScriptParameters,
} from "./use-script-parameters";
import {
  focusFirstProblem,
  ResetParametersItem,
  ScriptParametersForm,
  ScriptParametersView,
} from "./script-parameters";

const newScriptSource = (
  llmsPath: string,
) => `// Writing this script with AI? Give your assistant this file first:
//   https://app.epanetjs.com${llmsPath}
// It describes the whole scripting API, so the AI can write scripts
// that run here. If your AI can't open links, open it and paste it in.

console.log("Junctions:", network.stats.junctions, "· Pipes:", network.stats.pipes);
`;

export const ScriptsPanel = () => {
  const store = useStore();
  const [draft, setDraft] = useAtom(scriptDraftAtom);
  const [view, setView] = useAtom(scriptPanelViewAtom);
  const setParameterInputs = useSetAtom(scriptParameterInputsAtom);
  const setMode = useSetAtom(modeAtom);
  const [isComposing, setIsComposing] = useState(false);
  const isAssistantOn = getScriptAssistant() !== null;
  const { canUseScriptAssistant } = usePermissions();
  const { llmsPath, features: docsFeatures } = useScriptingDocs();
  const translate = useTranslate();
  const { locale } = useLocale();

  const userTracking = useUserTracking();
  const { generation, failure, generate, stop } = useScriptGeneration();
  const [sourceVersion, setSourceVersion] = useState(0);
  const composerAttemptsRef = useRef(0);
  const [isWrittenByAssistant, setIsWrittenByAssistant] = useState(false);
  const [syntaxError, setSyntaxError] = useState<ScriptSyntaxError | null>(
    null,
  );

  const stopPicking = () =>
    setMode((current) =>
      current.mode === Mode.PICK_ASSET ? { mode: Mode.NONE } : current,
    );

  const captureStartingSelection = () =>
    store.set(scriptStartingSelectionAtom, store.get(selectionAtom));

  const openDraft = (
    next: ScriptDraft,
    nextView: Extract<ScriptPanelView, "editor" | "parameters"> = "editor",
  ) => {
    stop();
    stopPicking();
    setIsComposing(false);
    setIsWrittenByAssistant(false);
    setSyntaxError(null);
    setParameterInputs(null);
    captureStartingSelection();
    setView(nextView);
    setDraft(next);
  };

  const closeDraft = () => {
    stop();
    stopPicking();
    setSyntaxError(null);
    setParameterInputs(null);
    setView("editor");
    setDraft(null);
  };

  const closeEditor = () => {
    const current = store.get(scriptDraftAtom);
    const saved = current?.savedAs;
    if (
      view === "editorFromParameters" &&
      current &&
      saved &&
      declaresParameters(
        readParameters(saved.source, store.get(projectSettingsAtom).units),
      )
    ) {
      stop();
      stopPicking();
      setSyntaxError(null);
      setDraft({ ...current, name: saved.name, source: saved.source });
      setView("parameters");
      return;
    }
    closeDraft();
  };

  const handleWrite = async (prompt: string, scope: ScriptAssistantScope) => {
    composerAttemptsRef.current += 1;
    const generated = await generate({
      prompt,
      source: "",
      scope,
      docsFeatures,
      locale,
    });
    if (!generated) return;
    const { script } = generated;
    setIsComposing(false);
    setIsWrittenByAssistant(true);
    setSyntaxError(generated.syntaxError);
    const blank = newScriptDraft(translate, llmsPath);
    captureStartingSelection();
    setView("editor");
    setDraft({
      ...blank,
      source: script.source,
      name: script.name ?? blank.name,
    });
  };

  const handleUpdate = async (
    prompt: string,
    scope: ScriptAssistantScope,
    source: string,
  ): Promise<boolean> => {
    setSyntaxError(null);
    const generated = await generate({
      prompt,
      source,
      scope,
      docsFeatures,
      locale,
    });
    if (!generated) return false;
    const { script } = generated;
    setDraft((current) => current && { ...current, source: script.source });
    setIsWrittenByAssistant(true);
    setSyntaxError(generated.syntaxError);
    setSourceVersion((version) => version + 1);
    return true;
  };

  if (draft && view === "parameters") {
    return (
      <ScriptParametersView
        draft={draft}
        onBack={closeDraft}
        onEdit={() => setView("editorFromParameters")}
      />
    );
  }
  if (draft) {
    return (
      <ScriptEditor
        draft={draft}
        onChange={(next) => {
          if (next.source !== draft.source) {
            stopPicking();
            setSyntaxError(null);
          }
          setDraft(next);
        }}
        onClose={closeEditor}
        assistant={
          isAssistantOn
            ? {
                generation,
                failure,
                syntaxError,
                sourceVersion,
                isWrittenByAssistant,
                isLocked: !canUseScriptAssistant,
                onGenerate: handleUpdate,
                onStop: stop,
              }
            : null
        }
      />
    );
  }
  if (isComposing) {
    return (
      <ScriptAssistant
        isLocked={!canUseScriptAssistant}
        onBack={() => {
          userTracking.capture({
            name: "script.composerLeft",
            action: "back",
            attemptsCount: composerAttemptsRef.current,
          });
          stop();
          setIsComposing(false);
        }}
        onSend={(prompt, scope) => void handleWrite(prompt, scope)}
        generation={generation}
        failure={failure}
        onStop={stop}
        onWriteMyself={() => {
          userTracking.capture({
            name: "script.composerLeft",
            action: "writeMyself",
            attemptsCount: composerAttemptsRef.current,
          });
          openDraft(newScriptDraft(translate, llmsPath));
        }}
      />
    );
  }
  return (
    <ScriptList
      onOpen={openDraft}
      onCreate={
        isAssistantOn
          ? () => {
              userTracking.capture({ name: "script.composerOpened" });
              composerAttemptsRef.current = 0;
              setIsComposing(true);
            }
          : null
      }
    />
  );
};

const newScriptDraft = (
  translate: ReturnType<typeof useTranslate>,
  llmsPath: string,
): ScriptDraft => ({
  scriptId: null,
  exampleId: null,
  name: translate("scripting.untitled"),
  source: newScriptSource(llmsPath),
  savedAs: null,
});

type Section = "myScripts" | "examples";

type Row = {
  navId: number;
  section: Section;
  name: string;
  draft: ScriptDraft;
  run: {
    name: string;
    source: string;
    paywalled: boolean;
    exampleId: string | null;
  };
  scriptId: string | null;
};

const ScriptList = ({
  onOpen,
  onCreate,
}: {
  onOpen: (
    draft: ScriptDraft,
    view?: Extract<ScriptPanelView, "editor" | "parameters">,
  ) => void;
  onCreate: (() => void) | null;
}) => {
  const { llmsPath, features } = useScriptingDocs();
  const isParametersOn = useFeatureFlag("FLAG_SCRIPT_PARAMETERS");
  const { units } = useAtomValue(projectSettingsAtom);
  const runScript = useRunScript();
  const scripts = useAtomValue(userScriptsAtom);
  const { save: saveScript } = useScriptsTransaction();
  const userTracking = useUserTracking();
  const setDialog = useSetAtom(dialogAtom);
  const translate = useTranslate();
  const { isLocked: isEditLocked, openPaywall: openEditPaywall } =
    useFeatureLock("editScripts");
  const { canRunScripts } = usePermissions();
  const listRef = useRef<NavigableListHandle>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [focusedItem, setFocusedItem] = useState<NavItem<Section> | undefined>(
    undefined,
  );

  const { myRows, exampleRows, newRowNavId, byNavId } = useMemo(() => {
    const myRows: Row[] = scripts.map((script, index) => ({
      navId: index + 1,
      section: "myScripts",
      name: script.name,
      scriptId: script.id,
      run: {
        name: script.name,
        source: script.source,
        paywalled: true,
        exampleId: null,
      },
      draft: {
        scriptId: script.id,
        exampleId: null,
        name: script.name,
        source: script.source,
        savedAs: { name: script.name, source: script.source },
      },
    }));
    const newRowNavId = scripts.length + 1;
    const examples = getScripting()?.exampleScripts ?? [];
    const exampleRows: Row[] = examples
      .filter((example) => !example.paid || canRunScripts)
      .map((example, index) => {
        const name = translate(exampleNameKey(example.id));
        const source = exampleSource(example, features);
        return {
          navId: newRowNavId + index + 1,
          section: "examples",
          name,
          scriptId: null,
          run: {
            name,
            source,
            paywalled: false,
            exampleId: example.id,
          },
          draft: {
            scriptId: null,
            exampleId: example.id,
            name,
            source,
            savedAs: { name, source },
          },
        };
      });
    const byNavId = new Map<number, Row>(
      [...myRows, ...exampleRows].map((row) => [row.navId, row]),
    );
    return { myRows, exampleRows, newRowNavId, byNavId };
  }, [scripts, canRunScripts, translate, features]);

  const navItems = useMemo(
    (): NavItem<Section>[] => [
      ...myRows.map((row) => ({ id: row.navId, section: row.section })),
      { id: newRowNavId, section: "myScripts" },
      ...exampleRows.map((row) => ({ id: row.navId, section: row.section })),
    ],
    [myRows, exampleRows, newRowNavId],
  );

  const openNew = useCallback(() => {
    if (isEditLocked) return openEditPaywall();
    if (onCreate) return onCreate();
    onOpen(newScriptDraft(translate, llmsPath));
  }, [isEditLocked, openEditPaywall, onCreate, onOpen, translate, llmsPath]);

  const openRow = useCallback(
    (row: Row) =>
      onOpen(
        row.draft,
        isParametersOn &&
          declaresParameters(readParameters(row.run.source, units))
          ? "parameters"
          : "editor",
      ),
    [onOpen, isParametersOn, units],
  );

  const runRow = (row: Row) => {
    if (isParametersOn) {
      const reading = readParameters(row.run.source, units);
      if (declaresParameters(reading)) return onOpen(row.draft, "parameters");
      if (reading.status === "invalid") return onOpen(row.draft, "editor");
    }
    runScript(
      {
        ...row.run,
        draft: row.draft,
        writtenByAssistant: false,
        parameterValues: {},
      },
      "list",
    );
  };

  const handleActivateItem = useCallback(
    (item: NavItem<Section>) => {
      if (item.id === newRowNavId) return openNew();
      const row = item.id != null ? byNavId.get(item.id) : undefined;
      if (row) openRow(row);
    },
    [byNavId, newRowNavId, openRow, openNew],
  );

  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setFocusedItem(undefined);
  };

  const handleAction = (action: string, item: { id: number }) => {
    const row = byNavId.get(item.id);
    if (!row) return;
    if (action === "edit") return onOpen(row.draft);
    if (isEditLocked) return openEditPaywall();
    if (action === "rename" && row.scriptId) {
      setRenamingId(row.scriptId);
      return;
    }
    if (action === "delete" && row.scriptId) {
      setFocusedItem(undefined);
      setDialog({
        type: "deleteScriptConfirmation",
        scriptId: row.scriptId,
        scriptName: row.name,
      });
    }
  };

  const editAction: ItemAction = {
    action: "edit",
    label: translate("scripting.edit"),
    icon: <PencilIcon size="sm" />,
  };

  const itemActions: ItemAction[] = [
    editAction,
    {
      action: "rename",
      label: translate("rename"),
      icon: <RenameIcon size="sm" />,
    },
    {
      action: "delete",
      label: translate("delete"),
      icon: <DeleteIcon size="sm" />,
      variant: "destructive",
    },
  ];

  const stopRenaming = () => {
    setRenamingId(null);
    requestAnimationFrame(() => listRef.current?.focus());
  };

  const handleRename = (row: Row, name: string): boolean => {
    const trimmedName = name.trim();
    if (!trimmedName) return true;
    saveScript({
      id: row.scriptId,
      name: trimmedName,
      source: row.run.source,
    });
    userTracking.capture({
      name: "script.saved",
      scriptName: trimmedName,
      kind: "update",
      source: "list",
      scriptsCount: scripts.length,
    });
    stopRenaming();
    return false;
  };

  const renderRow = (row: Row) =>
    row.scriptId !== null && row.scriptId === renamingId ? (
      <ItemInput
        key={row.navId}
        label={translate("scripting.scriptName")}
        value={row.name}
        onCommit={(name) => handleRename(row, name)}
        onCancel={stopRenaming}
      />
    ) : (
      <ListItem
        key={row.navId}
        item={{ id: row.navId, label: row.name }}
        isSelected={false}
        isFocused={focusedItem?.id === row.navId}
        onSelect={() => openRow(row)}
        secondaryAction={{
          label: translate("scripting.runScript", row.name),
          icon: <PlayIcon size="md" />,
          onClick: () => runRow(row),
        }}
        showFullLabelOnHover
        actions={row.scriptId ? itemActions : [editAction]}
        actionsLabel={translate("scripting.moreActionsFor", row.name)}
        onAction={handleAction}
      />
    );

  return (
    <div className="flex flex-col h-full" onBlur={handleBlur}>
      <NavigableList
        ref={listRef}
        isNavBlocked={renamingId !== null}
        navItems={navItems}
        focusedItem={focusedItem}
        onSelectItem={setFocusedItem}
        onActivateItem={handleActivateItem}
      >
        <div className="px-1 pb-2 text-size-base">
          {translate("scripting.description")}
        </div>
        <CollapsibleListSection
          sectionType="myScripts"
          title={translate("scripting.myScripts")}
          count={myRows.length}
          isFocused={
            focusedItem?.section === "myScripts" && focusedItem.id == null
          }
          action={{
            icon: <AddIcon />,
            label: translate("scripting.newScript"),
          }}
          onAction={openNew}
        >
          {myRows.map(renderRow)}
          <li
            data-item-id={newRowNavId}
            style={{ paddingLeft: rowIndent() }}
            className={clsx(
              "flex items-center text-sm h-8 min-w-0 rounded-base",
              focusedItem?.id === newRowNavId
                ? "bg-base-hover"
                : "hover:bg-base-hover",
            )}
          >
            <Button
              variant="quiet/list"
              size="sm"
              onClick={openNew}
              aria-label={
                isEditLocked
                  ? `${translate("paywall.tooltip")}: ${translate("scripting.createScript")}`
                  : undefined
              }
              className="flex-1 min-w-0 self-stretch justify-start hover:bg-transparent dark:hover:bg-transparent"
            >
              <span className="flex items-center gap-1 min-w-0 text-subtle">
                {isEditLocked ? <PaywallLockIcon size="sm" /> : <AddIcon />}
                <span className="truncate">
                  {translate("scripting.createScript")}
                </span>
              </span>
            </Button>
          </li>
        </CollapsibleListSection>
        <CollapsibleListSection
          sectionType="examples"
          title={translate("scripting.examples")}
          count={exampleRows.length}
          isFocused={
            focusedItem?.section === "examples" && focusedItem.id == null
          }
        >
          {exampleRows.map(renderRow)}
        </CollapsibleListSection>
      </NavigableList>
    </div>
  );
};

type EditorAssistant = {
  generation: ScriptGeneration | null;
  failure: ScriptAssistantFailure | null;
  syntaxError: ScriptSyntaxError | null;
  sourceVersion: number;
  isWrittenByAssistant: boolean;
  isLocked: boolean;
  onGenerate: (
    prompt: string,
    scope: ScriptAssistantScope,
    source: string,
  ) => Promise<boolean>;
  onStop: () => void;
};

const ScriptEditor = ({
  draft,
  onChange,
  onClose,
  assistant,
}: {
  draft: ScriptDraft;
  onChange: (draft: ScriptDraft) => void;
  onClose: () => void;
  assistant: EditorAssistant | null;
}) => {
  const runScript = useRunScript();
  const isRunning = useIsRunning();
  const scriptingDocs = useScriptingDocs();
  const scripts = useAtomValue(userScriptsAtom);
  const { save: saveScript } = useScriptsTransaction();
  const userTracking = useUserTracking();
  const setDialog = useSetAtom(dialogAtom);
  const translate = useTranslate();
  const { isLocked: isEditLocked, openPaywall: openEditPaywall } =
    useFeatureLock("editScripts");
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const isGenerating = assistant?.generation != null;
  const generationStatus = useGenerationStatus(assistant?.generation ?? null);
  const isParametersOn = useFeatureFlag("FLAG_SCRIPT_PARAMETERS");
  const parameters = useScriptParameters(draft.source, isParametersOn);
  const parametersRef = useRef(parameters);
  parametersRef.current = parameters;
  const hasParameters =
    parameters.reading.status === "invalid" || parameters.fields.length > 0;
  const [isParametersOpen, setIsParametersOpen] = useState(true);
  const parametersSectionRef = useRef<HTMLElement>(null);
  const [wasAssistantOpen, rememberAssistantOpen] = useAtom(
    isScriptAssistantOpenAtom,
  );
  const [isAssistantOpen, setIsAssistantOpen] = useState(() =>
    hasParameters
      ? false
      : isNewDraft(draft)
        ? (assistant?.isWrittenByAssistant ?? false)
        : wasAssistantOpen,
  );
  const toggleAssistant = (open: boolean) => {
    setIsAssistantOpen(open);
    rememberAssistantOpen(open);
  };
  const [composerHeight, setComposerHeight] = useState<number | null>(null);
  const codeAreaRef = useRef<HTMLDivElement>(null);
  const composerBoxRef = useRef<HTMLDivElement>(null);
  const [composerText, setComposerText] = useState("");
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const nameOf = useCallback(
    (current: ScriptDraft) =>
      current.name.trim() || translate("scripting.untitled"),
    [translate],
  );

  const handleRun = useCallback(
    (trigger: "editor" | "shortcut") => {
      if (parametersRef.current.isDeclarationInvalid) return;
      if (parametersRef.current.hasProblems) {
        flushSync(() => setIsParametersOpen(true));
        focusFirstProblem(parametersSectionRef.current);
        return;
      }
      runScript(
        {
          name: nameOf(draftRef.current),
          source: draftRef.current.source,
          paywalled: !isExample(draftRef.current),
          exampleId: draftRef.current.exampleId,
          draft: draftRef.current,
          writtenByAssistant: assistant?.isWrittenByAssistant ?? false,
          parameterValues: parametersRef.current.values,
        },
        trigger,
      );
    },
    [runScript, nameOf, assistant?.isWrittenByAssistant],
  );

  const handleSave = useCallback((): boolean => {
    if (isEditLocked) {
      openEditPaywall();
      return false;
    }
    const current = draftRef.current;
    const saved = saveScript({
      id: current.scriptId,
      name: isUnrenamedExample(current)
        ? translate("scripting.copyName", nameOf(current))
        : nameOf(current),
      source: current.source,
    });
    if (!saved) return false;
    onChange({
      scriptId: saved.id,
      exampleId: null,
      name: saved.name,
      source: saved.source,
      savedAs: { name: saved.name, source: saved.source },
    });
    const kind =
      current.scriptId !== null
        ? "update"
        : current.exampleId !== null
          ? "exampleCopy"
          : "new";
    userTracking.capture({
      name: "script.saved",
      scriptName: saved.name,
      kind,
      source: "editor",
      scriptsCount: kind === "update" ? scripts.length : scripts.length + 1,
    });
    setConfirmingDiscard(false);
    return true;
  }, [
    isEditLocked,
    openEditPaywall,
    saveScript,
    onChange,
    nameOf,
    translate,
    userTracking,
    scripts.length,
  ]);

  const handleBack = () => {
    if (hasUnsavedChanges(draft)) {
      setConfirmingDiscard(true);
      return;
    }
    onClose();
  };

  const isExampleCopy = isExample(draft);
  const isNewScript = isNewDraft(draft);

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="flex items-center gap-1 px-2 py-2 border-b">
        <Button
          variant="quiet"
          className="h-8 w-8 justify-center"
          aria-label={translate("back")}
          onClick={handleBack}
          disabled={confirmingDiscard}
        >
          <ChevronLeftIcon />
        </Button>
        {isEditLocked ? (
          <button
            type="button"
            title={draft.name}
            onClick={openEditPaywall}
            className="min-w-0 -ml-1 truncate px-1 text-sm font-semibold text-left"
          >
            {draft.name}
          </button>
        ) : (
          <EditableTextField
            label={translate("scripting.scriptName")}
            value={draft.name}
            title={draft.name}
            onChangeValue={(name) => {
              onChange({ ...draftRef.current, name });
              setIsRenaming(false);
              return false;
            }}
            onDirty={() => setIsRenaming(true)}
            onReset={() => setIsRenaming(false)}
            autoFocus={isNewScript && !assistant?.isWrittenByAssistant}
            className="min-w-0 -ml-1"
            styleOptions={{
              padding: "sm",
              ghostBorder: true,
              fontWeight: "semibold",
              textSize: "sm",
              width: "content",
            }}
          />
        )}
        <div className="flex shrink-0 ml-auto">
          <Button
            variant="quiet"
            aria-label={translate("scripting.apiReference")}
            title={translate("scripting.apiReference")}
            className="h-8"
            onClick={() => {
              userTracking.capture({
                name: "scriptingApi.visited",
                source: "editor",
              });
              window.open(
                scriptingDocs.apiPath,
                "_blank",
                "noopener,noreferrer",
              );
            }}
          >
            <DocsIcon />
          </Button>
          <Button
            variant="quiet"
            aria-label={translate("save")}
            title={translate("save")}
            className="h-8"
            onClick={handleSave}
            disabled={
              !isEditLocked &&
              !isRenaming &&
              !hasUnsavedChanges(draft) &&
              draft.scriptId !== null
            }
          >
            <SaveIcon />
          </Button>
          {!assistant && (
            <Button
              variant="quiet"
              aria-label={translate("scripting.run")}
              title={translate("scripting.run")}
              className="h-8"
              onClick={() => handleRun("editor")}
              disabled={isRunning || parameters.isDeclarationInvalid}
            >
              <PlayIcon />
            </Button>
          )}
          {(draft.scriptId !== null || parameters.fields.length > 0) && (
            <DD.Root modal={false}>
              <DD.Trigger asChild>
                <Button
                  variant="quiet"
                  aria-label={translate("moreActions")}
                  className="h-8"
                >
                  <MoreActionsIcon />
                </Button>
              </DD.Trigger>
              <DD.Portal>
                <DDContent align="end" side="bottom" className="z-50">
                  {parameters.fields.length > 0 && (
                    <ResetParametersItem parameters={parameters} />
                  )}
                  {draft.scriptId !== null && (
                    <StyledItem
                      variant="destructive"
                      onSelect={() => {
                        if (isEditLocked) return openEditPaywall();
                        if (draft.scriptId === null) return;
                        setDialog({
                          type: "deleteScriptConfirmation",
                          scriptId: draft.scriptId,
                          scriptName: draft.name,
                        });
                      }}
                    >
                      <DeleteIcon size="sm" />
                      {translate("delete")}
                    </StyledItem>
                  )}
                </DDContent>
              </DD.Portal>
            </DD.Root>
          )}
        </div>
      </div>
      {confirmingDiscard && (
        <div className="flex flex-col gap-2 px-3 py-2 border-b text-size-small">
          <span>{translate("scripting.unsavedChanges")}</span>
          <div className="flex items-center justify-end gap-2">
            <Button size="xs" variant="danger" onClick={onClose}>
              {translate("dialog.discardChanges")}
            </Button>
            <Button
              size="xs"
              onClick={() => {
                if (handleSave()) onClose();
              }}
            >
              {translate("dialog.saveChanges")}
            </Button>
          </div>
        </div>
      )}
      {isExampleCopy && (
        <div className="px-3 py-1.5 border-b text-size-small text-subtle">
          {translate("scripting.exampleCopyHint")}
        </div>
      )}
      <div ref={codeAreaRef} className="flex-auto min-h-0">
        <CodeEditor
          key={assistant?.sourceVersion ?? 0}
          initialSource={draft.source}
          locked={isEditLocked || isGenerating}
          docsFeatures={scriptingDocs.features}
          autoFocus={!isNewScript}
          onChange={(source) => onChange({ ...draftRef.current, source })}
          onRun={() => {
            if (!isGenerating) handleRun("shortcut");
          }}
          onSave={handleSave}
          onLockedEdit={isGenerating ? () => {} : openEditPaywall}
        />
      </div>
      {assistant && (
        <section className="relative px-3 py-1 border-t bg-panel">
          {isAssistantOpen && !assistant.isLocked && (
            <HeightResizer
              getBounds={() => {
                const height = composerBoxRef.current?.offsetHeight ?? 0;
                const codeHeight = codeAreaRef.current?.offsetHeight ?? 0;
                return {
                  height,
                  min: MIN_COMPOSER_HEIGHT,
                  max: height + codeHeight - MIN_CODE_HEIGHT,
                };
              }}
              onResize={setComposerHeight}
            />
          )}
          <CollapsibleSection
            title={
              assistant.isLocked ? (
                <>
                  <span className="sr-only">{`${translate("paywall.tooltip")}: `}</span>
                  {translate("scripting.assistant.title")}
                </>
              ) : (
                translate("scripting.assistant.title")
              )
            }
            trailing={
              assistant.isLocked ? (
                <PaywallLockIcon size="sm" className="text-subtle" />
              ) : null
            }
            open={isAssistantOpen}
            onOpenChange={toggleAssistant}
            autoIndent={false}
          >
            <div className="pb-2">
              {assistant.isLocked ? (
                <AssistantUpgrade source="editor" />
              ) : (
                <AssistantComposer
                  label={translate("scripting.assistant.describeChange")}
                  placeholder={translate(
                    "scripting.assistant.describeChangePlaceholder",
                  )}
                  submitLabel={translate("scripting.assistant.update")}
                  submitVariant="default"
                  rows={2}
                  value={composerText}
                  onChange={setComposerText}
                  onSend={(prompt, scope) => {
                    if (isEditLocked) return openEditPaywall();
                    void assistant
                      .onGenerate(prompt, scope, draftRef.current.source)
                      .then((applied) => {
                        if (applied) setComposerText("");
                      });
                  }}
                  busy={
                    assistant.generation && generationStatus !== null
                      ? {
                          prompt: assistant.generation.prompt,
                          status: generationStatus,
                        }
                      : null
                  }
                  onStop={assistant.onStop}
                  failure={assistant.failure}
                  syntaxError={assistant.syntaxError}
                  height={composerHeight}
                  boxRef={composerBoxRef}
                />
              )}
            </div>
          </CollapsibleSection>
        </section>
      )}
      {hasParameters && (
        <section
          ref={parametersSectionRef}
          aria-label="Parameters"
          className="px-3 py-1 border-t bg-panel"
        >
          <CollapsibleSection
            title="Parameters"
            open={isParametersOpen}
            onOpenChange={setIsParametersOpen}
            autoIndent={false}
          >
            <div className="pb-2 max-h-64 overflow-y-auto">
              <ScriptParametersForm parameters={parameters} />
            </div>
          </CollapsibleSection>
        </section>
      )}
      {assistant && (
        <AssistantFooter
          onRun={() => handleRun("editor")}
          isRunDisabled={
            isRunning || isGenerating || parameters.isDeclarationInvalid
          }
        />
      )}
    </div>
  );
};

const MIN_COMPOSER_HEIGHT = 58;
const MIN_CODE_HEIGHT = 120;

const isNewDraft = (draft: ScriptDraft) =>
  draft.scriptId === null && draft.savedAs === null;

const isExample = (draft: ScriptDraft) =>
  draft.scriptId === null && draft.savedAs !== null;

const isUnrenamedExample = (draft: ScriptDraft) =>
  draft.scriptId === null &&
  draft.savedAs !== null &&
  draft.name === draft.savedAs.name;

const useIsRunning = () => useAtomValue(scriptRunAtom)?.status === "running";
