import type { ExperimentState, MPSTableRow as GlobalMPSTableRow, SelectedBestModel } from '../../store/experiment/types';
import type { CapacityMode } from './utils/productionCapacityHelper';
import { DEFAULT_PARAMETERS, resolvePersistedServiceLevel } from './config/mpsConstants';
import type { MPSTableRow, PeriodData, ProductionPlanState } from './productionPlanTypes';
import {
  getCompletedProductionPlanError,
  normalizeProductionForecastResults,
  normalizeProductionMpsTable,
  normalizeWritableProductionForecastSnapshot,
  normalizeWritableProductionForecastResults,
} from '../../utils/productionPlanContract';

// Pure snapshot hydration and serialization, independent of React lifecycle.
// 🔄 将本地MPS表格数据转换为全局类型（去除null）
export const convertToGlobalMPSTable = (localTable: MPSTableRow[]): GlobalMPSTableRow[] => {
  return localTable.map(row => ({
    period: row.period,
    period_label: row.period_label,
    demand_forecast: row.demand_forecast ?? 0,
    safety_stock: row.safety_stock ?? 0,
    // 仅为类型兜底：正常保存路径先经 normalizeProductionMpsTable，缺少预测量的行已被拒绝。
    forecast_quantity: row.forecast_quantity
      ?? ((row.demand_forecast ?? 0) + (row.safety_stock ?? 0)),
    planned_production: row.planned_production ?? 0,
    beginning_inventory: row.beginning_inventory ?? 0,
    production_output: row.production_output ?? 0,
    ending_inventory: row.ending_inventory ?? 0,
    stockout: row.stockout ?? 0,
    service_level: row.service_level ?? 0,
  }));
};

const toPeriodData = (row?: GlobalMPSTableRow): PeriodData => ({
  demandForecast: row?.demand_forecast ?? null,
  safetyStock: row?.safety_stock ?? null,
  plannedProduction: row?.planned_production ?? null,
  beginningInventory: row?.beginning_inventory ?? null,
  productionOutput: row?.production_output ?? null,
  endingInventory: row?.ending_inventory ?? null,
  stockout: row?.stockout ?? null,
  serviceLevel: row?.service_level ?? null,
});

export interface ProductionPlanInitializationOptions {
  initialModel?: SelectedBestModel;
  avgDemand?: number;
  persistedState?: Partial<ExperimentState>;
}

export const buildInitialProductionPlanState = ({
  initialModel,
  avgDemand,
  persistedState,
}: ProductionPlanInitializationOptions = {}): ProductionPlanState => {
  // 使用真实的平均需求（基于历史数据）或默认值
  const defaultAvgDemand = avgDemand ?? 1050;

  const normalizedPredictions = normalizeProductionForecastResults(
    persistedState?.production_forecast_results,
  );
  const writablePredictions = normalizeWritableProductionForecastResults(
    persistedState?.production_forecast_results,
  );
  const writableForecastSnapshot = normalizeWritableProductionForecastSnapshot(
    writablePredictions,
    persistedState?.production_forecast_evidence,
  );
  const rawPersistedMpsTable = normalizeProductionMpsTable(
    persistedState?.production_mps_table,
  );
  const persistedServiceLevel = resolvePersistedServiceLevel(
    persistedState?.production_target_service_level,
    persistedState?.production_safety_stock_z_score,
  );
  const hasPersistedPlan = getCompletedProductionPlanError({
    ...persistedState,
    production_forecast_results: normalizedPredictions,
    production_mps_table: rawPersistedMpsTable,
  }, 'historical-read') === null;
  const persistedMpsTable = hasPersistedPlan ? rawPersistedMpsTable : [];
  const completedSteps = hasPersistedPlan ? [1, 2, 3, 4, 5] : [];
  const currentStep = hasPersistedPlan ? 5 : 1;
  const capacityMode: CapacityMode = persistedState?.production_capacity_mode === 'custom'
    ? 'custom'
    : 'scenario';
  const productionCapacity = persistedServiceLevel === null
    ? null
    : capacityMode === 'custom'
    ? (persistedState?.production_custom_capacity
        ?? persistedState?.production_capacity
        ?? null)
    : (persistedState?.production_capacity
        ?? null);
  const forecastPeriods = persistedState?.production_forecast_periods
    ?? (hasPersistedPlan ? persistedMpsTable.length : DEFAULT_PARAMETERS.forecastPeriods);

  return {
    currentStep,
    completedSteps,

    forecastPeriods,
    initialInventory: persistedState?.production_initial_inventory ?? DEFAULT_PARAMETERS.initialInventory,
    targetServiceLevel: persistedServiceLevel?.value ?? DEFAULT_PARAMETERS.targetServiceLevel,
    safetyStockZScore: persistedServiceLevel?.zScore ?? DEFAULT_PARAMETERS.safetyStockZScore,
    selectedBestModel: initialModel ?? persistedState?.selected_best_model ?? 'lstm',

    // 产能参数（默认使用 normal 场景）
    capacityMode,
    capacityScenario: persistedState?.production_capacity_scenario ?? 'normal',
    productionCapacity,
    customCapacity: persistedServiceLevel !== null && capacityMode === 'custom'
      ? (persistedState?.production_custom_capacity ?? productionCapacity)
      : null,

    // 初始估算值（用于默认显示和 fallback 计算）
    avgDemand: defaultAvgDemand,

    // 预测结果（初始为空，Step1 时调用接口获取）
    predictions: hasPersistedPlan
      ? normalizedPredictions
      : writableForecastSnapshot?.predictions ?? null,
    forecastEvidence: writableForecastSnapshot?.forecastEvidence ?? null,

    // 第1期的完整数据（初始为空，后续自动填充）
    period1Data: toPeriodData(persistedMpsTable[0]),

    // 第2期的渐进式数据（用于教学演示）
    period2Data: toPeriodData(persistedMpsTable[1]),

    fullMPSTable: persistedMpsTable,
    isFullPlanGenerated: hasPersistedPlan,

    isCompletePlanTeachingHidden: false,

    // 保存状态
    isSaving: false,
    savingError: null,
    hasSavedToGlobal: hasPersistedPlan && Boolean(persistedState?.production_plan_completed),
  };
};

export const CLEARED_PRODUCTION_PERSISTED_FIELDS: Partial<ExperimentState> = {
  production_plan_completed: false,
  production_forecast_periods: null,
  production_initial_inventory: null,
  production_target_service_level: null,
  production_safety_stock_z_score: null,
  production_forecast_results: null,
  production_forecast_evidence: null,
  production_mps_table: [],
  production_capacity_mode: null,
  production_capacity_scenario: null,
  production_capacity: null,
  production_custom_capacity: null,
};

export const incomingSnapshotIsCompletedPlanForModel = (
  persistedState: Partial<ExperimentState> | undefined,
  model: SelectedBestModel,
): boolean => {
  if (!persistedState || persistedState.selected_best_model !== model) {
    return false;
  }
  return getCompletedProductionPlanError({
    ...persistedState,
    production_forecast_results: normalizeProductionForecastResults(
      persistedState.production_forecast_results,
    ),
    production_mps_table: normalizeProductionMpsTable(
      persistedState.production_mps_table,
    ),
  }, 'historical-read') === null;
};
