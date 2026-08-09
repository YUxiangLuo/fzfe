/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import ProductionForecastAssumptionNote from './ProductionForecastAssumptionNote';

describe('ProductionForecastAssumptionNote', () => {
  afterEach(cleanup);

  it('explains that production forecasts are refitted instead of replaying assessment predictions', () => {
    const view = render(<ProductionForecastAssumptionNote modelType="ensemble_weighted" />);

    expect(view.container.textContent).toContain('所选历史窗口内、截至外层选择评估期末的全部已观察数据');
    expect(view.container.textContent).toContain('重新拟合各基础模型');
    expect(view.container.textContent).toContain('保留模型选择阶段确定的组合权重');
    expect(view.container.textContent).toContain('历史评估表中的回放预测不会被直接当作未来预测');
  });

  it('distinguishes the production refit rules for stacking and boosting', () => {
    const stacking = render(
      <ProductionForecastAssumptionNote modelType="ensemble_stacking" />,
    );
    expect(stacking.container.textContent).toContain('非负 NNLS 系数 β');
    stacking.unmount();

    const boosting = render(
      <ProductionForecastAssumptionNote modelType="ensemble_boosting" />,
    );
    expect(boosting.container.textContent).toContain('重新估计阶段系数 γ');
    expect(boosting.container.textContent).toContain('生产模型链可能与历史评估摘要不同');
  });

  it('states the LSTM future-feature limitation without calling it a baseline forecast', () => {
    const view = render(
      <ProductionForecastAssumptionNote modelType="lstm" usesLstm />,
    );

    expect(view.container.textContent).toContain('无未来外生变量情景输入的历史模式外推');
    expect(view.container.textContent).toContain('回看窗口、隐藏单元、批量大小与训练轮数预算会根据生产训练段和预测跨度重新推导');
    expect(view.container.textContent).toContain('旧的一步递归产物必须先重新训练');
    expect(view.container.textContent).toContain('这不是“基线模型”的预测');
    expect(view.container.textContent).not.toContain('基线预测');
  });

  it('does not infer a retained LSTM stage from the Boosting candidate set', () => {
    const view = render(
      <ProductionForecastAssumptionNote
        modelType="ensemble_boosting"
        mayUseLstm
      />,
    );

    expect(view.container.textContent).toContain('Boosting 候选集合包含 LSTM');
    expect(view.container.textContent).toContain('仅凭候选集合不能断言最终保留链包含 LSTM');
    expect(view.container.textContent).not.toContain('当前模型包含 LSTM');
  });

  it('does not claim univariate models have LSTM feature or scaling choices', () => {
    const view = render(<ProductionForecastAssumptionNote modelType="arima" />);

    expect(view.container.textContent).toContain('沿用所选模型适用的结构与配置');
    expect(view.container.textContent).not.toContain('目标字段、附加特征和数值缩放方式');
  });

  it('shows no uncertainty alert for model-derived uncertainty', () => {
    const view = render(
      <ProductionForecastAssumptionNote predictions={[{ uncertainty_source: 'model' }]} />,
    );

    expect(view.queryByText(/误差区间与安全库存标准差使用了回退估计/)).toBeNull();
  });

  it('shows fallback count and de-duplicated reasons to the learner', () => {
    const view = render(
      <ProductionForecastAssumptionNote
        predictions={[
          { uncertainty_source: 'fallback', uncertainty_reason: 'first_difference_scale' },
          { uncertainty_source: 'fallback', uncertainty_reason: 'first_difference_scale' },
          { uncertainty_source: 'empirical' },
        ]}
      />,
    );

    expect(view.getByRole('alert').textContent).toContain('2 期误差区间与安全库存标准差使用了回退估计');
    expect(view.getByRole('alert').textContent).toContain('回退原因：可用残差不足，改用训练序列一阶差分尺度');
  });

  it('explains the conservative planning floor after poor outer inclusion', () => {
    const view = render(
      <ProductionForecastAssumptionNote
        predictions={[
          {
            uncertainty_source: 'fallback',
            uncertainty_reason: 'outer_evaluation_undercoverage_rmse_floor',
          },
        ]}
      />,
    );

    const alert = view.getByRole('alert');
    expect(alert.textContent).toContain('提高到至少外层 RMSE');
    expect(alert.textContent).toContain('仍不构成覆盖率保证');
    expect(alert.textContent).toContain('外层观察纳入率低于 80%');
    expect(alert.textContent).not.toContain('历史偏差诊断也不可用');
  });

  it('replaces unknown fallback reasons instead of exposing backend details', () => {
    const view = render(
      <ProductionForecastAssumptionNote
        predictions={[
          {
            uncertainty_source: 'fallback',
            uncertainty_reason: 'request_id=abc123 /srv/private/model.pkl',
          },
        ]}
      />,
    );

    expect(view.getByRole('alert').textContent).toContain('回退原因：未提供可解释的回退原因');
    expect(view.getByRole('alert').textContent).not.toContain('request_id');
    expect(view.getByRole('alert').textContent).not.toContain('/srv/private');
  });
});
