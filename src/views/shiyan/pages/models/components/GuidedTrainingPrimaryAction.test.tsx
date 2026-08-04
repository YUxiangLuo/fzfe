/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';
import { GuidedTrainingPrimaryAction } from './GuidedTrainingPrimaryAction';

const createSession = (
  overrides: Partial<GuidedTrainingSession> = {},
): GuidedTrainingSession => ({
  session_id: 'guided-footer-action',
  experiment_id: 42,
  model_type: 'es',
  status: 'ready',
  current_step_id: null,
  next_step_id: 'fit_model',
  steps: [{
    id: 'fit_model',
    label: '拟合模型',
    description: '使用选定参数拟合指数平滑模型。',
    actionLabel: '执行 指数平滑',
    status: 'active',
  }],
  step_outputs: {},
  result: null,
  error_message: null,
  ...overrides,
});

const createHandlers = () => ({
  onInitialize: mock(() => {}),
  onRunNextStep: mock(() => {}),
  onRetry: mock(() => {}),
  onRestart: mock(() => {}),
});

describe('GuidedTrainingPrimaryAction', () => {
  afterEach(() => cleanup());

  it('initializes a missing guided session from the persistent footer action', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={null}
        isLoading={false}
        error={null}
        {...handlers}
      />,
    );

    fireEvent.click(view.getByRole('button', { name: '开始分阶段训练' }));
    expect(handlers.onInitialize).toHaveBeenCalledTimes(1);
    expect(handlers.onRunNextStep).not.toHaveBeenCalled();
  });

  it('runs the active stage with its sanitized student-facing action label', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={createSession()}
        isLoading={false}
        error={null}
        {...handlers}
      />,
    );

    const button = view.getByRole('button', {
      name: '执行当前训练阶段：执行 指数平滑',
    });
    expect(button.textContent).toContain('执行 指数平滑');
    fireEvent.click(button);
    expect(handlers.onRunNextStep).toHaveBeenCalledTimes(1);
  });

  it('replaces unsafe protocol action copy with the fixed fallback', () => {
    const handlers = createHandlers();
    const session = createSession({
      steps: [{
        ...createSession().steps[0]!,
        actionLabel: '读取 /srv/private/model-artifacts/latest.pkl',
      }],
    });
    const view = render(
      <GuidedTrainingPrimaryAction
        session={session}
        isLoading={false}
        error={null}
        {...handlers}
      />,
    );

    expect(view.getByRole('button', {
      name: '执行当前训练阶段：执行下一阶段',
    })).toBeDefined();
    expect(view.container.textContent).not.toContain('/srv/private');
  });

  it('keeps the concrete stage visible while a request is running', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={createSession({ status: 'running' })}
        isLoading={false}
        error={null}
        {...handlers}
      />,
    );

    const button = view.getByRole('button', { name: '正在执行指数平滑…' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toContain('正在执行指数平滑');
  });

  it('maps ordinary and transient failures to the retry handler', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={createSession({ status: 'failed', error_message: '模型拟合失败' })}
        isLoading={false}
        error={null}
        {...handlers}
      />,
    );

    fireEvent.click(view.getByRole('button', { name: '重试当前阶段' }));
    expect(handlers.onRetry).toHaveBeenCalledTimes(1);

    cleanup();
    const transientHandlers = createHandlers();
    const transientView = render(
      <GuidedTrainingPrimaryAction
        session={createSession()}
        isLoading={false}
        error="模型服务当前繁忙，请稍后点击“重新同步”。"
        {...transientHandlers}
      />,
    );
    fireEvent.click(transientView.getByRole('button', { name: '重新同步' }));
    expect(transientHandlers.onRetry).toHaveBeenCalledTimes(1);
  });

  it('describes a failed-stage retry accurately while it is running', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={createSession({ status: 'failed', error_message: '模型拟合失败' })}
        isLoading
        error={null}
        {...handlers}
      />,
    );

    const button = view.getByRole('button', { name: '正在重试当前阶段…' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('never exposes a no-op retry after the retry budget is exhausted', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={createSession()}
        isLoading={false}
        error="当前训练步骤仍在执行，请重新同步。"
        isRetryExhausted
        {...handlers}
      />,
    );

    expect(view.queryByRole('button')).toBeNull();
    expect(view.getByRole('status').textContent).toContain('已达到重试上限');
  });

  it('replaces the action with a completion status after the final stage', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={createSession({
          status: 'completed',
          current_step_id: null,
          next_step_id: null,
        })}
        isLoading={false}
        error={null}
        {...handlers}
      />,
    );

    expect(view.queryByRole('button')).toBeNull();
    expect(view.getByRole('status').textContent).toContain('训练完成，可进入下一步');
  });

  it('does not claim completion until the final result has been saved', () => {
    const handlers = createHandlers();
    const completedSession = createSession({
      status: 'completed',
      current_step_id: null,
      next_step_id: null,
    });
    const view = render(
      <GuidedTrainingPrimaryAction
        session={completedSession}
        isLoading
        error={null}
        {...handlers}
      />,
    );

    const savingButton = view.getByRole('button', { name: '正在保存训练结果…' }) as HTMLButtonElement;
    expect(savingButton.disabled).toBe(true);
    expect(savingButton.getAttribute('aria-busy')).toBe('true');
    expect(view.queryByText('训练完成，可进入下一步')).toBeNull();

    cleanup();
    const retryHandlers = createHandlers();
    const retryView = render(
      <GuidedTrainingPrimaryAction
        session={completedSession}
        isLoading={false}
        error="保存实验状态失败"
        {...retryHandlers}
      />,
    );
    fireEvent.click(retryView.getByRole('button', { name: '重新保存训练结果' }));
    expect(retryHandlers.onRetry).toHaveBeenCalledTimes(1);
  });

  it('lets a superseded session be discarded before training starts again', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={createSession({
          status: 'superseded',
          current_step_id: null,
          next_step_id: null,
        })}
        isLoading={false}
        error={null}
        {...handlers}
      />,
    );

    fireEvent.click(view.getByRole('button', { name: '重新开始训练' }));
    expect(handlers.onRestart).toHaveBeenCalledTimes(1);
    expect(handlers.onInitialize).not.toHaveBeenCalled();
  });

  it('retries a failed superseded-session cleanup through the restart handler', () => {
    const handlers = createHandlers();
    const view = render(
      <GuidedTrainingPrimaryAction
        session={createSession({
          status: 'superseded',
          current_step_id: null,
          next_step_id: null,
        })}
        isLoading={false}
        error="重新创建训练会话失败"
        {...handlers}
      />,
    );

    expect(view.queryByRole('button', { name: '重试当前阶段' })).toBeNull();
    fireEvent.click(view.getByRole('button', { name: '重新开始训练' }));
    expect(handlers.onRestart).toHaveBeenCalledTimes(1);
    expect(handlers.onRetry).not.toHaveBeenCalled();
    expect(handlers.onRunNextStep).not.toHaveBeenCalled();
  });
});
