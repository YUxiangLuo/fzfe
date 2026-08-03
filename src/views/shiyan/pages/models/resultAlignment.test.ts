/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import {
  alignPredictionRows,
  parseArimaOrder,
  parseArimaSearchMetadata,
  parseModelMetrics,
} from './resultAlignment';

const predictionPoint = (prediction: number, overrides: Record<string, unknown> = {}) => ({
  prediction,
  std_dev: 4,
  uncertainty_source: 'empirical',
  interval_lower: prediction - 8,
  interval_upper: prediction + 8,
  interval_level: 0.95,
  interval_kind: 'empirical_residual_quantile',
  coverage_claim: 'none',
  ...overrides,
});

describe('alignPredictionRows', () => {
  it('uses backend months when all arrays are aligned', () => {
    const rows = alignPredictionRows({
      actualValues: [100, 120],
      predictedValues: [98, 123],
      backendMonths: ['2024-01', '2024-02'],
      fallbackMonths: ['fallback-1', 'fallback-2'],
    });

    expect(rows).toEqual([
      { date: '2024-01', actual: 100, predicted: 98 },
      { date: '2024-02', actual: 120, predicted: 123 },
    ]);
  });

  it('rejects an invalid point instead of silently dropping it', () => {
    expect(() => alignPredictionRows({
      actualValues: [100, null, 130],
      predictedValues: [98, 110, 128],
      backendMonths: ['2024-01', '2024-02', '2024-03'],
      fallbackMonths: ['fallback-1', 'fallback-2', 'fallback-3'],
    })).toThrow('实际值第 2 项必须是有限数字');
  });

  it('falls back to local months when backend months are missing or mismatched', () => {
    const rows = alignPredictionRows({
      actualValues: [100, 120],
      predictedValues: [98, 123],
      backendMonths: ['2024-01'],
      fallbackMonths: ['fallback-1', 'fallback-2'],
    });

    expect(rows).toEqual([
      { date: 'fallback-1', actual: 100, predicted: 98 },
      { date: 'fallback-2', actual: 120, predicted: 123 },
    ]);
  });

  it('does not truncate rows when fallback months are shorter', () => {
    const rows = alignPredictionRows({
      actualValues: [100, 120],
      predictedValues: [98, 123],
      backendMonths: [],
      fallbackMonths: ['fallback-1'],
    });

    expect(rows).toEqual([
      { date: 'fallback-1', actual: 100, predicted: 98 },
      { date: '评估点2', actual: 120, predicted: 123 },
    ]);
  });

  it('rejects empty or differently sized value arrays', () => {
    expect(() => alignPredictionRows({
      actualValues: [],
      predictedValues: [],
      backendMonths: [],
      fallbackMonths: [],
    })).toThrow('实际值必须是非空数组');

    expect(() => alignPredictionRows({
      actualValues: [100, 120],
      predictedValues: [98],
      backendMonths: [],
      fallbackMonths: [],
    })).toThrow('实际值与预测值数量不一致');
  });

  it('preserves validated uncertainty metadata and prediction intervals', () => {
    const rows = alignPredictionRows({
      actualValues: [100],
      predictedValues: [98],
      predictionPoints: [{
        prediction: 98,
        std_dev: 4,
        uncertainty_source: 'empirical',
        calibration_source: 'internal_validation',
        interval_lower: 90.16,
        interval_upper: 105.84,
        interval_level: 0.95,
        interval_kind: 'normal_approximation',
        coverage_claim: 'none',
        upper_error_p99: 9.3,
        calibration_mean_error: 1.5,
        calibration_count: 12,
        bias_diagnostic_source: 'internal_validation',
      }],
      backendMonths: ['2024-01'],
      fallbackMonths: [],
    });

    expect(rows[0]).toMatchObject({
      stdDev: 4,
      uncertaintySource: 'empirical',
      calibrationSource: 'internal_validation',
      intervalLower: 90.16,
      intervalUpper: 105.84,
      intervalLevel: 0.95,
      intervalKind: 'normal_approximation',
      coverageClaim: 'none',
      upperErrorP99: 9.3,
      calibrationMeanError: 1.5,
      calibrationCount: 12,
      biasDiagnosticSource: 'internal_validation',
    });
  });

  it('rejects malformed or misaligned uncertainty metadata', () => {
    expect(() => alignPredictionRows({
      actualValues: [100],
      predictedValues: [98],
      predictionPoints: [predictionPoint(97)],
      backendMonths: ['2024-01'],
      fallbackMonths: [],
    })).toThrow('预测值与带不确定性的预测点第 1 项不一致');

    expect(() => alignPredictionRows({
      actualValues: [100],
      predictedValues: [98],
      predictionPoints: [predictionPoint(98, { std_dev: -1 })],
      backendMonths: ['2024-01'],
      fallbackMonths: [],
    })).toThrow('标准差必须是非负有限数字');

    expect(() => alignPredictionRows({
      actualValues: [100],
      predictedValues: [98],
      predictionPoints: [predictionPoint(98, {
        calibration_mean_error: 1.2,
        calibration_count: null,
      })],
      backendMonths: ['2024-01'],
      fallbackMonths: [],
    })).toThrow('校准偏差与样本数必须同时有效或同时为空');

    expect(() => alignPredictionRows({
      actualValues: [100, 120],
      predictedValues: [98, 118],
      predictionPoints: [
        predictionPoint(98),
        {
          prediction: 118,
          std_dev: 4,
          uncertainty_source: 'empirical',
        },
      ],
      backendMonths: ['2024-01', '2024-02'],
      fallbackMonths: [],
    })).toThrow('预测点第 2 项的预测区间无效');
  });
});

describe('model result metadata validation', () => {
  it('accepts finite metrics and non-negative integer ARIMA orders', () => {
    expect(parseModelMetrics({ rmse: 1.2, mae: 0.8, r2: -0.1 })).toEqual({
      rmse: 1.2,
      mae: 0.8,
      r2: -0.1,
    });
    expect(parseArimaOrder({ p: 1, d: 1, q: 2 })).toEqual({ p: 1, d: 1, q: 2 });
  });

  it('rejects malformed metrics and ARIMA orders', () => {
    expect(() => parseModelMetrics({ rmse: Number.NaN, mae: 0.8, r2: 0.5 }))
      .toThrow('模型评估指标格式无效');
    expect(() => parseArimaOrder({ p: 1.5, d: 1, q: 2 }))
      .toThrow('ARIMA 阶数必须是非负整数');
  });

  it('preserves optional ARIMA specification and deterministic-boundary metadata', () => {
    expect(parseArimaSearchMetadata({
      model_spec: { with_intercept: true, trend: 't' },
      convergence_boundary_case: true,
    }, {})).toEqual({
      modelSpec: { withIntercept: true, trend: 't' },
      convergenceBoundaryCase: true,
    });

    expect(parseArimaSearchMetadata({}, { convergence_boundary_case: true }))
      .toEqual({ convergenceBoundaryCase: true });
    expect(parseArimaSearchMetadata({
      model_spec: { with_intercept: 'yes', trend: null },
    }, {})).toEqual({ convergenceBoundaryCase: false });
  });
});
