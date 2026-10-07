import type { CapacityMode, CapacityScenario } from './utils/productionCapacityHelper';
import type { ServiceLevel } from './config/mpsConstants';
import type { ProductionPredictionPoint, SelectedBestModel } from '../../store/experiment/types';

// MPS表格行接口
export interface MPSTableRow {
  period: number;
  period_label: string;
  demand_forecast: number | null;
  safety_stock: number | null;
  forecast_quantity: number | null;  // 预测量 = 需求预测结果 + 安全库存
  planned_production: number | null;
  beginning_inventory: number | null;
  production_output: number | null;
  ending_inventory: number | null;
  stockout: number | null;
  service_level: number | null;
}

// 单期数据接口（用于第1期和第2期）
export interface PeriodData {
  demandForecast: number | null;
  safetyStock: number | null;
  plannedProduction: number | null;
  beginningInventory: number | null;
  productionOutput: number | null;
  endingInventory: number | null;
  stockout: number | null;
  serviceLevel: number | null;
}

// 为了兼容性，保留Period2Data别名
export type Period2Data = PeriodData;

// 生产计划状态接口
export interface ProductionPlanState {
  // 学习进度 (1-5)
  currentStep: number;
  completedSteps: number[];

  // 参数设置
  forecastPeriods: number;
  initialInventory: number;
  targetServiceLevel: ServiceLevel | null;
  safetyStockZScore: number | null;
  selectedBestModel: SelectedBestModel;

  // 产能参数
  capacityMode: CapacityMode;
  capacityScenario: CapacityScenario;   // 用户选择的产能场景：tight | normal | abundant
  productionCapacity: number | null;    // 实际产能值（每期最多能生产多少件，MPS计算的核心约束）
  customCapacity: number | null;

  // 初始估算值（基于历史数据的平均值，用于默认显示和fallback计算）
  avgDemand: number;

  // 预测结果数据（从预测接口获取的完整数据）
  predictions: ProductionPredictionPoint[] | null;
  forecastEvidence: string | null;

  // 第1期的完整数据（作为参考，自动计算）
  period1Data: PeriodData;

  // 第2期的渐进式填充数据（用于教学演示）
  period2Data: Period2Data;

  // 完整MPS表（生成后）
  fullMPSTable: MPSTableRow[];
  isFullPlanGenerated: boolean;

  // 完整计划表教学内容是否已隐藏（用于全屏显示MPS表）
  isCompletePlanTeachingHidden: boolean;

  // 保存状态
  isSaving: boolean;
  savingError: string | null;
  hasSavedToGlobal: boolean;
}
