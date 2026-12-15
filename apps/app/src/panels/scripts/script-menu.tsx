import * as DD from "@radix-ui/react-dropdown-menu";
import { useSetAtom } from "jotai";
import { Button, DDContent, StyledItem } from "src/components/elements";
import { useFeatureLock } from "src/components/form/paywall";
import { useTranslate } from "src/hooks/use-translate";
import { DeleteIcon, MoreActionsIcon, ResetIcon } from "src/icons";
import { dialogAtom } from "src/state/dialog";
import type { ScriptDraft } from "src/state/scripts";
import type { ScriptParameters } from "./use-script-parameters";

export const ScriptMenu = ({
  draft: { scriptId, name },
  parameters: { fields, canReset, reset, stopPicking },
}: {
  draft: ScriptDraft;
  parameters: ScriptParameters;
}) => {
  const translate = useTranslate();
  const setDialog = useSetAtom(dialogAtom);
  const { isLocked, openPaywall } = useFeatureLock("editScripts");
  const hasFields = fields.length > 0;

  if (scriptId === null && !hasFields) return null;

  return (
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
          {hasFields && (
            <StyledItem
              className="data-[disabled]:opacity-40 data-[disabled]:cursor-not-allowed"
              disabled={!canReset}
              onSelect={reset}
            >
              <ResetIcon size="sm" />
              Reset to defaults
            </StyledItem>
          )}
          {scriptId !== null && (
            <StyledItem
              variant="destructive"
              onSelect={() => {
                if (isLocked) return openPaywall();
                stopPicking();
                setDialog({
                  type: "deleteScriptConfirmation",
                  scriptId,
                  scriptName: name,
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
  );
};
