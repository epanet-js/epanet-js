import {
  cleanupStaleOPFS,
  isOPFSAvailable,
} from "@epanet-js/simulation/browser";
import { getAppId } from "../app-instance";
import { captureWarning } from "../error-tracking";
import { canDetectLiveSessions, isSessionAlive } from "../session-lock";

export const initStorage = async (): Promise<void> => {
  if (!(await isOPFSAvailable())) return;
  if (!(await canDetectLiveSessions())) {
    captureWarning(
      "Simulation storage cleanup skipped: OPFS available without working Web Locks",
    );
    return;
  }
  await cleanupStaleOPFS(getAppId(), isSessionAlive);
};
