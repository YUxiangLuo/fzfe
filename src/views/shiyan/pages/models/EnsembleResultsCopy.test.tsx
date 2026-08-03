/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import StackingIntro from './StackingEnsemble/Intro';
import WeightedResults from './WeightedEnsemble/Results';
import WeightedIntro from './WeightedEnsemble/Intro';
import WeightedPredictionComparison from './WeightedEnsemble/PredictionComparison';
import StackingResults from './StackingEnsemble/Results';

const commonProps = {
  isLoading: false,
  error: null,
  onRetry: mock(() => {}),
  guidedSession: null,
  onInitialize: mock(() => {}),
  onRunNextStep: mock(() => {}),
};

describe('ensemble result copy', () => {
  afterEach(() => {
    cleanup();
    mock.clearAllMocks();
  });

  it('uses a safe label for unknown weighted-average member identifiers', () => {
    const view = render(
      <WeightedResults
        {...commonProps}
        data={{
          weights: [1],
          model_names: ['private_model'],
          weight_diagnostics: {
            best_member: { model_name: 'private_model', rmse: 2.5 },
          },
        }}
      />,
    );

    fireEvent.click(view.getByRole('button', { name: '表格' }));
    expect(view.getAllByText('未识别的基础模型').length).toBeGreaterThan(0);
    expect(view.container.textContent).not.toContain('private_model');
  });

  it('uses a safe label for unknown stacking member identifiers', () => {
    const view = render(
      <StackingResults
        {...commonProps}
        data={{
          predictions: [{ date: '2024-01', actual: 100, predicted: 98 }],
          metrics: { rmse: 2, mae: 2, r2: 0.9 },
          meta_model: {
            model_names: ['private_model'],
            coefficients: [0.75],
          },
        }}
      />,
    );

    expect(view.getByText('未识别的基础模型')).toBeDefined();
    expect(view.container.textContent).not.toContain('private_model');
    expect(view.container.textContent).toContain('不是特征重要性或因果贡献');
    expect(view.container.textContent).toContain('历史外层选择评估回放');
    expect(view.container.textContent).toContain('不是模型选定后仍未使用的独立最终测试集');
  });

  it('identifies weighted historical predictions as outer-selection replay data', () => {
    const view = render(
      <WeightedPredictionComparison
        data={{ predictions: [{ date: '2024-01', actual: 100, predicted: 98 }] }}
      />,
    );

    expect(view.container.textContent).toContain('历史外层选择评估回放');
    expect(view.container.textContent).toContain('也不是未来 6 期生产预测');
  });

  it('distinguishes Stacking OOF training inputs from new-point inference inputs', () => {
    const view = render(<StackingIntro />);

    expect(view.getByText('训练与推断使用不同的预测矩阵')).toBeDefined();
    expect(view.container.textContent).toContain('ZOOF 是元模型训练段上的时间顺序折外预测矩阵');
    expect(view.container.textContent).toContain('z* 是各成员对同一个新时点给出的预测向量');
    expect(view.container.textContent).toContain('不会把训练矩阵 ZOOF 当作新样本输入');
  });

  it('limits the weighted-average simplicity claim to its combination rule', () => {
    const view = render(<WeightedIntro />);

    expect(view.container.textContent).toContain('组合规则直观');
    expect(view.container.textContent).toContain('包含 LSTM 时计算开销并不低');
    expect(view.container.textContent).not.toContain('简单易实现');
  });
});
