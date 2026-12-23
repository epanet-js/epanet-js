const lockName = (appId: string): string => `epanet-session-${appId}`;

const getLockManager = (): LockManager | null =>
  typeof navigator !== "undefined" ? (navigator.locks ?? null) : null;

const PROBE_LOCK_NAME = "epanet-session-probe";

const heldByThisTab = new Set<string>();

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
        if (lock !== null) heldByThisTab.add(appId);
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
        heldByThisTab.add(appId);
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

export const otherLiveSessionIds = async (): Promise<string[]> => {
  const locks = getLockManager();
  if (!locks) return [];
  try {
    const { held = [] } = await locks.query();
    const prefix = lockName("");
    return held.flatMap(({ name }) => {
      if (!name || !name.startsWith(prefix) || name === PROBE_LOCK_NAME) {
        return [];
      }
      const appId = name.slice(prefix.length);
      return heldByThisTab.has(appId) ? [] : [appId];
    });
  } catch {
    return [];
  }
};
