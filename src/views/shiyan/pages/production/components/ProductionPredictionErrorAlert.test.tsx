/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import type { SelectedBestModel } from '../../../store/experiment/types';
import { ProductionPredictionError } from '../../../services/modelLifecycle';
import ProductionPredictionErrorAlert from './ProductionPredictionErrorAlert';

const LocationDisplay = () => {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
};

const createError = (recoveryAction: 'retry' | 'retrain') => new ProductionPredictionError(
  recoveryAction === 'retrain' ? '模型产物已损坏' : '请求超时',
  {
    stage: recoveryAction === 'retrain' ? 'prepare' : 'predict',
    kind: recoveryAction === 'retrain' ? 'conflict' : 'timeout',
    code: recoveryAction === 'retrain' ? 'MODEL_ARTIFACT_INVALID' : 'CLIENT_TIMEOUT',
    recoveryAction,
    originalError: null,
  },
);

describe('ProductionPredictionErrorAlert', () => {
  afterEach(() => {
    cleanup();
    mock.clearAllMocks();
  });

  it('keeps retryable errors visible and calls the supplied retry action', () => {
    const onRetry = mock(() => {});
    const view = render(
      <MemoryRouter>
        <ProductionPredictionErrorAlert
          error={createError('retry')}
          selectedBestModel="ma"
          isRetrying={false}
          onRetry={onRetry}
        />
      </MemoryRouter>,
    );

    expect(view.getByRole('alert')).toBeDefined();
    expect(view.getByText('需求预测失败')).toBeDefined();
    fireEvent.click(view.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('does not render raw backend error details', () => {
    const error = new ProductionPredictionError(
      'HTTP 500 Internal Server Error: artifact_path=/srv/private/model.pkl request_id=abc123',
      {
        stage: 'predict',
        kind: 'unknown',
        recoveryAction: 'retry',
        originalError: null,
      },
    );
    const view = render(
      <MemoryRouter>
        <ProductionPredictionErrorAlert
          error={error}
          selectedBestModel="ma"
          isRetrying={false}
          onRetry={mock(() => {})}
        />
      </MemoryRouter>,
    );

    expect(view.getByText('生成需求预测失败，请稍后重试。')).toBeDefined();
    expect(view.container.textContent).not.toContain('/srv/private');
    expect(view.container.textContent).not.toContain('request_id');
    expect(view.container.textContent).not.toContain('Internal Server Error');
  });

  // modelLifecycle maps these two 409 codes to "press 重试 again", which is the
  // opposite of the generic "please wait" copy a per-kind message would give.
  // The alert must surface that distinction rather than collapse it.
  it.each([
    [
      'PRODUCTION_PREPARATION_STALE',
      '生产模型版本已更新，请再次点击“重试”重新生成需求预测。',
    ],
    [
      'PRODUCTION_PREPARATION_REQUIRED',
      '生产预测模型尚未准备好，请再次点击“重试”重新生成需求预测。',
    ],
  ])('keeps the %s recovery instruction visible', (code, message) => {
    const view = render(
      <MemoryRouter>
        <ProductionPredictionErrorAlert
          error={new ProductionPredictionError(message, {
            status: 409,
            stage: 'predict',
            kind: 'conflict',
            code,
            recoveryAction: 'retry',
            originalError: null,
          })}
          selectedBestModel="ma"
          isRetrying={false}
          onRetry={mock(() => {})}
        />
      </MemoryRouter>,
    );

    expect(view.getByText(message)).toBeDefined();
    expect(view.container.textContent).not.toContain('请稍后重试');
  });

  it('falls back when a Chinese message still carries implementation detail', () => {
    const view = render(
      <MemoryRouter>
        <ProductionPredictionErrorAlert
          error={new ProductionPredictionError(
            '生产预测失败。具体原因：无法读取 artifact_path=/srv/private/model.pkl',
            {
              status: 409,
              stage: 'predict',
              kind: 'conflict',
              recoveryAction: 'retry',
              originalError: null,
            },
          )}
          selectedBestModel="ma"
          isRetrying={false}
          onRetry={mock(() => {})}
        />
      </MemoryRouter>,
    );

    expect(
      view.getByText('当前模型已有训练或预测任务在执行，请稍后再次点击“重试”。'),
    ).toBeDefined();
    expect(view.container.textContent).not.toContain('artifact_path');
    expect(view.container.textContent).not.toContain('/srv/private');
  });

  it('routes every supported model to its executable retraining result step', async () => {
    const routes: Array<[SelectedBestModel, string]> = [
      ['ma', '/model/moving-average/results'],
      ['exp', '/model/exponential-smoothing/results'],
      ['arima', '/model/arima/autoparams'],
      ['lstm', '/model/lstm/results'],
      ['ensemble_weighted', '/model/weighted-ensemble/results'],
      ['ensemble_boosting', '/model/boosting-ensemble/results'],
      ['ensemble_stacking', '/model/stacking-ensemble/results'],
    ];

    for (const [selectedBestModel, expectedPath] of routes) {
      const view = render(
        <MemoryRouter initialEntries={['/production/steps']}>
          <ProductionPredictionErrorAlert
            error={createError('retrain')}
            selectedBestModel={selectedBestModel}
            isRetrying={false}
            onRetry={mock(() => {})}
          />
          <LocationDisplay />
        </MemoryRouter>,
      );

      fireEvent.click(view.getByRole('button', { name: '返回对应模型重新训练' }));
      await waitFor(() => expect(view.getByTestId('location').textContent).toBe(expectedPath));
      view.unmount();
    }
  });

  it('uses the backend model type when an ensemble dependency needs retraining', async () => {
    const error = new ProductionPredictionError(
      'MA 模型缺少可验证的训练版本，请重新训练该模型',
      {
        status: 400,
        stage: 'prepare',
        kind: 'invalid',
        code: 'MODEL_TRAINING_RUN_REQUIRED',
        retrainModelType: 'ma',
        recoveryAction: 'retrain',
        originalError: null,
      },
    );
    const view = render(
      <MemoryRouter initialEntries={['/production/steps']}>
        <ProductionPredictionErrorAlert
          error={error}
          selectedBestModel="ensemble_weighted"
          isRetrying={false}
          onRetry={mock(() => {})}
        />
        <LocationDisplay />
      </MemoryRouter>,
    );

    expect(view.queryByRole('button', { name: '重试' })).toBeNull();
    fireEvent.click(view.getByRole('button', { name: '返回对应模型重新训练' }));
    await waitFor(() => {
      expect(view.getByTestId('location').textContent).toBe('/model/moving-average/results');
    });
  });
});
