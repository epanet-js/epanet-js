import { useCallback } from "react";
import { notify } from "src/components/notifications";
import { useTranslate } from "src/hooks/use-translate";
import { WarningIcon } from "src/icons";

export const useNotifyResultsLost = () => {
  const translate = useTranslate();
  return useCallback(() => {
    notify({
      variant: "warning",
      Icon: WarningIcon,
      title: translate("simulationResultsLost"),
      description: translate("simulationResultsLostExplain"),
      id: "simulation-results-lost",
      size: "md",
    });
  }, [translate]);
};
