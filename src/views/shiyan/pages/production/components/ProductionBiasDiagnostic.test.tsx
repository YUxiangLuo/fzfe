/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import ProductionBiasDiagnostic from './ProductionBiasDiagnostic';

describe('ProductionBiasDiagnostic', () => {
  afterEach(cleanup);

  it('warns when historical mean underprediction exceeds formula safety stock', () => {
    const view = render(
      <ProductionBiasDiagnostic
        predictions={[
          { std_dev: 10, calibration_mean_error: 2, calibration_count: 8 },
          { std_dev: 10, calibration_mean_error: 20, calibration_count: 8 },
        ]}
        zScore={1.65}
        focusIndex={1}
      />,
    );

    expect(view.getByRole('alert').textContent).toContain('历史平均低估超过当前公式缓冲');
    expect(view.getByRole('alert').textContent).toContain('不会修正点预测、安全库存或产能');
  });

  it('shows a non-blocking diagnostic when the formula buffer covers mean bias', () => {
    const view = render(
      <ProductionBiasDiagnostic
        predictions={[
          { std_dev: 10, calibration_mean_error: 2, calibration_count: 8 },
          { std_dev: 10, calibration_mean_error: 5, calibration_count: 8 },
        ]}
        zScore={1.65}
        focusIndex={1}
      />,
    );

    expect(view.queryByRole('alert')).toBeNull();
    expect(view.getByText(/平均低估约 5.0 件/)).toBeTruthy();
    expect(view.getByText(/不参与公式计算/)).toBeTruthy();
  });

  it('describes the underpredicting risk period even when another period has larger overprediction', () => {
    const view = render(
      <ProductionBiasDiagnostic
        predictions={[
          { std_dev: 10, calibration_mean_error: 0, calibration_count: 8 },
          { std_dev: 10, calibration_mean_error: 20, calibration_count: 8 },
          { std_dev: 10, calibration_mean_error: -100, calibration_count: 8 },
        ]}
        zScore={1.65}
      />,
    );

    expect(view.getByRole('alert').textContent).toContain('平均低估约 20.0 件');
    expect(view.getByRole('alert').textContent).not.toContain('-100.0');
  });

  it('labels ARIMA outer-assessment evidence as bias diagnostics, not interval calibration', () => {
    const view = render(
      <ProductionBiasDiagnostic
        predictions={[
          {
            std_dev: 1,
            calibration_mean_error: 20,
            calibration_count: 6,
            calibration_source: 'arima_forecast_distribution',
            bias_diagnostic_source: 'outer_selection_assessment',
          },
        ]}
        zScore={1.65}
        focusIndex={0}
      />,
    );

    expect(view.getByRole('alert').textContent).toContain('偏差诊断样本显示');
    expect(view.getByRole('alert').textContent).not.toContain('校准样本显示');
    expect(view.getByRole('alert').textContent).toContain('来源：外层选择评估集');
  });

  it('describes post-selection calibration as a time holdout without claiming independence', () => {
    const view = render(
      <ProductionBiasDiagnostic
        predictions={[
          {
            std_dev: 10,
            calibration_mean_error: 2,
            calibration_count: 8,
            bias_diagnostic_source: 'post_selection_calibration',
          },
        ]}
        zScore={1.65}
        focusIndex={0}
      />,
    );

    expect(view.container.textContent).toContain('来源：选择后时间留出校准段');
    expect(view.container.textContent).not.toContain('独立时间校准段');
  });

  it('states when fallback calibration cannot provide a bias diagnosis', () => {
    const view = render(
      <ProductionBiasDiagnostic
        predictions={[
          { std_dev: 10, calibration_mean_error: null, calibration_count: null },
          { std_dev: 12, calibration_mean_error: null, calibration_count: null },
        ]}
        zScore={2.33}
      />,
    );

    expect(view.getByText(/历史平均偏差诊断不可用/)).toBeTruthy();
  });

  it('does not render an unknown raw diagnostic source', () => {
    const view = render(
      <ProductionBiasDiagnostic
        predictions={[{
          std_dev: 10,
          calibration_mean_error: 2,
          calibration_count: 8,
          bias_diagnostic_source: '/srv/private/run_42',
        }]}
        zScore={1.65}
        focusIndex={0}
      />,
    );

    expect(view.getByText(/来源：未识别来源/)).toBeTruthy();
    expect(view.container.textContent).not.toContain('/srv/private');
  });

  it('shows P99 as a separate stress diagnostic without changing the customer formula', () => {
    const view = render(
      <ProductionBiasDiagnostic
        predictions={[
          {
            prediction: 100,
            std_dev: 10,
            upper_error_p99: 20,
            uncertainty_source: 'model',
            calibration_mean_error: 2,
            calibration_count: 8,
            bias_diagnostic_source: 'outer_selection_assessment',
          },
          {
            prediction: 120,
            std_dev: 12,
            upper_error_p99: 30,
            uncertainty_source: 'model',
            calibration_mean_error: 5,
            calibration_count: 8,
            bias_diagnostic_source: 'outer_selection_assessment',
          },
        ]}
        zScore={1.65}
        focusIndex={1}
      />,
    );

    expect(view.getByText(/来源：外层选择评估集/)).toBeTruthy();
    expect(view.getByRole('note').textContent).toContain('压力需求约为 150.0 件');
    expect(view.getByRole('note').textContent).toContain('不进入固定一个月提前期的 Z × σ 公式');
    expect(view.getByRole('note').textContent).toContain('不构成 99% 服务水平保证');
  });
});
