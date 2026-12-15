import { useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  SelectorList,
  type SelectorListOption,
  useSelectorPortalContainer,
} from "@epanet-js/ui-kit";
import type { DemandPatternKey } from "@epanet-js/hydraulic-model";
import { Button } from "src/components/elements";
import { AddIcon } from "src/icons";

type AddPatternRuleButtonProps = {
  label: string;
  addAllLabel: string;
  searchPlaceholder: string;
  options: SelectorListOption<DemandPatternKey>[];
  onSelect: (key: DemandPatternKey) => void;
  onSelectAll: () => void;
  onLockedClick?: () => void;
};

export const AddPatternRuleButton = ({
  label,
  addAllLabel,
  searchPlaceholder,
  options,
  onSelect,
  onSelectAll,
  onLockedClick,
}: AddPatternRuleButtonProps) => {
  const [isOpen, setOpen] = useState(false);
  const pickedRef = useRef(false);
  const portalContainer = useSelectorPortalContainer();

  if (onLockedClick)
    return (
      <Button
        variant="ultra-quiet"
        size="sm"
        disabled={options.length === 0}
        className="m-1"
        onClick={onLockedClick}
      >
        <AddIcon size="sm" />
        {label}
      </Button>
    );

  return (
    <Popover.Root open={isOpen} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ultra-quiet"
          size="sm"
          disabled={options.length === 0}
          className="m-1"
        >
          <AddIcon size="sm" />
          {label}
        </Button>
      </Popover.Trigger>
      <Popover.Portal container={portalContainer ?? undefined}>
        <Popover.Content
          side="bottom"
          align="start"
          collisionPadding={8}
          className="bg-popover min-w-72 max-w-(--radix-popover-content-available-width) max-h-(--radix-popover-content-available-height) border border-strong text-size-base rounded-base shadow-md z-50 mt-1 overflow-hidden flex flex-col"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => {
            if (pickedRef.current) e.preventDefault();
            pickedRef.current = false;
          }}
        >
          {isOpen && (
            <SelectorList<DemandPatternKey>
              options={options}
              selected={null}
              onCommit={(key) => {
                pickedRef.current = key !== null;
                setOpen(false);
                if (key !== null) onSelect(key);
              }}
              onClose={() => setOpen(false)}
              actions={
                options.length > 1
                  ? [
                      {
                        label: addAllLabel,
                        icon: <AddIcon size="sm" />,
                        onSelect: () => {
                          pickedRef.current = true;
                          onSelectAll();
                        },
                      },
                    ]
                  : undefined
              }
              minOptionsForSearch={0}
              descriptionPlacement="end"
              searchPlaceholder={searchPlaceholder}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
