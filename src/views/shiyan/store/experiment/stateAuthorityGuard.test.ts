import { describe, expect, it } from "bun:test";
import { createStateAuthorityGuard } from "./stateAuthorityGuard";

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

describe("stateAuthorityGuard", () => {
  it("does not let a delayed initialize response overwrite a newly created retry", async () => {
    const guard = createStateAuthorityGuard();
    const delayedActiveExperiment = deferred<number | null>();
    let experimentId: number | null = null;

    const hydrationGeneration = guard.beginHydration();
    const initialize = delayedActiveExperiment.promise.then((fetchedExperimentId) => {
      guard.commitHydration(hydrationGeneration, () => {
        experimentId = fetchedExperimentId;
      });
    });

    guard.commitAuthoritativeState(() => {
      experimentId = 777;
    });
    expect(Number(experimentId)).toBe(777);

    delayedActiveExperiment.resolve(null);
    await initialize;

    expect(Number(experimentId)).toBe(777);
  });

  it("still commits hydration when no newer authoritative write occurred", () => {
    const guard = createStateAuthorityGuard();
    const hydrationGeneration = guard.beginHydration();
    let experimentId: number | null = null;

    expect(guard.commitHydration(hydrationGeneration, () => {
      experimentId = 42;
    })).toBeTrue();
    expect(Number(experimentId)).toBe(42);
  });
});
