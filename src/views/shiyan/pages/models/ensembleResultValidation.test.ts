/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import { assertValidEnsembleResult } from './ensembleResultValidation';

const metrics = { rmse: 2, mae: 1.5, r2: 0.8 };

describe('ensemble result runtime validation', () => {
  it('accepts normalized weighted-average members and weights', () => {
    expect(() => assertValidEnsembleResult('weighted', {
      metrics,
      model_names: ['ma', 'lstm'],
      weights: [0.6, 0.4],
    }, ['ma', 'lstm'])).not.toThrow();
  });

  it('rejects weighted member, length, finite-value and sum violations', () => {
    expect(() => assertValidEnsembleResult('weighted', {
      metrics,
      model_names: ['ma', 'ma'],
      weights: [0.5, 0.5],
    }, ['ma', 'lstm'])).toThrow('不能包含重复');
    expect(() => assertValidEnsembleResult('weighted', {
      metrics,
      model_names: ['ma', 'lstm'],
      weights: [1],
    }, ['ma', 'lstm'])).toThrow('数量必须与');
    expect(() => assertValidEnsembleResult('weighted', {
      metrics,
      model_names: ['ma', 'lstm'],
      weights: [Number.NaN, 1],
    }, ['ma', 'lstm'])).toThrow('有限数字');
    expect(() => assertValidEnsembleResult('weighted', {
      metrics,
      model_names: ['ma', 'lstm'],
      weights: [-0.1, 1.1],
    }, ['ma', 'lstm'])).toThrow('不能为负');
    expect(() => assertValidEnsembleResult('weighted', {
      metrics,
      model_names: ['ma', 'lstm'],
      weights: [0.2, 0.2],
    }, ['ma', 'lstm'])).toThrow('之和必须为 1');
  });

  it('validates Stacking members, non-negative finite coefficients and diagnostics', () => {
    expect(() => assertValidEnsembleResult('stacking', {
      metrics,
      meta_model: {
        model_names: ['ma', 'lstm'],
        coefficients: [0.2, 0.9],
        coefficient_sum: 1.1,
        residual_norm: 2,
        oof_fold_count: 3,
        oof_row_count: 8,
      },
    }, ['ma', 'lstm'])).not.toThrow();

    expect(() => assertValidEnsembleResult('stacking', {
      metrics,
      meta_model: {
        model_names: ['ma', 'private_model'],
        coefficients: [0.2, 0.9],
      },
    }, ['ma', 'lstm'])).toThrow('未识别');
    expect(() => assertValidEnsembleResult('stacking', {
      metrics,
      meta_model: {
        model_names: ['ma', 'lstm'],
        coefficients: [0.2, -0.1],
      },
    }, ['ma', 'lstm'])).toThrow('不能为负');
    expect(() => assertValidEnsembleResult('stacking', {
      metrics,
      meta_model: {
        model_names: ['ma', 'lstm'],
        coefficients: [0.2, 0.9],
        coefficient_sum: 1,
      },
    }, ['ma', 'lstm'])).toThrow('系数和');
  });

  it('accepts a baseline-only Boosting result and legitimate repeated stages', () => {
    expect(() => assertValidEnsembleResult('boosting', {
      metrics,
      model_names: [],
      stage_coefficients: [],
      baseline: { kind: 'naive', seasonal_period: null },
    }, ['ma', 'lstm'])).not.toThrow();
    expect(() => assertValidEnsembleResult('boosting', {
      metrics,
      model_names: ['ma', 'ma'],
      stage_coefficients: [0.4, 0.2],
      baseline: { kind: 'mean' },
    }, ['ma', 'lstm'])).not.toThrow();
  });

  it('rejects malformed Boosting stage chains and non-finite metrics', () => {
    expect(() => assertValidEnsembleResult('boosting', {
      metrics,
      model_names: ['arima'],
      stage_coefficients: [0.4],
    }, ['ma', 'lstm'])).toThrow('未选择');
    expect(() => assertValidEnsembleResult('boosting', {
      metrics,
      model_names: ['ma'],
      stage_coefficients: [0],
    }, ['ma', 'lstm'])).toThrow('正有限数字');
    expect(() => assertValidEnsembleResult('boosting', {
      metrics: { ...metrics, rmse: Number.POSITIVE_INFINITY },
      model_names: [],
      stage_coefficients: [],
    }, ['ma', 'lstm'])).toThrow('评估指标');
  });
});
