/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, jest, mock } from 'bun:test';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import React from 'react';
import { MODEL_HTTP_TIMEOUT_CONTRACT } from '@/generated/model-http-timeouts';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';

const RESUME_BUDGET_MS = MODEL_HTTP_TIMEOUT_CONTRACT.model.browserRequestTimeoutMs;
const RESUME_BUDGET_SECONDS = Math.ceil(RESUME_BUDGET_MS / 1000);

mock.restore();

const r = (path: string) => resolve(import.meta.dir, path);

const guidedTrainingModulePath = r('../../../services/guidedTraining.ts');

const readyGuidedSession = (): GuidedTrainingSession => ({
  session_id: 'guided-1',
  experiment_id: 12,
  model_type: 'ma',
  status: 'ready',
  current_step_id: 'prepare_data',
  next_step_id: 'prepare_data',
  steps: [],
  step_outputs: {},
  result: null,
  error_message: null,
});

const completedGuidedSession = (): GuidedTrainingSession => ({
  session_id: 'guided-1',
  experiment_id: 12,
  model_type: 'ma',
  status: 'completed',
  current_step_id: null,
  next_step_id: null,
  steps: [],
  step_outputs: {},
  result: {
    status: 'success',
    results: {
      metrics: { rmse: 1, mae: 1, r2: 0.9 },
    },
  },
  error_message: null,
});

const createGuidedTrainingSession = mock(async (
  _modelType?: string,
  _body?: Record<string, unknown>,
  _signal?: AbortSignal,
) => readyGuidedSession());
const runGuidedTrainingStep = mock(async () => completedGuidedSession());
const discardGuidedTrainingSession = mock(async () => undefined);
const setTrainingLock = mock((_isLocked: boolean, _lockPath?: string | null) => {});
const onFinalResult = mock(async () => undefined);

interface VirtualClock {
  advanceBy: (durationMs: number) => void;
  advanceToNextTimer: () => void;
  restore: () => void;
}

const installVirtualClock = (): VirtualClock => {
  const originalDateNow = Date.now;
  const originalSetTimeout = window.setTimeout;
  const originalClearTimeout = window.clearTimeout;
  const scheduledTimers = new Map<number, { dueAt: number; callback: () => void }>();
  let currentTime = 0;
  let nextTimerId = 1;

  Date.now = () => currentTime;
  window.setTimeout = ((handler: TimerHandler, timeout = 0, ...args: unknown[]) => {
    const timerId = nextTimerId;
    nextTimerId += 1;
    scheduledTimers.set(timerId, {
      dueAt: currentTime + Math.max(0, Number(timeout) || 0),
      callback: () => {
        if (typeof handler === 'function') {
          handler(...args);
        }
      },
    });
    return timerId;
  }) as typeof window.setTimeout;
  window.clearTimeout = ((timerId?: number) => {
    if (timerId !== undefined) {
      scheduledTimers.delete(Number(timerId));
    }
  }) as typeof window.clearTimeout;

  const takeNextTimer = (latestDueAt = Number.POSITIVE_INFINITY) => {
    const nextTimer = [...scheduledTimers.entries()]
      .filter(([, timer]) => timer.dueAt <= latestDueAt)
      .sort(([leftId, left], [rightId, right]) =>
        left.dueAt - right.dueAt || leftId - rightId,
      )[0];
    if (!nextTimer) return false;

    const [timerId, timer] = nextTimer;
    scheduledTimers.delete(timerId);
    currentTime = timer.dueAt;
    timer.callback();
    return true;
  };

  return {
    advanceBy: (durationMs) => {
      const targetTime = currentTime + durationMs;
      while (takeNextTimer(targetTime)) {
        // Run every callback already scheduled inside the requested window.
      }
      currentTime = targetTime;
    },
    advanceToNextTimer: () => {
      if (!takeNextTimer()) {
        throw new Error('Expected a scheduled timer');
      }
    },
    restore: () => {
      scheduledTimers.clear();
      Date.now = originalDateNow;
      window.setTimeout = originalSetTimeout;
      window.clearTimeout = originalClearTimeout;
    },
  };
};

mock.module(guidedTrainingModulePath, () => ({
  createGuidedTrainingSession,
  runGuidedTrainingStep,
  fetchGuidedTrainingSession: mock(async () => null),
  discardGuidedTrainingSession,
}));

const Harness = async () => {
  const { useGuidedModelTraining } = await import('./useGuidedModelTraining');

  const Component: React.FC = () => {
    const guidedTraining = useGuidedModelTraining({
      modelType: 'ma',
      buildRequestBody: () => ({
        experiment_id: 12,
        selected_industry: 'electronics',
        selected_company: 'factory',
        selected_product: 'widget',
      }),
      onFinalResult,
      lockPath: '/model/moving-average/results',
      setTrainingLock,
      getErrorMessage: (error) =>
        error instanceof Error ? error.message : '分阶段训练执行失败',
    });

    return (
      <div>
        <div data-testid="loading">{String(guidedTraining.isLoading)}</div>
        <div data-testid="error">{guidedTraining.error ?? ''}</div>
        <div data-testid="retry-count">{String(guidedTraining.retryCount)}</div>
        <div data-testid="session-status">{guidedTraining.session?.status ?? ''}</div>
        <button
          type="button"
          onClick={() => {
            void guidedTraining.initializeSession();
          }}
        >
          init
        </button>
        <button
          type="button"
          onClick={() => {
            void guidedTraining.runNextStep();
          }}
        >
          run
        </button>
        <button
          type="button"
          onClick={() => {
            void guidedTraining.handleRetry();
          }}
        >
          retry
        </button>
        <button
          type="button"
          onClick={() => {
            void guidedTraining.discardAndRestart();
          }}
        >
          restart
        </button>
      </div>
    );
  };

  return Component;
};

describe('useGuidedModelTraining', () => {
  let view: RenderResult | null = null;
  let virtualClock: VirtualClock | null = null;

  beforeEach(() => {
    createGuidedTrainingSession.mockClear();
    createGuidedTrainingSession.mockResolvedValue(readyGuidedSession());
    runGuidedTrainingStep.mockClear();
    runGuidedTrainingStep.mockResolvedValue(completedGuidedSession());
    discardGuidedTrainingSession.mockClear();
    discardGuidedTrainingSession.mockResolvedValue(undefined);
    setTrainingLock.mockClear();
    onFinalResult.mockClear();
  });

  afterEach(() => {
    view?.unmount();
    view = null;
    virtualClock?.restore();
    virtualClock = null;
    if (jest.isFakeTimers()) {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
    mock.clearAllMocks();
  });

  it('uses a bounded 750 ms to 5 s resume backoff', async () => {
    const {
      getGuidedSessionResumeDelay,
      GUIDED_SESSION_RESUME_BUDGET_MS,
    } = await import('./useGuidedModelTraining');

    expect([
      getGuidedSessionResumeDelay(0),
      getGuidedSessionResumeDelay(1),
      getGuidedSessionResumeDelay(2),
      getGuidedSessionResumeDelay(3),
      getGuidedSessionResumeDelay(20),
    ]).toEqual([750, 1_500, 3_000, 5_000, 5_000]);
    expect(GUIDED_SESSION_RESUME_BUDGET_MS).toBe(RESUME_BUDGET_MS);
  });

  it('reruns the failed guided step when retry is clicked', async () => {
    runGuidedTrainingStep
      .mockRejectedValueOnce(new Error('step failed'))
      .mockResolvedValueOnce(completedGuidedSession());
    const Component = await Harness();

    view = render(<Component />);

    fireEvent.click(view.getByRole('button', { name: 'run' }));

    await waitFor(() => expect(view!.getByTestId('error').textContent).toBe('step failed'));
    expect(view.getByTestId('retry-count').textContent).toBe('1');

    fireEvent.click(view.getByRole('button', { name: 'retry' }));

    await waitFor(() => expect(runGuidedTrainingStep).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view!.getByTestId('session-status').textContent).toBe('completed'));
    expect(view.getByTestId('error').textContent).toBe('');
    expect(view.getByTestId('retry-count').textContent).toBe('0');
  });

  it('does not count backend busy responses toward the retry limit', async () => {
    const busyError = Object.assign(
      new Error('HTTP 429 Too Many Requests - 模型服务繁忙，请稍后再试'),
      { status: 429, payload: { error: '模型服务繁忙，请稍后再试' } },
    );
    runGuidedTrainingStep
      .mockRejectedValueOnce(busyError)
      .mockResolvedValueOnce(completedGuidedSession());
    const Component = await Harness();

    view = render(<Component />);

    fireEvent.click(view.getByRole('button', { name: 'run' }));

    await waitFor(() =>
      expect(view!.getByTestId('error').textContent).toBe('模型服务当前繁忙，请稍后点击“重新同步”。'),
    );
    expect(view.getByTestId('retry-count').textContent).toBe('0');

    fireEvent.click(view.getByRole('button', { name: 'retry' }));

    await waitFor(() => expect(runGuidedTrainingStep).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view!.getByTestId('session-status').textContent).toBe('completed'));
  });

  it('does not count same-model conflicts toward the retry limit', async () => {
    const conflictError = Object.assign(
      new Error('HTTP 409 Conflict - 同一模型正在训练或预测，请稍后再试'),
      { status: 409, payload: { error: '同一模型正在训练或预测，请稍后再试' } },
    );
    runGuidedTrainingStep
      .mockRejectedValueOnce(conflictError)
      .mockResolvedValueOnce(completedGuidedSession());
    const Component = await Harness();

    view = render(<Component />);

    fireEvent.click(view.getByRole('button', { name: 'run' }));

    await waitFor(() =>
      expect(view!.getByTestId('error').textContent).toBe('当前模型已有训练或预测任务在执行，请稍后点击“重新同步”。'),
    );
    expect(view.getByTestId('retry-count').textContent).toBe('0');

    fireEvent.click(view.getByRole('button', { name: 'retry' }));

    await waitFor(() => expect(runGuidedTrainingStep).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view!.getByTestId('session-status').textContent).toBe('completed'));
  });

  it('shows the structured timeout message and counts it toward manual retries', async () => {
    const timeoutError = Object.assign(
      new Error('HTTP 504 Gateway Timeout - 训练步骤超时，请重试当前步骤'),
      {
        status: 504,
        payload: {
          error: '训练步骤超时，请重试当前步骤',
          code: 'MODEL_TIMEOUT',
          retryable: true,
        },
      },
    );
    runGuidedTrainingStep.mockRejectedValueOnce(timeoutError);
    const Component = await Harness();

    view = render(<Component />);
    fireEvent.click(view.getByRole('button', { name: 'run' }));

    await waitFor(() =>
      expect(view!.getByTestId('error').textContent).toBe('训练步骤超时，请重试当前步骤'),
    );
    expect(view.getByTestId('retry-count').textContent).toBe('1');
    expect(runGuidedTrainingStep).toHaveBeenCalledTimes(1);
  });

  it('counts session creation failures and retries initialization', async () => {
    createGuidedTrainingSession
      .mockRejectedValueOnce(new Error('create failed'))
      .mockResolvedValueOnce(readyGuidedSession());
    const Component = await Harness();

    view = render(<Component />);

    fireEvent.click(view.getByRole('button', { name: 'init' }));

    await waitFor(() => expect(view!.getByTestId('error').textContent).toBe('create failed'));
    expect(view.getByTestId('retry-count').textContent).toBe('1');

    fireEvent.click(view.getByRole('button', { name: 'retry' }));

    await waitFor(() => expect(createGuidedTrainingSession).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view!.getByTestId('session-status').textContent).toBe('ready'));
    expect(view.getByTestId('error').textContent).toBe('');
    expect(view.getByTestId('retry-count').textContent).toBe('0');
  });

  it('waits for an in-flight backend step and resumes without reporting a failed stage', async () => {
    const conflictError = Object.assign(
      new Error('HTTP 409 Conflict - 同一模型正在训练或预测，请稍后再试'),
      {
        status: 409,
        payload: {
          error: '同一模型正在训练或预测，请稍后再试',
          code: 'MODEL_BUSY',
        },
      },
    );
    createGuidedTrainingSession
      .mockRejectedValueOnce(conflictError)
      .mockResolvedValueOnce(readyGuidedSession());
    const Component = await Harness();

    view = render(<Component />);
    fireEvent.click(view.getByRole('button', { name: 'init' }));

    await waitFor(() => expect(createGuidedTrainingSession).toHaveBeenCalledTimes(1));
    expect(view.getByTestId('loading').textContent).toBe('true');
    expect(view.getByTestId('error').textContent).toBe('');
    expect(view.getByTestId('retry-count').textContent).toBe('0');

    await waitFor(
      () => expect(createGuidedTrainingSession).toHaveBeenCalledTimes(2),
      { timeout: 2_000 },
    );
    await waitFor(() => expect(view!.getByTestId('session-status').textContent).toBe('ready'));
    expect(view.getByTestId('loading').textContent).toBe('false');
    expect(view.getByTestId('error').textContent).toBe('');
  });

  it('holds the navigation lock throughout session initialization', async () => {
    const Component = await Harness();
    view = render(<Component />);

    fireEvent.click(view.getByRole('button', { name: 'init' }));

    await waitFor(() => expect(createGuidedTrainingSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view!.getByTestId('loading').textContent).toBe('false'));
    expect(setTrainingLock.mock.calls[0]).toEqual([
      true,
      '/model/moving-average/results',
    ]);
    expect(setTrainingLock.mock.calls.at(-1)).toEqual([false, null]);
  });

  it('stops persistent busy polling after the 690 second total budget', async () => {
    virtualClock = installVirtualClock();
    const conflictError = Object.assign(
      new Error('HTTP 409 Conflict - 同一模型正在训练或预测，请稍后再试'),
      {
        status: 409,
        payload: {
          error: '同一模型正在训练或预测，请稍后再试',
          code: 'MODEL_BUSY',
        },
      },
    );
    createGuidedTrainingSession.mockRejectedValue(conflictError);
    const Component = await Harness();
    view = render(<Component />);

    fireEvent.click(view.getByRole('button', { name: 'init' }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    for (let attempt = 0; attempt < 180; attempt += 1) {
      if (view.getByTestId('error').textContent?.includes(`${RESUME_BUDGET_SECONDS} 秒`)) break;
      await act(async () => {
        virtualClock!.advanceToNextTimer();
        await Promise.resolve();
        await Promise.resolve();
      });
    }

    expect(view.getByTestId('error').textContent).toContain(`${RESUME_BUDGET_SECONDS} 秒`);
    expect(view.getByTestId('loading').textContent).toBe('false');
    expect(createGuidedTrainingSession.mock.calls.length).toBeGreaterThan(100);
    expect(setTrainingLock.mock.calls.at(-1)).toEqual([false, null]);
  });

  it('aborts a hung initialization request when the 690 second wall-clock budget expires', async () => {
    virtualClock = installVirtualClock();
    let requestSignal: AbortSignal | undefined;
    createGuidedTrainingSession.mockImplementationOnce(
      async (_modelType, _body, signal?: AbortSignal) => {
        requestSignal = signal;
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
        return readyGuidedSession();
      },
    );
    const Component = await Harness();
    view = render(<Component />);

    fireEvent.click(view.getByRole('button', { name: 'init' }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(requestSignal).toBeDefined();

    await act(async () => {
      virtualClock!.advanceBy(RESUME_BUDGET_MS);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(requestSignal?.aborted).toBe(true);
    expect(view.getByTestId('error').textContent).toContain(`${RESUME_BUDGET_SECONDS} 秒`);
    expect(view.getByTestId('loading').textContent).toBe('false');
    expect(setTrainingLock.mock.calls.at(-1)).toEqual([false, null]);
  });

  it('aborts an initializing network request and releases the lock on unmount', async () => {
    let requestSignal: AbortSignal | undefined;
    createGuidedTrainingSession.mockImplementationOnce(
      async (_modelType, _body, signal?: AbortSignal) => {
        requestSignal = signal;
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
        return readyGuidedSession();
      },
    );
    const Component = await Harness();
    view = render(<Component />);
    fireEvent.click(view.getByRole('button', { name: 'init' }));

    await waitFor(() => expect(requestSignal).toBeDefined());
    view.unmount();
    view = null;

    expect(requestSignal?.aborted).toBe(true);
    expect(setTrainingLock.mock.calls.at(-1)).toEqual([false, null]);
  });

  it('shows a useful initialization error after a network failure', async () => {
    createGuidedTrainingSession.mockRejectedValueOnce(
      new Error('网络连接失败，请检查网络连接后重试'),
    );
    const Component = await Harness();
    view = render(<Component />);

    fireEvent.click(view.getByRole('button', { name: 'init' }));

    await waitFor(() => {
      expect(view!.getByTestId('error').textContent).toBe(
        '网络连接失败，请检查网络连接后重试',
      );
    });
    expect(setTrainingLock.mock.calls.at(-1)).toEqual([false, null]);
  });

  it('discards an exhausted guided session before allowing a clean restart', async () => {
    runGuidedTrainingStep.mockRejectedValue(new Error('step failed'));
    const Component = await Harness();

    view = render(<Component />);
    fireEvent.click(view.getByRole('button', { name: 'run' }));
    await waitFor(() => expect(view!.getByTestId('retry-count').textContent).toBe('1'));

    fireEvent.click(view.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(view!.getByTestId('retry-count').textContent).toBe('2'));

    fireEvent.click(view.getByRole('button', { name: 'restart' }));
    await waitFor(() => expect(discardGuidedTrainingSession).toHaveBeenCalledWith('ma', 'guided-1'));
    await waitFor(() => expect(view!.getByTestId('retry-count').textContent).toBe('0'));
    expect(view.getByTestId('error').textContent).toBe('');
    expect(view.getByTestId('session-status').textContent).toBe('');
  });

  it('retries superseded cleanup without running a stage or applying its stale result', async () => {
    createGuidedTrainingSession.mockResolvedValueOnce({
      ...completedGuidedSession(),
      status: 'superseded',
    });
    discardGuidedTrainingSession
      .mockRejectedValueOnce(new Error('first discard failed'))
      .mockRejectedValueOnce(new Error('second discard failed'));
    const Component = await Harness();

    view = render(<Component />);
    fireEvent.click(view.getByRole('button', { name: 'init' }));
    await waitFor(() => expect(view!.getByTestId('session-status').textContent).toBe('superseded'));
    expect(onFinalResult).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole('button', { name: 'restart' }));
    await waitFor(() => expect(discardGuidedTrainingSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view!.getByTestId('error').textContent).toBe('first discard failed'));

    fireEvent.click(view.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(discardGuidedTrainingSession).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view!.getByTestId('error').textContent).toBe('second discard failed'));

    expect(runGuidedTrainingStep).not.toHaveBeenCalled();
    expect(onFinalResult).not.toHaveBeenCalled();
    expect(view.getByTestId('session-status').textContent).toBe('superseded');
    expect(view.getByTestId('retry-count').textContent).toBe('0');
  });
});
