export interface LatestRequestGate {
  begin: () => number;
  invalidate: () => void;
  isCurrent: (requestId: number) => boolean;
}

export interface ExclusiveActionGate {
  tryAcquire: () => boolean;
  release: () => void;
  isLocked: () => boolean;
}

/**
 * Prevents an older request from publishing after a newer scope or refresh
 * request has started. This is intentionally independent of AbortController:
 * some request implementations may still resolve after cancellation.
 */
export const createLatestRequestGate = (): LatestRequestGate => {
  let latestRequestId = 0;

  return {
    begin: () => {
      latestRequestId += 1;
      return latestRequestId;
    },
    invalidate: () => {
      latestRequestId += 1;
    },
    isCurrent: (requestId) => requestId === latestRequestId,
  };
};

/**
 * A synchronous mutation lock. React state is intentionally not used as the
 * authority because two clicks can run in the same tick before a disabled
 * state has rendered, and modal callbacks may capture an older render.
 */
export const createExclusiveActionGate = (): ExclusiveActionGate => {
  let locked = false;

  return {
    tryAcquire: () => {
      if (locked) return false;
      locked = true;
      return true;
    },
    release: () => {
      locked = false;
    },
    isLocked: () => locked,
  };
};
