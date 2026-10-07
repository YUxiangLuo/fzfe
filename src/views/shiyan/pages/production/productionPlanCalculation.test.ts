import { describe, expect, it, mock } from 'bun:test';
import { calculateFullMpsTable } from './productionPlanCalculation';
import { convertToGlobalMPSTable } from './productionPlanState';
import { getCompletedProductionPlanError } from '../../utils/productionPlanContract';
import { calculateCapacityScenarioOptions, calculateSafetyStock } from './utils/productionCapacityHelper';
import { buildInitialProductionPlanState } from './productionPlanState';
import type { PeriodData } from './productionPlanTypes';
import type { ProductionPredictionPoint } from '../../store/experiment/types';

const period = (updates: Partial<PeriodData> = {}): PeriodData => ({
  demandForecast: 100, safetyStock: 0, plannedProduction: 100, beginningInventory: 0,
  productionOutput: 100, endingInventory: 0, stockout: 0, serviceLevel: 1, ...updates,
});
const setup = () => ({
  ...buildInitialProductionPlanState(), forecastPeriods: 4, productionCapacity: 100,
  targetServiceLevel: 0.95 as const, safetyStockZScore: 1.65,
  period1Data: period(),
  period2Data: period({ demandForecast: 120, safetyStock: 10, plannedProduction: 140, stockout: 20, serviceLevel: 5 / 6 }),
});
const predictions = [100, 120, 80, 90].map(prediction => ({ prediction, std_dev: 4 })) as ProductionPredictionPoint[];

describe('MPS calculation without React state', () => {
  it('preserves supplied teaching rows and settles previous shortage from the next output in later periods', () => {
    const state = setup();
    Object.freeze(state.period1Data);
    Object.freeze(state.period2Data);
    Object.freeze(state);
    const inputCopy = structuredClone(predictions);
    const table = calculateFullMpsTable(state, predictions);
    expect(table[0]).toMatchObject({ period: 1, safety_stock: 0, demand_forecast: 100 });
    expect(table[1]).toMatchObject({ period: 2, stockout: 20, planned_production: 140 });
    expect(table.slice(2)).toEqual([
      // 期2余额 = 0 - 20 = -20（欠交 20 由期3产出优先补发）
      { period: 3, period_label: '期 3', demand_forecast: 80, safety_stock: 7, forecast_quantity: 87, planned_production: 107,
        beginning_inventory: 0, production_output: 100, ending_inventory: 0, stockout: 0, service_level: 1 },
      { period: 4, period_label: '期 4', demand_forecast: 90, safety_stock: 7, forecast_quantity: 97, planned_production: 97,
        beginning_inventory: 0, production_output: 100, ending_inventory: 10, stockout: 0, service_level: 1 },
    ]);
    expect(predictions).toEqual(inputCopy);
    expect(state.fullMPSTable).toEqual([]);
    expect(state.isFullPlanGenerated).toBe(false);
  });

  it('rejects incomplete teaching data and a mismatched horizon', () => {
    expect(() => calculateFullMpsTable({ ...setup(), productionCapacity: null }, predictions)).toThrow('请先选择月产能模式');
    expect(() => calculateFullMpsTable({ ...setup(), period2Data: period({ stockout: null }) }, predictions)).toThrow('期2数据不完整');
    expect(() => calculateFullMpsTable(setup(), predictions.slice(0, 3))).toThrow('预测数据期数不匹配');
  });

  it('keeps zero-demand fallback diagnostics under caller control', () => {
    const reportWarning = mock(() => {});
    const input = predictions.map((point, index) => index === 2 ? { ...point, prediction: -1 } : point);
    const table = calculateFullMpsTable(setup(), input, reportWarning);
    expect(table[2]).toMatchObject({ demand_forecast: 0, stockout: 0, service_level: 1 });
    expect(reportWarning).toHaveBeenCalledTimes(1);
    expect(reportWarning).toHaveBeenCalledWith('⚠️ 期 3 需求预测值异常(-1)，已修正为0');
  });

  it('teaching-step period 1/2 values plus the generated tail replay exactly under the shared plan contract', () => {
    // 按 NewStep1/2/3/4/5 的教学公式构造期 1、期 2，再由 calculateFullMpsTable 生成其余期，
    // 整表必须能通过与后端逐格一致的 getCompletedProductionPlanError，防止教学步骤与契约漂移。
    const points = [100, 110, 95, 130, 90, 105].map((prediction, index) => ({
      prediction,
      std_dev: 8 + index,
      upper_error_p99: 24,
      uncertainty_source: 'empirical' as const,
      calibration_mean_error: 1,
      calibration_count: 8,
      interval_lower: prediction - 20,
      interval_upper: prediction + 20,
      interval_level: 0.95 as const,
      interval_kind: 'empirical_residual_quantile' as const,
      coverage_claim: 'none' as const,
    })) as ProductionPredictionPoint[];
    const zScore = 1.65;
    const initialInventory = 0;
    const capacity = calculateCapacityScenarioOptions(points, zScore)
      .find((option) => option.id === 'tight')!.capacity;

    // NewStep1：第一月标准化
    const period1Demand = Math.round(points[0]!.prediction);
    const period1 = period({
      demandForecast: period1Demand, safetyStock: 0,
      plannedProduction: Math.max(0, period1Demand - initialInventory),
      beginningInventory: initialInventory, productionOutput: period1Demand,
      endingInventory: initialInventory, stockout: 0, serviceLevel: 1,
    });
    // NewStep2：需求量、产出量、库存量、缺货量
    const period2Demand = Math.round(points[1]!.prediction);
    const period2Output = Math.min(period1.plannedProduction!, capacity);
    const period2Balance = period1.endingInventory! + period2Output - period2Demand;
    const period2Stockout = Math.max(0, -period2Balance);
    // NewStep3/4/5：服务水平、安全库存、投入量
    const period2Safety = calculateSafetyStock(points[1]!.std_dev, zScore);
    const period2 = period({
      demandForecast: period2Demand, safetyStock: period2Safety,
      plannedProduction: Math.max(0, period2Demand + period2Safety - period1.endingInventory! + period1.stockout!),
      beginningInventory: period1.endingInventory!, productionOutput: period2Output,
      endingInventory: Math.max(0, period2Balance), stockout: period2Stockout,
      serviceLevel: Math.max(0, (period2Demand - period2Stockout) / period2Demand),
    });
    expect(period2Stockout).toBeGreaterThan(0);

    const table = calculateFullMpsTable({
      ...buildInitialProductionPlanState(), forecastPeriods: points.length, productionCapacity: capacity,
      targetServiceLevel: 0.95 as const, safetyStockZScore: zScore, period1Data: period1, period2Data: period2,
    }, points);

    expect(getCompletedProductionPlanError({
      status: 'In Progress',
      production_plan_completed: true,
      production_forecast_periods: points.length,
      production_initial_inventory: initialInventory,
      production_target_service_level: 0.95,
      production_safety_stock_z_score: zScore,
      production_forecast_results: points,
      production_forecast_evidence: 'teaching-consistency-evidence',
      production_mps_table: convertToGlobalMPSTable(table),
      production_capacity_mode: 'scenario',
      production_capacity_scenario: 'tight',
      production_capacity: capacity,
      production_custom_capacity: null,
    })).toBeNull();
    // 守恒：期初库存 + Σ产出量 − Σ需求量 = 期末余额
    const last = table.at(-1)!;
    expect(initialInventory + table.reduce((s, r) => s + r.production_output!, 0) - table.reduce((s, r) => s + r.demand_forecast!, 0))
      .toBe(last.ending_inventory! - last.stockout!);
  });
});
