/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import PredictionResultsTable, {
  formatIntervalEvidenceLabel,
  formatPredictionAccuracy,
  formatPredictionInterval,
  getPredictionAccuracyClassName,
  summarizeIntervalEvaluation,
} from './PredictionResultsTable';

describe('prediction accuracy presentation', () => {
  afterEach(() => cleanup());

  it('marks zero actual values as undefined instead of reporting a percentage', () => {
    expect(formatPredictionAccuracy(0, 0)).toBe('不适用');
    expect(formatPredictionAccuracy(0, 10)).toBe('不适用');
    expect(getPredictionAccuracyClassName(0, 10)).toBe('bg-gray-100 text-gray-600');
  });

  it('keeps percentage formatting for non-zero actual values', () => {
    expect(formatPredictionAccuracy(100, 90)).toBe('90.00%');
    expect(getPredictionAccuracyClassName(100, 90)).toContain('bg-green-50');
  });

  it('shows only complete stored intervals and never fabricates one from standard deviation', () => {
    expect(formatPredictionInterval({
      date: '2024-01',
      actual: 100,
      predicted: 98,
      stdDev: 4,
      intervalLower: 80,
      intervalUpper: 110,
      intervalLevel: 0.95,
      intervalKind: 'empirical_residual_quantile',
      coverageClaim: 'none',
    })).toBe('[80.00, 110.00]');

    const missingInterval = {
      date: '2024-01',
      actual: 100,
      predicted: 98,
      stdDev: 4,
      uncertaintySource: 'empirical' as const,
    };
    expect(formatPredictionInterval(missingInterval)).toBe('未提供');
    expect(formatIntervalEvidenceLabel(missingInterval)).toBe('未提供可审计预测区间');

    expect(formatPredictionInterval({
      date: '2024-01',
      actual: 100,
      predicted: null,
    })).toBe('未提供');
  });

  it('labels model, empirical, and fallback ranges by their evidence semantics', () => {
    expect(formatIntervalEvidenceLabel({
      date: '2024-01',
      actual: 100,
      predicted: 98,
      uncertaintySource: 'model',
      intervalLower: 90,
      intervalUpper: 106,
      intervalLevel: 0.95,
      intervalKind: 'model_prediction_interval',
      coverageClaim: 'model_nominal',
    })).toContain('模型给出的名义 95%');
    expect(formatIntervalEvidenceLabel({
      date: '2024-01',
      actual: 100,
      predicted: 98,
      uncertaintySource: 'empirical',
      intervalLower: 90,
      intervalUpper: 106,
      intervalLevel: 0.95,
      intervalKind: 'empirical_residual_quantile',
      coverageClaim: 'none',
    })).toContain('经验残差分位范围（无覆盖保证）');
    expect(formatIntervalEvidenceLabel({
      date: '2024-01',
      actual: 100,
      predicted: 98,
      uncertaintySource: 'fallback',
      intervalLower: 90,
      intervalUpper: 106,
      intervalLevel: 0.95,
      intervalKind: 'fallback_normal_approximation',
      coverageClaim: 'none',
    })).toContain('正态系数构造的回退范围（无覆盖保证）');
  });

  it('calculates observed inclusion, width, and Winkler score without claiming coverage', () => {
    const summary = summarizeIntervalEvaluation([
      {
        date: '2024-01',
        actual: 10,
        predicted: 10,
        intervalLower: 8,
        intervalUpper: 12,
        intervalLevel: 0.95,
        intervalKind: 'empirical_residual_quantile',
        coverageClaim: 'none',
      },
      {
        date: '2024-02',
        actual: 15,
        predicted: 11,
        intervalLower: 10,
        intervalUpper: 12,
        intervalLevel: 0.95,
        intervalKind: 'empirical_residual_quantile',
        coverageClaim: 'none',
      },
    ]);
    expect(summary).toMatchObject({
      count: 2,
      includedCount: 1,
      observedInclusionRate: 0.5,
      meanWidth: 3,
      hasNominalCoverageClaim: false,
    });
    expect(summary?.meanWinklerScore).toBeCloseTo(63);
  });

  it('does not publish a partial interval summary', () => {
    expect(summarizeIntervalEvaluation([
      {
        date: '2024-01',
        actual: 10,
        predicted: 10,
        intervalLower: 8,
        intervalUpper: 12,
        intervalLevel: 0.95,
        intervalKind: 'empirical_residual_quantile',
        coverageClaim: 'none',
      },
      {
        date: '2024-02',
        actual: 12,
        predicted: 11,
      },
    ])).toBeNull();
  });

  it('uses unambiguous display-band boundaries and Chinese missing-value copy', () => {
    const view = render(
      <PredictionResultsTable
        title="预测结果"
        predictions={[{
          date: '2024-01',
          actual: 100,
          predicted: null,
          stdDev: 2,
        }]}
      />,
    );

    expect(view.getByText('70% ≤ 换算值 < 85%')).toBeDefined();
    expect(view.getByText('60% ≤ 换算值 < 70%')).toBeDefined();
    expect(view.getAllByText('未提供').length).toBeGreaterThanOrEqual(3);
    expect(view.getByText(/ARIMA 展示基于模型分布假设的名义 95% 预测区间/)).toBeDefined();
    expect(view.getByText('单点相对误差换算值（100% − APE）')).toBeDefined();
    expect(view.container.textContent).not.toContain('单点相对准确度');
    expect(view.container.textContent).not.toContain('N/A');
    expect(view.container.textContent).not.toContain('ARIMA 行');
  });

  it('makes the prediction table horizontal scroll region keyboard reachable', () => {
    const view = render(
      <PredictionResultsTable
        title="Stacking 融合 - 计算结果"
        predictions={[{
          date: '2024-01',
          actual: 100,
          predicted: 98,
        }]}
      />,
    );

    expect(
      view.getByRole('region', { name: 'Stacking 融合 - 计算结果横向滚动区域' })
        .getAttribute('tabindex'),
    ).toBe('0');
  });

  it('shows calibration count, mean error, and P99 as diagnostics', () => {
    const view = render(
      <PredictionResultsTable
        title="预测结果"
        predictions={[{
          date: '2024-01',
          actual: 100,
          predicted: 98,
          stdDev: 4,
          intervalLower: 90,
          intervalUpper: 107,
          intervalLevel: 0.95,
          intervalKind: 'empirical_residual_quantile',
          coverageClaim: 'none',
          uncertaintySource: 'empirical',
          calibrationSource: 'internal_validation',
          calibrationCount: 4,
          calibrationMeanError: 1.25,
          upperErrorP99: 8.5,
        }]}
      />,
    );

    expect(view.getByText('校准样本：n = 4')).toBeDefined();
    expect(view.getByText('平均残差（实际值 − 预测值）：1.25')).toBeDefined();
    expect(view.getByText('单侧 P99 压力偏移：8.50（诊断）')).toBeDefined();
    expect(view.getByText(/经验残差分位范围（无覆盖保证）/)).toBeDefined();
  });

  it('labels ARIMA outer-assessment counts as bias diagnostics rather than interval calibration', () => {
    const view = render(
      <PredictionResultsTable
        title="ARIMA 预测结果"
        predictions={[{
          date: '2024-01',
          actual: 100,
          predicted: 98,
          stdDev: 4,
          intervalLower: 90,
          intervalUpper: 107,
          intervalLevel: 0.95,
          intervalKind: 'model_prediction_interval',
          coverageClaim: 'model_nominal',
          uncertaintySource: 'model',
          calibrationSource: 'arima_forecast_distribution',
          calibrationCount: 6,
          calibrationMeanError: 1.25,
          biasDiagnosticSource: 'outer_selection_assessment',
        }]}
      />,
    );

    expect(view.getByText('偏差诊断样本：n = 6')).toBeDefined();
    expect(view.queryByText('校准样本：n = 6')).toBeNull();
  });
});
