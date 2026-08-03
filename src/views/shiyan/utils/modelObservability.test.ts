/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import {
  buildStudentObservabilitySummary,
  sanitizeModelObservability,
  sanitizeModelObservabilityMap,
} from './modelObservability';

const observability = {
  training_regime: 'teaching_demo',
  training_metadata: {
    look_back: 12,
    units: 8,
    parameter_count: 512,
    parameter_budget: 1024,
    batch_size: 16,
    max_epochs: 100,
    epochs_ran: 24,
    windows: 36,
    validation_windows: 8,
    purge_windows: 6,
    feature_keys: ['促销', '渠道'],
    random_seed: 42,
    seed_runs: 3,
    artifact_path: '/home/alice/private/model.pkl',
    run_id: '12345678-1234-4123-8123-123456789abc',
    raw_losses: [1, 2, 3],
  },
  target_key: '销售数量',
  feature_keys: ['ignored-top-level-copy'],
  feature_types: {
    销售数量: 'numeric',
    促销: 'numeric',
    渠道: 'categorical',
  },
  normalization: 'zscore',
  forecast_horizon: 6,
  outer_interval_evaluation: {
    count: 8,
    observed_inclusion_rate: 0.75,
    mean_width: 4.2,
    mean_winkler_score: 6.3,
    residuals: [1, -2, 3],
  },
  uncertainty_evidence: {
    sources: ['empirical'],
    interval_kinds: ['empirical_residual_quantile'],
    coverage_claims: ['none'],
  },
  model_names: ['ma', 'lstm'],
  weights: [0.4, 0.6],
  artifact_path: '/tmp/private.pkl',
  experiment_id: 99,
  sha256: 'abcdefabcdefabcdefabcdefabcdefabcdef',
  stack: 'Traceback: private',
  prediction_points: [{ prediction: 100 }],
};

describe('model observability presentation contract', () => {
  it('builds a Chinese, student-safe whitelist summary', () => {
    const summary = buildStudentObservabilitySummary(observability);

    expect(summary).toContainEqual({ label: '训练模式', value: '教学演示模式' });
    expect(summary).toContainEqual({ label: '回看窗口', value: '12 期' });
    expect(summary).toContainEqual({ label: '预测目标字段', value: '销售数量' });
    expect(summary).toContainEqual({ label: '附加输入特征', value: '促销、渠道' });
    expect(summary).toContainEqual({ label: '输入字段类型', value: '销售数量（数值）、促销（数值）、渠道（类别）' });
    expect(summary).toContainEqual({ label: '数值缩放方式', value: 'Z 分数标准化' });
    expect(summary).toContainEqual({ label: '直接多步输出跨度', value: '6 期' });
    expect(summary).toContainEqual({ label: '网络参数量', value: '512 个（数据预算上限 1024 个）' });
    expect(summary).toContainEqual({ label: '训练轮数', value: '实际 24 轮；上限 100 轮' });
    expect(summary).toContainEqual({ label: '时间验证窗口', value: '验证 8 个；隔离 6 个' });
    expect(summary).toContainEqual({ label: '随机种子', value: '42' });
    expect(summary).toContainEqual({ label: '融合成员', value: '移动平均法、LSTM 模型' });
    expect(summary).toContainEqual({ label: '覆盖率声明', value: '不声明覆盖保证' });
    expect(JSON.stringify(summary)).not.toContain('/home/');
    expect(JSON.stringify(summary)).not.toContain('run_id');
  });

  it('keeps only approved bounded fields in the intermediate observability shape', () => {
    const sanitized = sanitizeModelObservability(observability);
    const json = JSON.stringify(sanitized);

    expect(sanitized).toMatchObject({
      training_regime: 'teaching_demo',
      training_metadata: {
        look_back: 12,
        feature_keys: ['促销', '渠道'],
        random_seed: 42,
      },
      target_key: '销售数量',
      feature_types: {
        销售数量: 'numeric',
        促销: 'numeric',
        渠道: 'categorical',
      },
      normalization: 'zscore',
      forecast_horizon: 6,
      model_names: ['ma', 'lstm'],
      weights: [0.4, 0.6],
    });
    for (const forbidden of [
      'artifact_path',
      '/home/',
      '/tmp/',
      'run_id',
      'experiment_id',
      'sha256',
      'Traceback',
      'prediction_points',
      'raw_losses',
      'residuals',
    ]) {
      expect(json).not.toContain(forbidden);
    }
  });

  it('keeps metadata for valid feature sets larger than the UI warning threshold', () => {
    const featureKeys = Array.from({ length: 64 }, (_, index) => `特征${index + 1}`);
    const featureTypes = Object.fromEntries([
      ['销售数量', 'numeric'],
      ...featureKeys.map((key) => [key, 'numeric']),
    ]);
    const sanitized = sanitizeModelObservability({
      target_key: '销售数量',
      feature_keys: featureKeys,
      feature_types: featureTypes,
      training_metadata: { feature_keys: featureKeys },
    });

    expect(sanitized.feature_keys).toEqual(featureKeys);
    expect(sanitized.feature_types).toEqual(featureTypes);
    expect((sanitized.training_metadata as Record<string, unknown>).feature_keys).toEqual(featureKeys);
  });

  it('drops unknown model keys and unsafe arbitrary text by default', () => {
    expect(sanitizeModelObservabilityMap({
      lstm: observability,
      private_model: { method_name: 'secret' },
    })).not.toHaveProperty('private_model');
    expect(sanitizeModelObservability({
      method_name: '/home/alice/model.pkl',
    })).toEqual({});
    expect(sanitizeModelObservabilityMap(null)).toEqual({});
    expect(sanitizeModelObservabilityMap([])).toEqual({});
    expect(sanitizeModelObservabilityMap('invalid')).toEqual({});
  });

  it('rejects field metadata that could corrupt the exported Markdown audit table', () => {
    const sanitized = sanitizeModelObservability({
      target_key: '销售|数量',
      feature_keys: ['正常字段', '[外链](https://example.test)'],
      training_metadata: {
        feature_keys: ['<script>'],
      },
      feature_types: {
        正常字段: 'numeric',
        '恶意|字段': 'categorical',
      },
    });

    expect(sanitized).not.toHaveProperty('target_key');
    expect(sanitized).not.toHaveProperty('feature_keys');
    expect(sanitized).not.toHaveProperty('feature_types');
    expect(sanitized).not.toHaveProperty('training_metadata');
  });

  // These fields were sanitized and then dropped: the backend paid to persist
  // them and the whitelist paid to clean them, but nothing rendered them.
  it('renders the diagnostics that explain how each ensemble reached its result', () => {
    const labelled = (items: { label: string; value: string }[]) =>
      Object.fromEntries(items.map(({ label, value }) => [label, value]));

    const boosting = labelled(buildStudentObservabilitySummary({
      baseline: { kind: 'seasonal_naive', label: '同季延续基线', seasonal_period: 12 },
      post_line_search_shrinkage: { enabled: false, factor: 1 },
    }));
    expect(boosting['第 0 阶段基线']).toBe('同季延续基线（周期 12）');
    expect(boosting['线搜索后额外收缩']).toBe('未使用；每个阶段完整应用非负线搜索得到的系数 γ');

    const weighted = labelled(buildStudentObservabilitySummary({
      weight_diagnostics: {
        reliability: 0.625,
        equal_weight_rmse: 12.5,
        selected_weight_rmse: 11.25,
        best_member: { model_name: 'arima', rmse: 10.5 },
      },
    }));
    expect(weighted['样本可靠度收缩系数']).toBe('0.6250');
    expect(weighted['选择段 RMSE（所选权重 / 等权）']).toBe('11.2500 / 12.5000');
    expect(weighted['选择段最优单成员']).toBe('ARIMA 模型（RMSE 10.5000）');

    const weightedCoefficients = labelled(buildStudentObservabilitySummary({
      model_names: ['ma', 'lstm'],
      weights: [0.4, 0.6],
    }));
    expect(weightedCoefficients['加权平均权重（按成员顺序）']).toBe('0.4000、0.6000');

    const boostingCoefficients = labelled(buildStudentObservabilitySummary({
      model_names: ['ma', 'lstm'],
      stage_coefficients: [0.8, 0.25],
    }));
    expect(boostingCoefficients['Boosting 阶段系数 γ（按模型链顺序）']).toBe('0.8000、0.2500');

    const stacking = labelled(buildStudentObservabilitySummary({
      meta_model: {
        oof_row_count: 6,
        recommended_min_oof_rows: 20,
        teaching_demo: true,
        condition_number: 1.5e7,
        max_abs_member_correlation: 0.9987,
        regularized: true,
      },
    }));
    expect(stacking['折外预测样本数']).toBe('6 行（建议至少 20 行）');
    expect(stacking['元模型样本充分性']).toContain('教学演示');
    expect(stacking['成员矩阵条件数']).toBe('1.50e+7');
    expect(stacking['成员预测最大相关系数']).toBe('0.9987');
    expect(stacking['元模型求解方式']).toContain('岭式稳定项');

    const stackingCoefficients = labelled(buildStudentObservabilitySummary({
      meta_model: {
        model_names: ['ma', 'lstm'],
        coefficients: [0.7, 0.45],
        coefficient_sum: 1.15,
      },
    }));
    expect(stackingCoefficients['Stacking NNLS 系数 β（按成员顺序）']).toBe('0.7000、0.4500');
    expect(stackingCoefficients['Stacking 系数和']).toBe('1.1500');
    expect(stackingCoefficients['Stacking 系数含义']).toContain('不强制归一化');

    const arima = labelled(buildStudentObservabilitySummary({
      best_order: { p: 1, d: 1, q: 2 },
      search_summary: {
        model_spec: { with_intercept: true, trend: 'c' },
      },
      diagnostics: { ljung_box_lag: 8, ljung_box_pvalue: 0.4231, residual_white_noise: true },
    }));
    expect(arima['ARIMA 截距/差分常数项']).toContain('原序列线性漂移');
    expect(arima['ARIMA 趋势设定']).toBe('常数项');
    expect(arima['Ljung–Box p 值']).toBe('0.4231（滞后 8 阶）');
    expect(arima['残差自相关检查']).toBe('未检出显著自相关');

    const correlated = labelled(buildStudentObservabilitySummary({
      diagnostics: { ljung_box_pvalue: 0.001, residual_white_noise: false },
    }));
    expect(correlated['残差自相关检查']).toContain('检出显著自相关');
  });

  it('keeps only a bounded ARIMA intercept/trend specification', () => {
    expect(sanitizeModelObservability({
      search_summary: {
        model_spec: { with_intercept: false, trend: null, private_path: '/tmp/model.pkl' },
      },
    })).toMatchObject({
      search_summary: {
        model_spec: { with_intercept: false, trend: null },
      },
    });
    expect(sanitizeModelObservability({
      search_summary: {
        model_spec: { with_intercept: true, trend: 'custom-or-unsafe' },
      },
    })).toEqual({});
  });

  it('accepts only the declared no-shrinkage policy and supports its nested result shape', () => {
    expect(sanitizeModelObservability({
      search_summary: {
        algorithm: 'residual_boosting',
        post_line_search_shrinkage: { enabled: false, factor: 1 },
      },
    })).toMatchObject({
      post_line_search_shrinkage: { enabled: false, factor: 1 },
      search_summary: {
        post_line_search_shrinkage: { enabled: false, factor: 1 },
      },
    });

    for (const invalid of [
      { enabled: true, factor: 1 },
      { enabled: false, factor: 0.1 },
      { enabled: 'false', factor: 1 },
      { enabled: false, factor: Number.NaN },
      { enabled: false, factor: 1, learning_rate: 0.1 },
    ]) {
      const sanitized = sanitizeModelObservability({
        post_line_search_shrinkage: invalid,
      });
      expect(sanitized).not.toHaveProperty('post_line_search_shrinkage');
      expect(buildStudentObservabilitySummary(sanitized)).not.toContainEqual({
        label: '线搜索后额外收缩',
        value: expect.anything(),
      });
    }

    const conflicting = sanitizeModelObservability({
      post_line_search_shrinkage: { enabled: false, factor: 1 },
      search_summary: {
        algorithm: 'residual_boosting',
        post_line_search_shrinkage: { enabled: true, factor: 1 },
      },
    });
    expect(conflicting).not.toHaveProperty('post_line_search_shrinkage');
    expect(conflicting.search_summary).not.toHaveProperty('post_line_search_shrinkage');
  });
});
