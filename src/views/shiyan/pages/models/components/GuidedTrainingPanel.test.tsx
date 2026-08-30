/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import GuidedTrainingPanel from './GuidedTrainingPanel';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';

const completedSession: GuidedTrainingSession = {
  session_id: 'guided-copy-1',
  experiment_id: 1,
  model_type: 'boosting',
  status: 'completed',
  current_step_id: null,
  next_step_id: null,
  steps: [{
    id: 'review_output',
    label: '复核教学输出',
    description: '展示全部关键输入、输出和判断依据。',
    actionLabel: '完成',
    status: 'completed',
    output: {
      aicc: 123.456,
      level: 88.5,
      mean_residual: -0.25,
      criterion: 'aicc',
      candidate_selection: {
        candidate_count: 3,
        selected_rank: 2,
        fallback_used: true,
        skipped_candidates: [{
          rank: 1,
          reason: 'did_not_converge_after_retry',
        }],
      },
      uses_validation: true,
      training_regime: 'standard',
      calibration_source: 'internal_validation',
      stop_reason: 'round_budget',
      model_chain: ['ma', 'es', 'arima', 'lstm', 'ma'],
      evaluate_indices: [991, 992],
      diagnostics: {
        ljung_box_lag: 4,
        warning: 'residual autocorrelation remains at the 5% level',
      },
      feature_types: {
        销售数量: 'numeric',
        促销类型: 'categorical',
      },
      normalization: 'minmax',
      weights: {
        ma: 0.6,
        lstm: 0.4,
      },
      saved_model: '/srv/private/model-artifacts/boosting.pkl',
      weight_diagnostics: {
        train_size: 20,
        weight_val_size: 5,
        minimum_relative_improvement: 0.01,
        relative_improvement: 0.04,
        winner: 'lstm',
      },
      split_plan: {
        selection_size: 5,
        calibration_available: false,
        calibration_strategy: 'fallback_no_post_selection_holdout',
      },
      baseline: {
        selected: 'seasonal_naive',
        selected_rmse: 12.34,
        candidates: {
          mean: { rmse: 14.2 },
          naive: { rmse: 13.1 },
          seasonal_naive: { rmse: 12.34 },
        },
      },
      uncertainty_summary: {
        method: 'rolling_origin_horizon_residual_quantiles',
        fallback_horizons: [],
        horizons: [{ std_dev: 1.23, source: 'empirical' }],
      },
    },
  }],
  step_outputs: {},
  result: null,
  error_message: null,
};

describe('GuidedTrainingPanel teaching output', () => {
  afterEach(() => cleanup());

  it('localizes approved protocol fields, arrays, and objects', () => {
    const view = render(
      <GuidedTrainingPanel
        title="分阶段训练"
        session={completedSession}
        isLoading={false}
        error={null}
      />,
    );

    expect(view.getAllByText('AICc')).toHaveLength(2);
    expect(view.getByText('估计初始水平 l₀')).toBeDefined();
    expect(view.getByText('88.5000')).toBeDefined();
    expect(view.getByText('标准训练模式')).toBeDefined();
    expect(view.getByText('内部时间验证段')).toBeDefined();
    expect(view.getByText('达到最大轮数')).toBeDefined();
    expect(view.getByText(/候选数量：3/)).toBeDefined();
    expect(view.getByText(/采用的候选排名：2/)).toBeDefined();
    expect(view.getByText(/提高迭代上限后仍未收敛/)).toBeDefined();
    expect(view.getByText(/移动平均（MA）、一次指数平滑（ES）、ARIMA、LSTM、移动平均（MA）/)).toBeDefined();
    expect(view.getByText(/胜出模型：LSTM/)).toBeDefined();
    expect(view.getByText(/残差诊断/)).toBeDefined();
    expect(view.getByText(/在 5% 显著性水平下仍检测到残差自相关/)).toBeDefined();
    expect(view.getByText(/销售数量：数值字段/)).toBeDefined();
    expect(view.getByText(/促销类型：类别字段/)).toBeDefined();
    expect(view.getByText('最小–最大缩放（0–1）')).toBeDefined();
    expect(view.getByText(/移动平均（MA）：0.6000/)).toBeDefined();
    expect(view.getByText(/LSTM：0.4000/)).toBeDefined();
    expect(view.getByText(/校准划分策略：样本不足，未形成选择后时间留出/)).toBeDefined();
    expect(view.getByText(/最小相对改善门槛：1%/)).toBeDefined();
    expect(view.getByText(/相对改善：4%/)).toBeDefined();
    expect(view.container.textContent).not.toContain('最小相对改善门槛：0.0100');
    expect(view.getByText(/选定基线类型：同季延续基线/)).toBeDefined();
    expect(view.container.textContent).toContain('训练均值候选');
    expect(view.container.textContent).toContain('上一期延续候选');
    expect(view.container.textContent).toContain('同季延续候选');
    expect(view.container.textContent).toContain('统一评估区间平均残差');
    expect(view.getByText(/使用回退的预测步：无/)).toBeDefined();
    expect(view.getByText('模型产物已保存')).toBeDefined();
    expect(view.container.textContent).not.toContain('evaluate_indices');
    expect(view.container.textContent).not.toContain('selection_size');
    expect(view.container.textContent).not.toContain('seasonal_naive');
    expect(view.container.textContent).not.toContain('naive：');
    expect(view.container.textContent).not.toContain('mean：');
    expect(view.container.textContent).not.toContain('horizons');
    expect(view.container.textContent).not.toContain('std_dev');
    expect(view.container.textContent).not.toContain('991');
    expect(view.container.textContent).not.toContain('/srv/private');
    expect(view.container.textContent).not.toContain('residual autocorrelation remains');
  });

  it('labels MAPE as unavailable when an actual value is zero or near zero', () => {
    const session: GuidedTrainingSession = {
      ...completedSession,
      steps: [{
        ...completedSession.steps[0]!,
        output: { metrics: { rmse: 0, mae: 0, mape: null, r2: 1 } },
      }],
    };

    const view = render(
      <GuidedTrainingPanel
        title="分阶段训练"
        session={session}
        isLoading={false}
        error={null}
      />,
    );

    expect(view.getByText(/MAPE：不适用（实际值包含 0 或接近 0）/)).toBeDefined();
    expect(view.container.textContent).not.toContain('MAPE：0');
  });

  it('drops unknown output keys, unknown enum values, and unsafe text values', () => {
    const session: GuidedTrainingSession = {
      ...completedSession,
      steps: [{
        ...completedSession.steps[0]!,
        output: {
          criterion: 'future_unknown_criterion',
          target_key: '/etc/secret.bin',
          diagnostics: {
            warning: 'https://internal.example/run/42',
            request_id: 'abc123',
          },
          mystery_payload: {
            model_file: 'tenantA/latest.bin',
          },
          saved_model: '/srv/private/model-artifacts/model.pkl',
          rmse: 1.25,
        },
      }],
    };

    const view = render(
      <GuidedTrainingPanel
        title="分阶段训练"
        session={session}
        isLoading={false}
        error={null}
      />,
    );

    expect(view.getByText('1.2500')).toBeDefined();
    expect(view.getByText('模型产物已保存')).toBeDefined();
    for (const forbidden of [
      'future_unknown_criterion',
      '/etc/secret.bin',
      'https://internal.example/run/42',
      'request_id',
      'abc123',
      'mystery_payload',
      'model_file',
      'tenantA/latest.bin',
      '/srv/private',
    ]) {
      expect(view.container.textContent).not.toContain(forbidden);
    }
  });

  it('replaces contaminated legacy step copy with fixed student-facing fallbacks', () => {
    const session: GuidedTrainingSession = {
      ...completedSession,
      status: 'ready',
      next_step_id: 'review_output',
      steps: [{
        ...completedSession.steps[0]!,
        label: '训练阶段 request_id=abc123',
        description: '训练详情见 https://internal.example/run/42',
        actionLabel: '读取 /srv/private/model-artifacts/latest.pkl',
        status: 'active',
      }],
    };

    const view = render(
      <GuidedTrainingPanel
        title="分阶段训练"
        session={session}
        isLoading={false}
        error={null}
      />,
    );

    expect(view.getAllByText('模型训练阶段').length).toBeGreaterThan(0);
    expect(view.getAllByText('系统正在执行当前模型训练阶段。').length).toBeGreaterThan(0);
    expect(view.queryByRole('button')).toBeNull();
    expect(view.container.textContent).not.toContain('request_id');
    expect(view.container.textContent).not.toContain('https://internal.example');
    expect(view.container.textContent).not.toContain('/srv/private');
  });

  it('announces session synchronization as progress instead of a failed stage', () => {
    const view = render(
      <GuidedTrainingPanel
        title="分阶段训练"
        session={null}
        isLoading
        error={null}
      />,
    );

    expect(view.getByRole('status').textContent).toContain('正在同步训练进度');
    expect(view.queryByText('当前阶段执行失败')).toBeNull();
  });

  it('presents same-model conflicts as in-progress work rather than a failed stage', () => {
    const view = render(
      <GuidedTrainingPanel
        title="分阶段训练"
        session={completedSession}
        isLoading={false}
        error="当前模型已有训练或预测任务在执行，请稍后点击“重新同步”。"
      />,
    );

    expect(view.getByText('当前训练仍在处理中')).toBeDefined();
    expect(view.queryByText('当前阶段执行失败')).toBeNull();
    expect(view.queryByRole('button')).toBeNull();
  });
});
