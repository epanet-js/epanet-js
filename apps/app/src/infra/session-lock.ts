const lockName = (appId: string): string => `epanet-session-${appId}`;

const getLockManager = (): LockManager | null =>
  typeof navigator !== "undefined" ? (navigator.locks ?? null) : null;

const PROBE_LOCK_NAME = "epanet-session-probe";

export const canDetectLiveSessions = async (): Promise<boolean> => {
  const locks = getLockManager();
  if (!locks) return false;
  try {
    await locks.request(
      PROBE_LOCK_NAME,
      { ifAvailable: true },
      () => undefined,
    );
    return true;
  } catch {
    return false;
  }
};

export const tryHoldSessionLock = (appId: string): Promise<boolean> =>
  new Promise((resolveClaimed) => {
    const locks = getLockManager();
    if (!locks) return resolveClaimed(true);
    void locks
      .request(lockName(appId), { ifAvailable: true }, (lock) => {
        resolveClaimed(lock !== null);
        return lock === null ? undefined : new Promise(() => {});
      })
      .catch(() => resolveClaimed(true));
  });

export const holdSessionLock = (appId: string): Promise<void> =>
  new Promise((resolveAcquired) => {
    const locks = getLockManager();
    if (!locks) return resolveAcquired();
    void locks
      .request(lockName(appId), () => {
        resolveAcquired();
        return new Promise(() => {});
      })
      .catch(() => resolveAcquired());
  });

export const isSessionAlive = async (appId: string): Promise<boolean> => {
  const locks = getLockManager();
  if (!locks) return false;
  try {
    return (await locks.request(
      lockName(appId),
      { ifAvailable: true },
      (lock) => lock === null,
    )) as boolean;
  } catch {
    return false;
  }
};
