/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from "bun:test";
import { experimentRepository } from "../../services/experimentRepository";
import { buildInitialState } from "./initialState";
import { useExperimentStore } from "./store";
import { getExperimentResumePath } from "../../utils/routeGuards";

const originalGetActive = experimentRepository.getActive;
const originalRetryRejected = experimentRepository.retryRejected;

afterEach(() => {
  experimentRepository.getActive = originalGetActive;
  experimentRepository.retryRejected = originalRetryRejected;
  useExperimentStore.setState((current) => ({
    ...current,
    state: buildInitialState(),
    ui: { ...current.ui, loading: false },
  }));
});

describe("experiment store initialization authority", () => {
  it("keeps a retry created while the initial active-state request is delayed", async () => {
    let resolveInitialRequest!: (state: ReturnType<typeof buildInitialState>) => void;
    experimentRepository.getActive = mock(
      () => new Promise<ReturnType<typeof buildInitialState>>((resolve) => {
        resolveInitialRequest = resolve;
      }),
    );
    experimentRepository.retryRejected = mock(async () => ({
      ...buildInitialState(),
      experiment_id: 777,
      retry_of_experiment_id: 123,
      status: "In Progress" as const,
      start_time: "2026-08-02T00:00:00.000Z",
    }));

    const pendingInitialize = useExperimentStore.getState().initialize();
    await Promise.resolve();
    const createdRetry = await useExperimentStore.getState().createNewExperiment({
      rejectedReportId: 9,
    });

    expect(createdRetry).toMatchObject({
      experiment_id: 777,
      retry_of_experiment_id: 123,
    });
    expect(useExperimentStore.getState().state.experiment_id).toBe(777);
    resolveInitialRequest(buildInitialState());
    await pendingInitialize;

    expect(useExperimentStore.getState().state).toMatchObject({
      experiment_id: 777,
      retry_of_experiment_id: 123,
    });
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
  });

  it("keeps loading true when an older StrictMode initialize resolves before the current one", async () => {
    const pendingResolvers: Array<(state: ReturnType<typeof buildInitialState>) => void> = [];
    experimentRepository.getActive = mock(
      () => new Promise<ReturnType<typeof buildInitialState>>((resolve) => {
        pendingResolvers.push(resolve);
      }),
    );

    const firstInitialize = useExperimentStore.getState().initialize();
    await Promise.resolve();
    const secondInitialize = useExperimentStore.getState().initialize();
    await Promise.resolve();

    expect(pendingResolvers).toHaveLength(2);
    expect(useExperimentStore.getState().ui.loading).toBeTrue();

    pendingResolvers[0]!(buildInitialState());
    await firstInitialize;

    expect(useExperimentStore.getState().ui.loading).toBeTrue();

    pendingResolvers[1]!({
      ...buildInitialState(),
      experiment_id: 888,
      status: "In Progress",
    });
    await secondInitialize;

    expect(useExperimentStore.getState().state.experiment_id).toBe(888);
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
  });

  it("returns the newer stored state when a stale retry response is ignored", async () => {
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        retry_of_experiment_id: 123,
        status: "In Progress",
        state_version: 5,
        current_step: 4,
        highest_completed_step: 3,
      },
    }));
    experimentRepository.retryRejected = mock(async () => ({
      ...buildInitialState(),
      experiment_id: 777,
      retry_of_experiment_id: 123,
      status: "In Progress" as const,
      state_version: 4,
      current_step: 1,
      highest_completed_step: 0,
    }));

    const returnedState = await useExperimentStore.getState().createNewExperiment({
      rejectedReportId: 9,
    });

    expect(returnedState.state_version).toBe(5);
    expect(returnedState.current_step).toBe(4);
    expect(getExperimentResumePath(returnedState)).toBe("/data");
    expect(useExperimentStore.getState().state.state_version).toBe(5);
  });

  it("keeps a newer descendant when an older retry response arrives late", async () => {
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 888,
        retry_of_experiment_id: 777,
        status: "In Progress",
        state_version: 1,
        current_step: 2,
        highest_completed_step: 1,
      },
    }));
    experimentRepository.retryRejected = mock(async () => ({
      ...buildInitialState(),
      experiment_id: 777,
      retry_of_experiment_id: 123,
      status: "In Progress" as const,
      state_version: 99,
      current_step: 7,
      highest_completed_step: 6,
    }));

    const returnedState = await useExperimentStore.getState().createNewExperiment({
      rejectedReportId: 9,
    });

    expect(returnedState).toMatchObject({
      experiment_id: 888,
      retry_of_experiment_id: 777,
      current_step: 2,
    });
    expect(useExperimentStore.getState().state.experiment_id).toBe(888);
  });

  it("lets strict hydration fail without replacing the cached attempt", async () => {
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        retry_of_experiment_id: 123,
        status: "In Progress",
        state_version: 4,
        current_step: 4,
        highest_completed_step: 3,
      },
    }));
    experimentRepository.getActive = mock(async () => {
      throw new Error("network unavailable");
    });

    await expect(
      useExperimentStore.getState().initialize({ throwOnError: true }),
    ).rejects.toThrow("network unavailable");

    expect(useExperimentStore.getState().state).toMatchObject({
      experiment_id: 777,
      state_version: 4,
      current_step: 4,
    });
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
  });

  it("hydrates authoritative state in the background without toggling blocking loading", async () => {
    let resolveBackgroundRequest!: (state: ReturnType<typeof buildInitialState>) => void;
    experimentRepository.getActive = mock(
      () => new Promise<ReturnType<typeof buildInitialState>>((resolve) => {
        resolveBackgroundRequest = resolve;
      }),
    );
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        status: "In Progress",
      },
      ui: { ...current.ui, loading: false },
    }));
    const observedLoadingStates: boolean[] = [];
    const unsubscribe = useExperimentStore.subscribe((next, previous) => {
      if (next.ui.loading !== previous.ui.loading) {
        observedLoadingStates.push(next.ui.loading);
      }
    });

    const pendingInitialize = useExperimentStore.getState().initialize({
      throwOnError: true,
      background: true,
    });
    await Promise.resolve();

    expect(useExperimentStore.getState().ui.loading).toBeFalse();
    expect(observedLoadingStates).toEqual([]);

    resolveBackgroundRequest({
      ...buildInitialState(),
      experiment_id: 888,
      retry_of_experiment_id: 777,
      status: "In Progress",
      current_step: 3,
      highest_completed_step: 2,
    });
    const hydratedState = await pendingInitialize;
    unsubscribe();

    expect(hydratedState.experiment_id).toBe(888);
    expect(useExperimentStore.getState().state.experiment_id).toBe(888);
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
    expect(observedLoadingStates).toEqual([]);
  });

  it("shares a blocking hydration when focus refresh races the loading render", async () => {
    let resolveBlockingRequest!: (state: ReturnType<typeof buildInitialState>) => void;
    experimentRepository.getActive = mock(
      () => new Promise<ReturnType<typeof buildInitialState>>((resolve) => {
        resolveBlockingRequest = resolve;
      }),
    );

    const blockingInitialize = useExperimentStore.getState().initialize();
    expect(useExperimentStore.getState().ui.loading).toBeTrue();

    const focusInitialize = useExperimentStore.getState().initialize({
      throwOnError: true,
      background: true,
    });
    expect(experimentRepository.getActive).toHaveBeenCalledTimes(1);

    resolveBlockingRequest({
      ...buildInitialState(),
      experiment_id: 889,
      status: "In Progress",
    });
    const [blockingState, focusState] = await Promise.all([
      blockingInitialize,
      focusInitialize,
    ]);

    expect(blockingState.experiment_id).toBe(889);
    expect(focusState.experiment_id).toBe(889);
    expect(useExperimentStore.getState().state.experiment_id).toBe(889);
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
  });

  it("lets the blocking owner clear loading when its shared hydration fails", async () => {
    experimentRepository.getActive = mock(async () => {
      throw new Error("network unavailable during shared hydration");
    });

    const blockingInitialize = useExperimentStore.getState().initialize({
      throwOnError: true,
    });
    expect(useExperimentStore.getState().ui.loading).toBeTrue();
    const focusInitialize = useExperimentStore.getState().initialize({
      throwOnError: true,
      background: true,
    });

    const results = await Promise.allSettled([blockingInitialize, focusInitialize]);
    expect(results).toHaveLength(2);
    for (const result of results) {
      expect(result.status).toBe("rejected");
      expect(result.status === "rejected" ? result.reason : null)
        .toBeInstanceOf(Error);
      expect(result.status === "rejected" ? result.reason.message : "")
        .toContain("network unavailable");
    }
    expect(experimentRepository.getActive).toHaveBeenCalledTimes(1);
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
  });

  it("preserves a strict background caller when it shares a tolerant blocking failure", async () => {
    let rejectBlockingRequest!: (reason?: unknown) => void;
    experimentRepository.getActive = mock(
      () => new Promise<ReturnType<typeof buildInitialState>>((_resolve, reject) => {
        rejectBlockingRequest = reject;
      }),
    );
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 890,
        status: "In Progress",
        current_step: 3,
      },
    }));

    const tolerantBlockingInitialize = useExperimentStore.getState().initialize();
    const strictFocusInitialize = useExperimentStore.getState().initialize({
      throwOnError: true,
      background: true,
    });
    expect(experimentRepository.getActive).toHaveBeenCalledTimes(1);

    rejectBlockingRequest(new Error("network unavailable for mixed callers"));
    const [blockingResult, focusResult] = await Promise.allSettled([
      tolerantBlockingInitialize,
      strictFocusInitialize,
    ]);

    expect(blockingResult.status).toBe("fulfilled");
    expect(blockingResult.status === "fulfilled" ? blockingResult.value.experiment_id : null)
      .toBe(890);
    expect(focusResult.status).toBe("rejected");
    expect(focusResult.status === "rejected" ? focusResult.reason.message : "")
      .toContain("network unavailable");
    expect(useExperimentStore.getState().state.experiment_id).toBe(890);
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
  });

  it("preserves a tolerant background caller when it shares a strict blocking failure", async () => {
    let rejectBlockingRequest!: (reason?: unknown) => void;
    experimentRepository.getActive = mock(
      () => new Promise<ReturnType<typeof buildInitialState>>((_resolve, reject) => {
        rejectBlockingRequest = reject;
      }),
    );
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 891,
        status: "In Progress",
        current_step: 4,
      },
    }));

    const strictBlockingInitialize = useExperimentStore.getState().initialize({
      throwOnError: true,
    });
    const tolerantFocusInitialize = useExperimentStore.getState().initialize({
      background: true,
    });
    expect(experimentRepository.getActive).toHaveBeenCalledTimes(1);

    rejectBlockingRequest(new Error("network unavailable for reverse mixed callers"));
    const [blockingResult, focusResult] = await Promise.allSettled([
      strictBlockingInitialize,
      tolerantFocusInitialize,
    ]);

    expect(blockingResult.status).toBe("rejected");
    expect(blockingResult.status === "rejected" ? blockingResult.reason.message : "")
      .toContain("network unavailable");
    expect(focusResult.status).toBe("fulfilled");
    expect(focusResult.status === "fulfilled" ? focusResult.value.experiment_id : null)
      .toBe(891);
    expect(useExperimentStore.getState().state.experiment_id).toBe(891);
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
  });

  it("preserves the provider's cached-state fallback for tolerant hydration", async () => {
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        status: "In Progress",
        current_step: 3,
      },
    }));
    experimentRepository.getActive = mock(async () => {
      throw new Error("network unavailable");
    });

    const fallbackState = await useExperimentStore.getState().initialize();

    expect(fallbackState).toMatchObject({ experiment_id: 777, current_step: 3 });
    expect(useExperimentStore.getState().ui.loading).toBeFalse();
  });

  it("clears parent product caches when an authoritative retry switches attempts", async () => {
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 123,
        status: "Completed",
        selected_industry: "旧行业",
        selected_company: "旧企业",
        selected_product: "旧产品",
      },
      productSalesData: { rows: ["OLD_PARENT_DATA"] } as never,
      productFieldOptions: ["旧字段"],
    }));

    await useExperimentStore.getState().updateState({
      ...buildInitialState(),
      experiment_id: 777,
      retry_of_experiment_id: 123,
      status: "In Progress",
    }, { skipSync: true });

    expect(useExperimentStore.getState().state.experiment_id).toBe(777);
    expect(useExperimentStore.getState().productSalesData).toBeNull();
    expect(useExperimentStore.getState().productFieldOptions).toBeNull();
  });

  it("returns the hydrated attempt and clears stale product caches during initialize", async () => {
    useExperimentStore.setState((current) => ({
      ...current,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        selected_industry: "旧行业",
        selected_company: "旧企业",
        selected_product: "旧产品",
      },
      productSalesData: { rows: ["OLD_PARENT_DATA"] } as never,
      productFieldOptions: ["旧字段"],
    }));
    experimentRepository.getActive = mock(async () => ({
      ...buildInitialState(),
      experiment_id: 888,
      retry_of_experiment_id: 777,
      status: "In Progress" as const,
      current_step: 4,
      highest_completed_step: 3,
    }));

    const hydratedState = await useExperimentStore.getState().initialize();

    expect(hydratedState.experiment_id).toBe(888);
    expect(hydratedState.current_step).toBe(4);
    expect(useExperimentStore.getState().productSalesData).toBeNull();
    expect(useExperimentStore.getState().productFieldOptions).toBeNull();
  });
});
