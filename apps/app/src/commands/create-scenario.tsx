import { useCallback } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { useScenarioOperations } from "src/hooks/use-scenario-operations";
import { scenariosListAtom } from "src/state/scenarios";
import { dialogAtom } from "src/state/dialog";
import {
  stagingModelDerivedAtom,
  simulationDerivedAtom,
} from "src/state/derived-branch-state";
import { isDemoNetworkAtom } from "src/state/file-system";
import { usePermissions } from "src/hooks/use-permissions";
import { useUserTracking } from "src/infra/user-tracking";
import { useTranslate } from "src/hooks/use-translate";
import { notify } from "src/components/notifications";
import { SuccessIcon } from "src/icons";
import { useRunSimulation } from "./run-simulation";
import { useIsSimulationOutdated } from "src/hooks/use-is-simulation-outdated";
import { userSettingsAtom } from "src/state/user-settings";
export const createScenarioShortcut = "alt+y";

export const useCreateScenario = () => {
  const { createNewScenario, scenariosAvailable } = useScenarioOperations();
  const scenariosList = useAtomValue(scenariosListAtom);
  const setDialog = useSetAtom(dialogAtom);
  const { canUseScenarios } = usePermissions();
  const userTracking = useUserTracking();
  const translate = useTranslate();
  const simulation = useAtomValue(simulationDerivedAtom);
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const isSimulationOutdated = useIsSimulationOutdated();
  const runSimulation = useRunSimulation();
  const userSettings = useAtomValue(userSettingsAtom);
  const isDemoNetwork = useAtomValue(isDemoNetworkAtom);

  return useCallback(
    ({ source: _source }: { source: string }) => {
      if (!scenariosAvailable) return null;

      const isFirstTimeEnabling = scenariosList.length === 0;

      if (!canUseScenarios) {
        setDialog({ type: "featurePaywall", feature: "scenarios" });
        return null;
      }

      const hasAssets = hydraulicModel.assets.size > 0;
      if (isFirstTimeEnabling && !hasAssets) {
        setDialog({ type: "alertNetworkRequired" });
        return null;
      }

      const proceedWithCreation = () => {
        const created = createNewScenario();
        if (!created) return null;

        const { scenarioId, scenarioName } = created;

        userTracking.capture({
          name: "scenario.created",
          scenarioId,
          scenarioName,
          isDemoNetwork,
        });

        notify({
          variant: "success",
          title: translate("scenarios.created"),
          Icon: SuccessIcon,
          duration: 3000,
        });

        return { scenarioId, scenarioName };
      };

      const showDialogOrProceed = () => {
        if (userSettings.showFirstScenarioDialog) {
          setDialog({
            type: "firstScenario",
            onConfirm: proceedWithCreation,
          });
          return null;
        }
        void proceedWithCreation();
        return null;
      };

      if (isFirstTimeEnabling) {
        const isSimulationUpToDate =
          simulation.status !== "idle" &&
          simulation.status !== "running" &&
          !isSimulationOutdated;

        if (!isSimulationUpToDate) {
          void runSimulation({
            onContinue: showDialogOrProceed,
            onIgnore: showDialogOrProceed,
            ignoreLabel: translate("scenarios.ignoreAndCreate"),
          });
          return null;
        }

        return showDialogOrProceed();
      }

      void proceedWithCreation();
      return null;
    },
    [
      createNewScenario,
      scenariosAvailable,
      scenariosList,
      setDialog,
      canUseScenarios,
      userTracking,
      translate,
      simulation,
      hydraulicModel,
      isSimulationOutdated,
      runSimulation,
      userSettings,
      isDemoNetwork,
    ],
  );
};
