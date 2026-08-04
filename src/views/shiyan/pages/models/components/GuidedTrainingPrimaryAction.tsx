import React, { useMemo } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Loader2,
  Play,
  RotateCcw,
} from 'lucide-react';
import Button from '../../../shared/components/common/Button';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';
import {
  formatGuidedTrainingCopy,
  isTransientTrainingError,
} from './modelTrainingCopy';

export interface GuidedTrainingPrimaryActionProps {
  session: GuidedTrainingSession | null;
  isLoading: boolean;
  error: string | null;
  onInitialize: () => void;
  onRunNextStep: () => void;
  onRetry: () => void;
  onRestart: () => void;
  isRetryExhausted?: boolean;
}

export const GuidedTrainingPrimaryAction: React.FC<GuidedTrainingPrimaryActionProps> = ({
  session,
  isLoading,
  error,
  onInitialize,
  onRunNextStep,
  onRetry,
  onRestart,
  isRetryExhausted = false,
}) => {
  const activeStep = useMemo(
    () => session?.steps.find((step) => step.id === session.next_step_id)
      ?? session?.steps.find((step) => step.status === 'active')
      ?? null,
    [session],
  );
  const effectiveError = error
    ?? (session?.status === 'failed'
      ? session.error_message ?? '分阶段训练执行失败'
      : null);
  const isTransientError = isTransientTrainingError(effectiveError);
  const buttonClassName = 'min-h-11 max-w-full min-w-0 gap-2 whitespace-nowrap';

  if (isRetryExhausted) {
    return (
      <p
        className="max-w-xs text-center text-sm font-medium text-red-700"
        role="status"
        aria-live="polite"
      >
        已达到重试上限，请使用页面中的恢复选项。
      </p>
    );
  }

  // A failed discard keeps the superseded session in memory so the student
  // can try the cleanup again. Keep that recovery action ahead of the generic
  // error branch; retrying a training step on an invalidated session is never
  // a valid fallback.
  if (session?.status === 'superseded') {
    return (
      <div className="flex max-w-full min-w-0 justify-center" aria-live="polite" aria-atomic="true">
        <Button
          type="button"
          onClick={onRestart}
          disabled={isLoading}
          aria-busy={isLoading}
          variant="outline"
          className={buttonClassName}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {isLoading ? '正在重新开始训练…' : '重新开始训练'}
          </span>
        </Button>
      </div>
    );
  }

  if (effectiveError) {
    const isCompletedResultRetry = session?.status === 'completed';
    const retryLabel = isLoading
      ? isCompletedResultRetry
        ? '正在保存训练结果…'
        : isTransientError
          ? '正在重新同步…'
          : '正在重试当前阶段…'
      : isCompletedResultRetry
        ? '重新保存训练结果'
        : isTransientError
          ? '重新同步'
          : '重试当前阶段';

    return (
      <div className="flex max-w-full min-w-0 justify-center" aria-live="polite" aria-atomic="true">
        <Button
          type="button"
          onClick={onRetry}
          disabled={isLoading}
          aria-busy={isLoading}
          variant="outline"
          className={buttonClassName}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {retryLabel}
          </span>
        </Button>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex max-w-full min-w-0 justify-center" aria-live="polite" aria-atomic="true">
        <Button
          type="button"
          onClick={onInitialize}
          disabled={isLoading}
          aria-busy={isLoading}
          className={buttonClassName}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {isLoading ? '正在同步训练进度…' : '开始分阶段训练'}
          </span>
        </Button>
      </div>
    );
  }

  if (session.status === 'completed') {
    if (isLoading) {
      return (
        <div className="flex max-w-full min-w-0 justify-center" aria-live="polite" aria-atomic="true">
          <Button
            type="button"
            disabled
            aria-busy="true"
            className={buttonClassName}
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            <span className="truncate">正在保存训练结果…</span>
          </Button>
        </div>
      );
    }

    return (
      <p
        className="flex min-h-11 items-center justify-center gap-2 text-center text-sm font-semibold text-green-700"
        role="status"
        aria-live="polite"
      >
        <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
        训练完成，可进入下一步
      </p>
    );
  }

  const isRunning = isLoading || session.status === 'running';
  const actionLabel = activeStep
    ? formatGuidedTrainingCopy(activeStep.actionLabel, '执行下一阶段', 100)
    : '执行下一阶段';
  const runningLabel = actionLabel === '执行下一阶段'
    ? '正在执行当前阶段…'
    : `正在${actionLabel.replace(/^执行\s*/, '执行')}…`;

  return (
    <div className="flex max-w-full min-w-0 justify-center" aria-live="polite" aria-atomic="true">
      <Button
        type="button"
        onClick={onRunNextStep}
        disabled={isRunning || !session.next_step_id}
        aria-busy={isRunning}
        aria-label={isRunning ? runningLabel : `执行当前训练阶段：${actionLabel}`}
        className={buttonClassName}
      >
        {isRunning ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span className="truncate">
          {isRunning ? runningLabel : actionLabel}
        </span>
      </Button>
    </div>
  );
};

export default GuidedTrainingPrimaryAction;
