/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import CalculationStatus, { formatTrainingProgressMessage } from './CalculationStatus';
import { formatTrainingErrorMessage } from './modelTrainingCopy';

describe('CalculationStatus', () => {
  afterEach(() => {
    cleanup();
    mock.clearAllMocks();
  });

  it('renders an animated model-specific training process while loading', () => {
    const view = render(
      <CalculationStatus
        isLoading={true}
        error={null}
        onRetry={mock(() => {})}
        modelType="lstm"
      />,
    );

    expect(view.getByTestId('training-progress-panel')).toBeDefined();
    expect(view.getByText('LSTM 模型训练中')).toBeDefined();
    expect(view.getByText('训练流程')).toBeDefined();
    expect(view.getByText('缩放、编码与构造序列')).toBeDefined();
    expect(view.getByText('动态轮数训练')).toBeDefined();
  });

  it('falls back to the ensemble training profile when only isEnsembleModel is provided', () => {
    const view = render(
      <CalculationStatus
        isLoading={true}
        error={null}
        onRetry={mock(() => {})}
        isEnsembleModel={true}
      />,
    );

    expect(view.getByText('融合模型训练中')).toBeDefined();
    expect(view.getByText('检查基础模型')).toBeDefined();
  });

  it('marks all training stages completed when realtime progress reaches 100%', () => {
    const view = render(
      <CalculationStatus
        isLoading={true}
        error={null}
        onRetry={mock(() => {})}
        modelType="ma"
        currentProgress={{
          type: 'progress',
          source: 'backend',
          message: '模型训练完成，正在返回结果',
          percent: 100,
        }}
      />,
    );

    expect(view.getByText(/实时 100%/)).toBeDefined();
    const stepStatuses = view.getAllByTestId('training-step-status');
    expect(stepStatuses.length).toBeGreaterThan(0);
    for (const status of stepStatuses) {
      expect(status.getAttribute('data-state')).toBe('completed');
    }
  });

  it('renders retryable errors and calls the retry handler', () => {
    const onRetry = mock(() => {});
    const view = render(
      <CalculationStatus
        isLoading={false}
        error="模型服务当前繁忙"
        onRetry={onRetry}
      />,
    );

    expect(view.getByText('计算失败')).toBeDefined();
    fireEvent.click(view.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('turns Python implementation logs into student-facing Chinese progress copy', () => {
    expect(formatTrainingProgressMessage(
      'Starting ARIMA train_and_evaluate: d=1, max_p=3, max_q=3',
    )).toBe('开始训练并评估 ARIMA 模型。');
    expect(formatTrainingProgressMessage(
      'Final selected order: (p=1, d=1, q=2)',
    )).toBe('已选择 ARIMA 阶数（p = 1，d = 1，q = 2）。');
    expect(formatTrainingProgressMessage(
      'Training dataset created: X shape=(12, 3, 4), Y shape=(12, 2)',
    )).toBe('训练序列构造完成：输入形状 (12, 3, 4)，目标形状 (12, 2)。');
    expect(formatTrainingProgressMessage(
      '[Stacking Phase 1] 生成扩展窗口 rolling-origin OOF 特征',
    )).toBe('【Stacking · 阶段 1】生成扩展窗口折外特征');
    expect(formatTrainingProgressMessage(
      'Round 1 candidate ma: residual RMSE=2.1000',
    )).toBe('第 1 轮候选模型 移动平均：残差 RMSE = 2.1000。');
    expect(formatTrainingProgressMessage(
      '✓ Selected lstm (residual RMSE: 1.9000)',
    )).toBe('✓ 已选择 LSTM（残差 RMSE = 1.9000）。');
    expect(formatTrainingProgressMessage(
      '✓ Model chain: ma → lstm',
    )).toBe('✓ 最终模型链：移动平均 → LSTM。');
    expect(formatTrainingProgressMessage(
      'Round 1 candidate private_model: residual RMSE=2.1000',
    )).toBe('第 1 轮候选模型 未识别的基础模型：残差 RMSE = 2.1000。');
    expect(formatTrainingProgressMessage(
      '✓ Model chain: 无提升（保留第 0 阶段基线）',
    )).toBe('✓ 最终模型链：无提升（保留第 0 阶段基线）。');
    expect(formatTrainingProgressMessage(
      'Unrecognized internal progress payload',
    )).toBe('模型训练正在推进。');
    expect(formatTrainingProgressMessage(
      '正在保存模型到 /srv/private/model-artifacts/lstm.h5',
    )).toBe('模型训练正在推进。');
  });

  it('localizes Python validation errors and hides unknown implementation details', () => {
    expect(formatTrainingErrorMessage(
      '[PYTHON_DATA] LSTM numeric columns contain missing, non-numeric, or non-finite values',
    )).toBe('LSTM 数值字段含空值、非数值或非有限值，请先修正数据。');
    expect(formatTrainingErrorMessage(
      '[PYTHON_VALIDATION] Training range must be at least as large as the moving average window.',
    )).toBe('训练区间长度不能小于移动平均窗口。');
    expect(formatTrainingErrorMessage(
      '[PYTHON_VALIDATION] Direct LSTM requires at least 4 training windows after look_back and horizon are applied (got 3).',
    )).toBe('当前训练区间和预测跨度无法构造至少 4 个 LSTM 监督窗口，请扩大训练区间或缩短预测跨度。');
    expect(formatTrainingErrorMessage(
      '[PYTHON_VALIDATION] Selected LSTM features are too complex for the available windows (minimum_parameters=88, budget=72); reduce features or expand the training range.',
    )).toBe('所选 LSTM 附加特征相对可用训练窗口过多，请减少附加特征或扩大训练区间。');
    expect(formatTrainingErrorMessage(
      'Unrecognized internal traceback summary',
    )).toBe('模型训练失败，请检查数据窗口和参数后重试。');
    expect(formatTrainingErrorMessage(
      '模型加载失败：/srv/private/model-artifacts/lstm.h5',
    )).toBe('模型产物无法读取或与当前版本不兼容，请重新训练。');
    expect(formatTrainingErrorMessage(
      '训练失败：ValueError at /srv/private/train.py:42',
    )).toBe('模型训练失败，请检查数据窗口和参数后重试。');
    expect(formatTrainingErrorMessage(
      '训练失败，请联系管理员并提供 request_id=abc123',
    )).toBe('模型训练失败，请检查数据窗口和参数后重试。');
    expect(formatTrainingErrorMessage(
      '训练失败，详情见 https://internal.example/run/42',
    )).toBe('模型训练失败，请检查数据窗口和参数后重试。');
  });
});
