import { describe, expect, it, mock } from 'bun:test';
import { calculateFullMpsTable } from './productionPlanCalculation';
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
  it('preserves supplied teaching rows and applies capacity, inventory and previous shortage in later periods', () => {
    const state = setup();
    Object.freeze(state.period1Data);
    Object.freeze(state.period2Data);
    Object.freeze(state);
    const inputCopy = structuredClone(predictions);
    const table = calculateFullMpsTable(state, predictions);
    expect(table[0]).toMatchObject({ period: 1, safety_stock: 0, demand_forecast: 100 });
    expect(table[1]).toMatchObject({ period: 2, stockout: 20, planned_production: 140 });
    expect(table.slice(2)).toEqual([
      { period: 3, period_label: '期 3', demand_forecast: 80, safety_stock: 7, planned_production: 107,
        beginning_inventory: 0, production_output: 100, ending_inventory: 20, stockout: 0, service_level: 1 },
      { period: 4, period_label: '期 4', demand_forecast: 90, safety_stock: 7, planned_production: 77,
        beginning_inventory: 20, production_output: 100, ending_inventory: 30, stockout: 0, service_level: 1 },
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
});
