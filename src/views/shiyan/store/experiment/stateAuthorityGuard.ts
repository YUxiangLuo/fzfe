export interface StateAuthorityGuard {
  beginHydration: () => number;
  commitHydration: (generation: number, commit: () => void) => boolean;
  commitAuthoritativeState: (commit: () => void) => void;
  isHydrationCurrent: (generation: number) => boolean;
}

/**
 * Prevents an older store hydration request from replacing state that was
 * produced by a newer user action (for example, creating a retry experiment).
 */
export const createStateAuthorityGuard = (): StateAuthorityGuard => {
  let generation = 0;

  return {
    beginHydration: () => {
      generation += 1;
      return generation;
    },
    isHydrationCurrent: (hydrationGeneration) => hydrationGeneration === generation,
    commitHydration: (hydrationGeneration, commit) => {
      if (hydrationGeneration !== generation) return false;
      commit();
      return true;
    },
    commitAuthoritativeState: (commit) => {
      generation += 1;
      commit();
    },
  };
};
