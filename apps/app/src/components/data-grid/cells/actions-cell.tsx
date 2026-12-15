import clsx from "clsx";
import * as DD from "@radix-ui/react-dropdown-menu";
import { Tooltip } from "@epanet-js/ui-kit";
import { Button, DDContent } from "src/components/elements";
import { MoreActionsIcon } from "src/icons";
import { addToErrorLog } from "src/infra/error-tracking";
import { RowAction } from "../types";

type ActionsCellProps = {
  rowIndex: number;
  actions: RowAction[];
  disabled?: boolean;
  tabbable?: boolean;
};

export function ActionsCell({
  rowIndex,
  actions,
  disabled = false,
  tabbable = false,
}: ActionsCellProps) {
  if (actions.every((action) => action.showAsButton)) {
    return (
      <>
        {actions.map((action, index) => (
          <Tooltip key={index} content={action.label} side="top" zIndex={50}>
            <Button
              variant="quiet"
              size="sm"
              className="w-8 h-full max-h-8 shrink-0 justify-center"
              aria-label={action.label}
              tabIndex={tabbable ? 0 : -1}
              disabled={disabled || (action.disabled?.(rowIndex) ?? false)}
              onClick={() => action.onSelect(rowIndex)}
            >
              {action.icon}
            </Button>
          </Tooltip>
        ))}
      </>
    );
  }
  return (
    <DD.Root
      onOpenChange={(open) =>
        addToErrorLog({
          category: "data-grid",
          level: "info",
          message: `row actions menu ${open ? "opened" : "closed"}`,
          data: { rowIndex },
        })
      }
    >
      <DD.Trigger asChild>
        <Button
          variant="quiet"
          size="sm"
          className="w-full h-full justify-center"
          aria-label="Actions"
          tabIndex={tabbable ? 0 : -1}
          disabled={disabled}
        >
          <MoreActionsIcon size="md" />
        </Button>
      </DD.Trigger>
      <DD.Portal>
        <DDContent
          align="end"
          className="z-50 min-w-40"
          onClick={(e) => e.stopPropagation()}
        >
          {actions.map((action, index) => {
            const isDisabled = action.disabled?.(rowIndex) ?? false;
            const isDestructive = action.variant === "destructive";
            return (
              <DD.Item
                key={index}
                className={clsx(
                  "rounded-micro flex items-center w-full h-8 px-3 text-size-base gap-x-2 outline-hidden",
                  isDisabled
                    ? "text-disabled cursor-not-allowed"
                    : isDestructive
                      ? "cursor-pointer text-error hover:bg-error-subtle"
                      : "cursor-pointer hover:bg-base-hover text-default",
                )}
                onSelect={() => !isDisabled && action.onSelect(rowIndex)}
                disabled={isDisabled}
              >
                {action.icon}
                {action.label}
              </DD.Item>
            );
          })}
        </DDContent>
      </DD.Portal>
    </DD.Root>
  );
}
