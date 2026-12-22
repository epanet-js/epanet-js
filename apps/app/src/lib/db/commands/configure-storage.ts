import {
  getWorker,
  cleanupStaleDbPools,
  type SahpoolFailure,
} from "@epanet-js/ejsdb";
import type { FileTagger } from "@epanet-js/ejsdb-tag";
import { getAppId, resetAppId } from "src/infra/app-instance";
import { isOPFSAvailable, getAvailableStorageBytes } from "src/infra/storage";
import { readRecoveryFingerprints } from "src/infra/session-recovery";
import {
  holdSessionLock,
  isSessionAlive,
  tryHoldSessionLock,
} from "src/infra/session-lock";
import { captureWarning } from "src/infra/error-tracking";
import { setDbFileTagger } from "./set-file-tagger";

export type DbStorageMode = "memory" | "sahpool";

const OPFS_MIN_AVAILABLE_BYTES = 512 * 1024 * 1024;

export const configureDbStorage = async (
  tagger: FileTagger,
): Promise<DbStorageMode> => {
  await setDbFileTagger(tagger);
  const opfsAvailable = await isOPFSAvailable();
  if (!opfsAvailable) {
    reportFallback("opfs-not-available");
    return await getWorker().configure({
      mode: "memory",
      sahpoolId: getAppId(),
    });
  }

  const recoverablePoolIds = readRecoveryFingerprints().map(
    (fingerprint) => fingerprint.poolId,
  );
  let appId = await claimAppId(recoverablePoolIds);

  const availableBytes = await getAvailableStorageBytes();
  const quotaExceeded = availableBytes < OPFS_MIN_AVAILABLE_BYTES;
  if (quotaExceeded) {
    reportFallback("opfs-quota-exceeded");
    return await getWorker().configure({
      mode: "memory",
      sahpoolId: appId,
    });
  }

  const mode = "sahpool";
  let effective = await getWorker().configure({
    mode,
    sahpoolId: appId,
  });

  if (effective !== mode) {
    appId = resetAppId();
    await holdSessionLock(appId);
    effective = await getWorker().configure({
      mode,
      sahpoolId: appId,
    });
  }

  if (effective !== "memory") {
    void cleanupStaleDbPools(appId, recoverablePoolIds, isSessionAlive).catch(
      (error) =>
        captureWarning("Stale DB pool cleanup failed (bootstrap)", error),
    );
  }

  if (effective !== mode) {
    reportFallback("db-worker-fallback", await getWorker().sahpoolFailure());
  }

  return effective;
};

// A duplicated/restored tab copies sessionStorage and boots with a live
// tab's appId; installing on that tab's pool directory can steal its access
// handles mid-swap, and sharing it would let either tab clear the other's
// simulation results. The lock is taken in the same step as the check, and
// before anything that can throw, so a tab never writes to storage unlocked.
const claimAppId = async (recoverablePoolIds: string[]): Promise<string> => {
  const appId = getAppId();
  if (
    !recoverablePoolIds.includes(appId) &&
    (await tryHoldSessionLock(appId))
  ) {
    return appId;
  }
  const freshAppId = resetAppId();
  await holdSessionLock(freshAppId);
  return freshAppId;
};

const reportFallback = (reason: string, failure?: SahpoolFailure | null) => {
  const message = `OPFS db storage requested but fell back to in-memory db: ${reason}`;
  if (!failure) return captureWarning(message);

  captureWarning(message, new Error(`${failure.name}: ${failure.message}`));
};
