/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import Results from './Results';

describe('Boosting training result explanation', () => {
  afterEach(() => cleanup());

  it('shows the refitted model chain and every stage coefficient', () => {
    const view = render(
      <Results
        data={{
          predictions: [{ date: '2024-01', actual: 100, predicted: 98 }],
          metrics: { rmse: 2, mae: 2, r2: 0.9 },
          model_chain: ['ma', 'lstm', 'ma'],
          stage_coefficients: [0.8, 0.25, 0.1],
          search_summary: {
            post_line_search_shrinkage: { enabled: false, factor: 1 },
          },
        }}
        isLoading={false}
        error={null}
        onRetry={mock(() => {})}
        guidedSession={null}
        onInitialize={mock(() => {})}
        onRunNextStep={mock(() => {})}
      />,
    );

    expect(view.getByText('第 0 阶段与最终残差提升模型链')).toBeDefined();
    expect(view.getByText('第 0 阶段：')).toBeDefined();
    expect(view.getByText('第 1 阶段：移动平均（MA）')).toBeDefined();
    expect(view.getByText('第 2 阶段：LSTM')).toBeDefined();
    expect(view.getByText('第 3 阶段：移动平均（MA）')).toBeDefined();
    expect(view.getByText('γ = 0.2500')).toBeDefined();
    expect(view.getByText(/线搜索之后不再乘额外收缩因子/)).toBeDefined();
    expect(view.container.textContent).toContain('历史外层选择评估回放');
    expect(view.container.textContent).toContain('不是模型选定后仍未使用的独立最终测试集');
  });

  it('does not expose unknown baseline or model identifiers', () => {
    const view = render(
      <Results
        data={{
          predictions: [{ date: '2024-01', actual: 100, predicted: 98 }],
          metrics: { rmse: 2, mae: 2, r2: 0.9 },
          baseline: { kind: 'private_baseline', label: 'private_baseline' },
          model_chain: ['private_model'],
          stage_coefficients: [0.8],
        }}
        isLoading={false}
        error={null}
        onRetry={mock(() => {})}
        guidedSession={null}
        onInitialize={mock(() => {})}
        onRunNextStep={mock(() => {})}
      />,
    );

    expect(view.getByText('未识别的第 0 阶段基线')).toBeDefined();
    expect(view.getByText('第 1 阶段：未识别的基础模型')).toBeDefined();
    expect(view.container.textContent).not.toContain('private_baseline');
    expect(view.container.textContent).not.toContain('private_model');
  });

  it('does not claim the no-shrinkage policy for invalid metadata', () => {
    const view = render(
      <Results
        data={{
          predictions: [{ date: '2024-01', actual: 100, predicted: 98 }],
          metrics: { rmse: 2, mae: 2, r2: 0.9 },
          model_chain: ['ma'],
          stage_coefficients: [0.8],
          search_summary: {
            post_line_search_shrinkage: {
              enabled: false,
              factor: 1,
              learning_rate: 0.1,
            },
          },
        }}
        isLoading={false}
        error={null}
        onRetry={mock(() => {})}
        guidedSession={null}
        onInitialize={mock(() => {})}
        onRunNextStep={mock(() => {})}
      />,
    );

    expect(view.container.textContent).not.toContain('线搜索之后不再乘额外收缩因子');
  });
});
