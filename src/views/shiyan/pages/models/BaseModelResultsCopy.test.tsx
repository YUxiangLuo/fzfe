/// <reference lib="dom" />
/// <reference types="bun-types" />

import _React from 'react';
import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import ArimaResults from './ARIMA/AutoParams';
import ExponentialSmoothingResults from './ExponentialSmoothing/Results';
import LstmResults from './LSTM/Results';
import MovingAverageResults from './MovingAverage/Results';

const commonProps = {
  guidedSession: null,
  isLoading: false,
  error: null,
  onRetry: () => {},
};

const prediction = { date: '2024-01', actual: 100, predicted: 98 };
const metrics = { rmse: 2, mae: 2, r2: 0.9 };

const expectOuterSelectionNote = (text: string | null) => {
  expect(text).toContain('历史外层选择评估回放');
  expect(text).toContain('不是模型选定后仍未使用的独立最终测试集');
  expect(text).toContain('也不是未来 6 期生产预测');
};

describe('base-model result copy', () => {
  afterEach(cleanup);

  it('identifies MA historical predictions as outer-selection replay data', () => {
    const view = render(
      <MovingAverageResults
        {...commonProps}
        data={{ predictions: [prediction], metrics }}
      />,
    );

    expectOuterSelectionNote(view.container.textContent);
  });

  it('identifies ES historical predictions as outer-selection replay data', () => {
    const view = render(
      <ExponentialSmoothingResults
        {...commonProps}
        data={{ predictions: [prediction], metrics }}
      />,
    );

    expectOuterSelectionNote(view.container.textContent);
  });

  it('identifies ARIMA historical predictions as outer-selection replay data', () => {
    const view = render(
      <ArimaResults
        {...commonProps}
        view="results"
        data={{
          predictions: [prediction],
          metrics,
          order: { p: 1, d: 1, q: 0 },
        }}
        onShowInformationCriteriaInfo={() => {}}
      />,
    );

    expectOuterSelectionNote(view.container.textContent);
  });

  it('does not call a high-order differenced constant a linear drift', () => {
    const view = render(
      <ArimaResults
        {...commonProps}
        view="params"
        data={{
          predictions: [prediction],
          metrics,
          order: { p: 1, d: 2, q: 0 },
          modelSpec: { withIntercept: true, trend: 'c' },
        }}
        onShowInformationCriteriaInfo={() => {}}
      />,
    );

    expect(view.container.textContent).toContain('高阶差分时不能简单解释为线性漂移');
    expect(view.container.textContent).not.toContain('差分模型中通常表现为漂移');
  });

  it('identifies LSTM historical predictions as outer-selection replay data', () => {
    const view = render(
      <LstmResults
        {...commonProps}
        data={{ predictions: [prediction], metrics }}
      />,
    );

    expectOuterSelectionNote(view.container.textContent);
  });
});
