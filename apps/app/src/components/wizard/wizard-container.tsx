import React, { type ComponentProps } from "react";
import { BaseDialog, useDialogState } from "src/components/dialog";

interface WizardContainerProps {
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: ComponentProps<typeof BaseDialog>["size"];
  height?: ComponentProps<typeof BaseDialog>["height"];
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
}

export const WizardContainer: React.FC<WizardContainerProps> = ({
  children,
  footer,
  size = "lg",
  height = "xl",
  onDragOver,
  onDrop,
}) => {
  const { closeDialog } = useDialogState();

  return (
    <BaseDialog
      size={size}
      height={height}
      isOpen={true}
      onClose={closeDialog}
      preventClose={true}
      footer={footer}
    >
      <div
        onDragOver={onDragOver}
        onDrop={onDrop}
        className="flex flex-col h-full"
      >
        {children}
      </div>
    </BaseDialog>
  );
};
