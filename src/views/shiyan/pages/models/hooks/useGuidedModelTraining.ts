import { useCallback, useEffect, useRef, useState } from 'react';
import { MODEL_HTTP_TIMEOUT_CONTRACT } from '@/generated/model-http-timeouts';
import {
  createGuidedTrainingSession,
  discardGuidedTrainingSession,
  runGuidedTrainingStep,
  type GuidedModelType,
  type GuidedTrainingRequestDraft,
  type GuidedTrainingSession,
} from '../../../services/guidedTraining';
import { MODEL_RETRY_LIMITS } from '../constants';

type TrainingLockSetter = (isLocked: boolean, lockPath?: string | null) => void;

interface UseGuidedModelTrainingOptions<TFinalResult> {
  modelType: GuidedModelType;
  buildRequestBody: () => GuidedTrainingRequestDraft | null;
  onFinalResult: (result: TFinalResult, session: GuidedTrainingSession) => Promise<void> | void;
  persistDraft?: () => Promise<void> | void;
  lockPath?: string | null;
  setTrainingLock?: TrainingLockSetter;
  getErrorMessage?: (error: unknown) => string;
}

const extractPayloadMessage = (payload: unknown): string | null => {
  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const payloadRecord = payload as Record<string, unknown>;
  if (typeof payloadRecord.error === 'string' && payloadRecord.error.trim().length > 0) {
    return payloadRecord.error.trim();
  }
  if (typeof payloadRecord.message === 'string' && payloadRecord.message.trim().length > 0) {
    return payloadRecord.message.trim();
  }
  return null;
};

const stripHttpPrefix = (message: string): string | null => {
  const trimmed = message.trim();
  if (!trimmed) {
    return null;
  }

  if (!trimmed.startsWith('HTTP ')) {
    return trimmed;
  }

  const separatorIndex = trimmed.indexOf(' - ');
  if (separatorIndex === -1) {
    return trimmed;
  }

  const detail = trimmed.slice(separatorIndex + 3).trim();
  return detail.length > 0 ? detail : null;
};

const extractGuidedErrorDetail = (guidedError: unknown): string | null => {
  if (!guidedError || typeof guidedError !== 'object') {
    return typeof guidedError === 'string' ? stripHttpPrefix(guidedError) : null;
  }

  const maybeError = guidedError as {
    payload?: unknown;
    message?: unknown;
  };

  const payloadMessage = extractPayloadMessage(maybeError.payload);
  if (payloadMessage) {
    return payloadMessage;
  }

  if (typeof maybeError.message === 'string') {
    return stripHttpPrefix(maybeError.message);
  }

  return guidedError instanceof Error ? stripHttpPrefix(guidedError.message) : null;
};

const extractGuidedErrorStatus = (guidedError: unknown): number | null => {
  if (!guidedError || typeof guidedError !== 'object') {
    return null;
  }

  const status = (guidedError as { status?: unknown }).status;
  return typeof status === 'number' ? status : null;
};

const extractGuidedErrorCode = (guidedError: unknown): string | null => {
  if (!guidedError || typeof guidedError !== 'object') return null;
  const directCode = (guidedError as { code?: unknown }).code;
  if (typeof directCode === 'string') return directCode;
  const payload = (guidedError as { payload?: unknown }).payload;
  if (!payload || typeof payload !== 'object') return null;
  const code = (payload as Record<string, unknown>).code;
  return typeof code === 'string' ? code : null;
};

const getTransientGuidedTrainingMessage = (guidedError: unknown): string | null => {
  const status = extractGuidedErrorStatus(guidedError);
  const detail = extractGuidedErrorDetail(guidedError);

  if (status === 429 || detail?.includes('模型服务繁忙')) {
    return '模型服务当前繁忙，请稍后点击“重新同步”。';
  }

  if (status === 503) {
    return '模型服务连接短暂中断，请稍后点击“重新同步”。';
  }

  if (status === 409 || detail?.includes('同一模型正在训练或预测')) {
    return '当前模型已有训练或预测任务在执行，请稍后点击“重新同步”。';
  }

  return null;
};

const isRetryCountExemptError = (guidedError: unknown): boolean => {
  return getTransientGuidedTrainingMessage(guidedError) !== null;
};

const isGuidedTrainingStillRunning = (guidedError: unknown): boolean => {
  if (extractGuidedErrorStatus(guidedError) !== 409) {
    return false;
  }

  const code = extractGuidedErrorCode(guidedError);
  const detail = extractGuidedErrorDetail(guidedError);
  return code === 'MODEL_BUSY'
    || code === 'GUIDED_STEP_IN_PROGRESS'
    || detail?.includes('同一模型正在训练或预测') === true
    || detail?.includes('当前训练步骤仍在执行') === true;
};

export const GUIDED_SESSION_RESUME_BUDGET_MS =
  MODEL_HTTP_TIMEOUT_CONTRACT.model.browserRequestTimeoutMs;
export const GUIDED_SESSION_RESUME_BUDGET_SECONDS = Math.ceil(
  GUIDED_SESSION_RESUME_BUDGET_MS / 1000,
);
const GUIDED_SESSION_RESUME_TIMEOUT_MESSAGE =
  `等待现有训练任务结束已超过 ${GUIDED_SESSION_RESUME_BUDGET_SECONDS} 秒，请确认任务状态后重试。`;
export const GUIDED_SESSION_RESUME_INITIAL_DELAY_MS = 750;
export const GUIDED_SESSION_RESUME_MAX_DELAY_MS = 5_000;

export const getGuidedSessionResumeDelay = (attempt: number): number =>
  Math.min(
    GUIDED_SESSION_RESUME_INITIAL_DELAY_MS * (2 ** Math.max(0, attempt)),
    GUIDED_SESSION_RESUME_MAX_DELAY_MS,
  );

const waitForGuidedSessionResume = async (
  delayMs: number,
  signal: AbortSignal,
) => {
  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException('操作已取消', 'AbortError'));
      return;
    }

    const timeoutId = window.setTimeout(() => {
      signal.removeEventListener('abort', handleAbort);
      resolve();
    }, delayMs);
    const handleAbort = () => {
      window.clearTimeout(timeoutId);
      reject(signal.reason ?? new DOMException('操作已取消', 'AbortError'));
    };
    signal.addEventListener('abort', handleAbort, { once: true });
  });
};

const resolveErrorMessage = (
  error: unknown,
  getErrorMessage?: (error: unknown) => string,
  fallback = '分阶段训练执行失败',
) => {
  const transientMessage = getTransientGuidedTrainingMessage(error);
  if (transientMessage) {
    return transientMessage;
  }

  const timeoutCode = extractGuidedErrorCode(error);
  const timeoutStatus = extractGuidedErrorStatus(error);
  if (timeoutCode === 'CLIENT_TIMEOUT') {
    return '模型请求等待超时，请重试当前操作。';
  }
  if (timeoutCode === 'MODEL_TIMEOUT' || timeoutStatus === 504) {
    return extractGuidedErrorDetail(error) ?? '训练步骤超时，请重试当前步骤。';
  }

  if (getErrorMessage) {
    const customMessage = getErrorMessage(error);
    return stripHttpPrefix(customMessage) ?? customMessage;
  }

  const detail = extractGuidedErrorDetail(error);
  return detail ?? fallback;
};

export function useGuidedModelTraining<TFinalResult>({
  modelType,
  buildRequestBody,
  onFinalResult,
  persistDraft,
  lockPath,
  setTrainingLock,
  getErrorMessage,
}: UseGuidedModelTrainingOptions<TFinalResult>) {
  const [session, setSession] = useState<GuidedTrainingSession | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const isMountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const persistDraftRef = useRef(persistDraft);
  const initializationAbortControllerRef = useRef<AbortController | null>(null);
  const lockOwnerSequenceRef = useRef(0);
  const activeLockRef = useRef<{
    ownerId: number;
    release: TrainingLockSetter;
  } | null>(null);

  const acquireTrainingLock = useCallback((ownerId: number) => {
    if (!setTrainingLock || activeLockRef.current) return;
    setTrainingLock(true, lockPath ?? null);
    activeLockRef.current = { ownerId, release: setTrainingLock };
  }, [lockPath, setTrainingLock]);

  const releaseTrainingLock = useCallback((ownerId?: number) => {
    const activeLock = activeLockRef.current;
    if (!activeLock || (ownerId !== undefined && activeLock.ownerId !== ownerId)) {
      return;
    }
    activeLockRef.current = null;
    activeLock.release(false, null);
  }, []);

  useEffect(() => {
    persistDraftRef.current = persistDraft;
  }, [persistDraft]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      initializationAbortControllerRef.current?.abort(
        new DOMException('页面已离开', 'AbortError'),
      );
      initializationAbortControllerRef.current = null;
      releaseTrainingLock();
    };
  }, [releaseTrainingLock]);

  const resetGuidedTraining = useCallback(() => {
    setSession(null);
    setError(null);
    setRetryCount(0);
  }, []);

  const recordFailure = useCallback((
    guidedError: unknown,
    fallbackMessage = '分阶段训练执行失败',
    countTowardsRetryLimit = !isRetryCountExemptError(guidedError),
  ) => {
    if (!isMountedRef.current) {
      return;
    }

    setError(resolveErrorMessage(guidedError, getErrorMessage, fallbackMessage));
    if (countTowardsRetryLimit) {
      setRetryCount((previous) => previous + 1);
    }
  }, [getErrorMessage]);

  const ensureSession = useCallback(async (signal?: AbortSignal) => {
    if (session) {
      return session;
    }

    await persistDraftRef.current?.();
    const requestBody = buildRequestBody();
    if (!requestBody) {
      return null;
    }

    const nextSession = await createGuidedTrainingSession(modelType, requestBody, signal);
    if (isMountedRef.current) {
      setSession(nextSession);
      setError(nextSession.status === 'failed' ? nextSession.error_message : null);
    }
    return nextSession;
  }, [buildRequestBody, modelType, session]);

  const applyFinalResult = useCallback(async (targetSession: GuidedTrainingSession | null) => {
    if (targetSession?.status === 'completed' && targetSession.result) {
      await onFinalResult(targetSession.result as TFinalResult, targetSession);
    }
  }, [onFinalResult]);

  const initializeSession = useCallback(async () => {
    if (session || inFlightRef.current) {
      return;
    }

    const lockOwnerId = ++lockOwnerSequenceRef.current;
    const abortController = new AbortController();
    initializationAbortControllerRef.current = abortController;
    const startedAt = Date.now();
    let resumeAttempt = 0;
    let resumeBudgetExpired = false;
    const resumeBudgetTimeoutId = window.setTimeout(() => {
      resumeBudgetExpired = true;
      abortController.abort(
        new DOMException('恢复训练会话超过总等待时限', 'TimeoutError'),
      );
    }, GUIDED_SESSION_RESUME_BUDGET_MS);

    try {
      inFlightRef.current = true;
      setIsLoading(true);
      setError(null);
      acquireTrainingLock(lockOwnerId);
      while (isMountedRef.current) {
        try {
          const initializedSession = await ensureSession(abortController.signal);
          await applyFinalResult(initializedSession);
          if (initializedSession && initializedSession.status !== 'failed' && isMountedRef.current) {
            setError(null);
            setRetryCount(0);
          }
          return;
        } catch (sessionError) {
          if (!isMountedRef.current) {
            return;
          }
          if (abortController.signal.aborted) {
            if (resumeBudgetExpired) throw sessionError;
            return;
          }
          if (!isGuidedTrainingStillRunning(sessionError)) {
            recordFailure(sessionError, '创建分阶段训练会话失败');
            return;
          }

          // A reload can race with a backend step that deliberately keeps
          // running after the original HTTP client disconnects. Keep the page
          // in a loading state and resume as soon as that step releases the
          // model lock instead of presenting the healthy in-flight work as a
          // failed stage.
          if (isMountedRef.current) {
            setError(null);
            setRetryCount(0);
          }
          const elapsedMs = Date.now() - startedAt;
          const remainingMs = GUIDED_SESSION_RESUME_BUDGET_MS - elapsedMs;
          if (remainingMs <= 0) {
            recordFailure(
              new Error(GUIDED_SESSION_RESUME_TIMEOUT_MESSAGE),
              '恢复分阶段训练会话超时',
            );
            return;
          }
          const delayMs = Math.min(
            getGuidedSessionResumeDelay(resumeAttempt),
            remainingMs,
          );
          resumeAttempt += 1;
          await waitForGuidedSessionResume(delayMs, abortController.signal);
        }
      }
    } catch (initializationError) {
      if (!isMountedRef.current) {
        return;
      }
      if (resumeBudgetExpired) {
        recordFailure(
          new Error(GUIDED_SESSION_RESUME_TIMEOUT_MESSAGE),
          '恢复分阶段训练会话超时',
        );
        return;
      }
      if (!abortController.signal.aborted) {
        recordFailure(initializationError, '创建分阶段训练会话失败');
      }
    } finally {
      window.clearTimeout(resumeBudgetTimeoutId);
      inFlightRef.current = false;
      if (initializationAbortControllerRef.current === abortController) {
        initializationAbortControllerRef.current = null;
      }
      releaseTrainingLock(lockOwnerId);
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [
    acquireTrainingLock,
    applyFinalResult,
    ensureSession,
    recordFailure,
    releaseTrainingLock,
    session,
  ]);

  const runNextStep = useCallback(async () => {
    if (inFlightRef.current) {
      return;
    }
    const lockOwnerId = ++lockOwnerSequenceRef.current;

    try {
      inFlightRef.current = true;
      setIsLoading(true);
      setError(null);
      acquireTrainingLock(lockOwnerId);

      const currentSession = await ensureSession();
      const nextStepId = currentSession?.next_step_id;
      if (!currentSession) {
        return;
      }

      if (!nextStepId) {
        if (currentSession.status === 'completed') {
          await applyFinalResult(currentSession);
        }
        return;
      }

      const updatedSession = await runGuidedTrainingStep(modelType, currentSession.session_id, nextStepId);
      if (!isMountedRef.current) {
        return;
      }

      setSession(updatedSession);
      if (updatedSession.status === 'failed') {
        recordFailure(updatedSession.error_message ?? '分阶段训练执行失败');
        return;
      }

      setRetryCount(0);

      await applyFinalResult(updatedSession);
    } catch (stepError) {
      if (extractGuidedErrorCode(stepError) === 'GUIDED_SESSION_SUPERSEDED') {
        if (isMountedRef.current) {
          setSession(null);
          setRetryCount(0);
        }
        recordFailure(stepError, '训练会话已失效，请重新开始当前模型训练', false);
        return;
      }
      recordFailure(stepError, '分阶段训练执行失败');
    } finally {
      inFlightRef.current = false;
      releaseTrainingLock(lockOwnerId);
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [acquireTrainingLock, applyFinalResult, ensureSession, modelType, recordFailure, releaseTrainingLock]);

  const discardAndRestart = useCallback(async () => {
    if (inFlightRef.current) return;
    try {
      inFlightRef.current = true;
      setIsLoading(true);
      if (session && session.status !== 'completed' && session.status !== 'running') {
        await discardGuidedTrainingSession(modelType, session.session_id);
      }
      if (isMountedRef.current) {
        setSession(null);
        setError(null);
        setRetryCount(0);
      }
    } catch (discardError) {
      recordFailure(discardError, '重新创建训练会话失败', false);
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) setIsLoading(false);
    }
  }, [modelType, recordFailure, session]);

  const handleRetry = useCallback(async () => {
    if (retryCount >= MODEL_RETRY_LIMITS.maxFailures || inFlightRef.current) {
      return;
    }

    setError(null);

    if (!session) {
      await initializeSession();
      return;
    }

    // Superseded sessions can retain their former result payload. Retrying
    // them as a training step could re-apply stale output; recovery must retry
    // the failed discard instead.
    if (session.status === 'superseded') {
      await discardAndRestart();
      return;
    }

    if (session.status !== 'completed') {
      await runNextStep();
      return;
    }

    if (!session.result) {
      return;
    }

    try {
      inFlightRef.current = true;
      setIsLoading(true);
      await applyFinalResult(session);
      if (isMountedRef.current) {
        setRetryCount(0);
      }
    } catch (retryError) {
      recordFailure(retryError, '分阶段训练执行失败');
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [
    applyFinalResult,
    discardAndRestart,
    initializeSession,
    recordFailure,
    retryCount,
    runNextStep,
    session,
  ]);

  return {
    session,
    isLoading,
    error,
    setError,
    retryCount,
    initializeSession,
    runNextStep,
    handleRetry,
    discardAndRestart,
    resetGuidedTraining,
  };
}
