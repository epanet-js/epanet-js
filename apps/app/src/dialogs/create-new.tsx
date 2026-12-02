import { useRef, useState } from "react";
import {
  useDialogState,
  BaseDialog,
  SimpleDialogActions,
} from "../components/dialog";
import { useTranslate } from "src/hooks/use-translate";
import type { NewModelSource } from "src/infra/user-tracking";
import { NewProjectForm } from "./new-project-form";

export const CreateNew = ({ source }: { source: NewModelSource }) => {
  const translate = useTranslate();
  const { closeDialog } = useDialogState();
  const formRef = useRef<HTMLFormElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  return (
    <BaseDialog
      title={translate("newProject")}
      size="sm"
      isOpen={true}
      onClose={closeDialog}
      footer={
        <SimpleDialogActions
          action={translate("create")}
          onAction={() => formRef.current?.requestSubmit()}
          onClose={closeDialog}
          isSubmitting={isSubmitting}
        />
      }
    >
      <div className="p-4">
        <NewProjectForm
          source={source}
          formRef={formRef}
          onSubmittingChange={setIsSubmitting}
        />
      </div>
    </BaseDialog>
  );
};
