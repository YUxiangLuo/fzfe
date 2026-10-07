/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { buildInitialState } from '../../store/experiment/initialState';
import { PlanDecisionResults } from './PlanDecisionResults';

describe('PlanDecisionResults', () => {
  afterEach(cleanup);

  it('renders a completed historical MPS backed by minimal v1 forecasts', () => {
    const state = {
      ...buildInitialState(),
      status: 'Completed' as const,
      production_plan_completed: true,
      production_forecast_periods: 2,
      production_initial_inventory: 0,
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_forecast_results: [
        { prediction: 100, std_dev: 10 },
        { prediction: 110, std_dev: 10 },
      ],
      production_mps_table: [
        {
          period: 1,
          period_label: '期 1',
          demand_forecast: 100,
          safety_stock: 0,
          forecast_quantity: 100,
          planned_production: 100,
          beginning_inventory: 0,
          production_output: 100,
          ending_inventory: 0,
          stockout: 0,
          service_level: 1,
        },
        {
          period: 2,
          period_label: '期 2',
          demand_forecast: 110,
          safety_stock: 17,
          forecast_quantity: 127,
          planned_production: 127,
          beginning_inventory: 0,
          production_output: 100,
          ending_inventory: 0,
          stockout: 10,
          service_level: 1 - (10 / 110),
        },
      ],
      production_capacity_mode: 'scenario' as const,
      production_capacity_scenario: 'normal' as const,
      production_capacity: 120,
    };

    const view = render(
      <PlanDecisionResults
        state={state}
        planSummary={null}
        getAnalysisValue={() => ''}
        getAnalysisSetter={() => () => undefined}
        isSubmitting={false}
      />,
    );

    const tableRegion = view.getByRole('region', {
      name: '生产计划决策结果表',
    });
    expect(tableRegion.textContent).toContain('期 1');
    expect(tableRegion.textContent).toContain('期 2');
    expect(view.queryByRole('alert')).toBeNull();
  });

  it('renders a recovery message instead of crashing on malformed persisted MPS rows', () => {
    const state = {
      ...buildInitialState(),
      production_plan_completed: true,
      production_forecast_periods: 6,
      production_mps_table: [{ period: 1 }] as never,
    };

    const view = render(
      <PlanDecisionResults
        state={state}
        planSummary={null}
        getAnalysisValue={() => ''}
        getAnalysisSetter={() => () => undefined}
        isSubmitting={false}
      />,
    );

    expect(view.getByRole('alert').textContent).toContain('生产计划数据不完整');
  });
});
