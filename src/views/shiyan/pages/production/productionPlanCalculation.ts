import type { ProductionPredictionPoint } from '../../store/experiment/types';
import type { MPSTableRow, PeriodData, Period2Data, ProductionPlanState } from './productionPlanTypes';
import { calculateSafetyStock } from './utils/productionCapacityHelper';
import { requireExactPredictionHorizon } from './utils/predictionHorizon';

const forecastQuantityOf = (period: PeriodData): number | null =>
  period.demandForecast === null || period.safetyStock === null
    ? null
    : period.demandForecast + period.safetyStock;

type MpsCalculationState = Pick<ProductionPlanState,
  'forecastPeriods' | 'productionCapacity' | 'targetServiceLevel' | 'safetyStockZScore' | 'period1Data' | 'period2Data'>;

// Does not mutate state or perform I/O. The caller owns diagnostic reporting.
export const calculateFullMpsTable = (
  state: MpsCalculationState,
  predictions: ProductionPredictionPoint[],
  reportWarning: (message: string) => void = () => {},
): MPSTableRow[] => {
  if (predictions.length < 2) {
    throw new Error('预测数据不足，至少需要2期数据');
  }
  if (state.productionCapacity == null) {
    throw new Error('请先选择月产能模式');
  }
  if (state.targetServiceLevel == null || state.safetyStockZScore == null) {
    throw new Error('请先选择目标服务水平');
  }

  // Period1 是标准化基准期，安全库存固定为 0，因此不校验 safetyStock
  const requiredPeriod1Fields: Array<keyof PeriodData> = [
    'demandForecast',
    'plannedProduction',
    'beginningInventory',
    'productionOutput',
    'endingInventory',
    'stockout',
    'serviceLevel',
  ];
  const requiredPeriod2Fields: Array<keyof Period2Data> = [
    'demandForecast',
    'safetyStock',
    'plannedProduction',
    'beginningInventory',
    'productionOutput',
    'endingInventory',
    'stockout',
    'serviceLevel',
  ];

  const missingPeriod1Fields = requiredPeriod1Fields.filter((field) => state.period1Data[field] == null);
  const missingPeriod2Fields = requiredPeriod2Fields.filter((field) => state.period2Data[field] == null);

  if (missingPeriod1Fields.length > 0) {
    throw new Error(`期1数据不完整：缺少 ${missingPeriod1Fields.join(', ')}`);
  }
  if (missingPeriod2Fields.length > 0) {
    throw new Error(`期2数据不完整：缺少 ${missingPeriod2Fields.join(', ')}`);
  }

  requireExactPredictionHorizon(predictions, state.forecastPeriods);
  const totalPeriods = state.forecastPeriods;

  // 构建期1和期2的数据（来自用户的实际学习操作）
  const period1Row: MPSTableRow = {
    period: 1,
    period_label: '期 1',
    demand_forecast: state.period1Data.demandForecast,
    safety_stock: state.period1Data.safetyStock,
    forecast_quantity: forecastQuantityOf(state.period1Data),
    planned_production: state.period1Data.plannedProduction,
    beginning_inventory: state.period1Data.beginningInventory,
    production_output: state.period1Data.productionOutput,
    ending_inventory: state.period1Data.endingInventory,
    stockout: state.period1Data.stockout,
    service_level: state.period1Data.serviceLevel,
  };

  const period2Row: MPSTableRow = {
    period: 2,
    period_label: '期 2',
    demand_forecast: state.period2Data.demandForecast,
    safety_stock: state.period2Data.safetyStock,
    forecast_quantity: forecastQuantityOf(state.period2Data),
    planned_production: state.period2Data.plannedProduction,
    beginning_inventory: state.period2Data.beginningInventory,
    production_output: state.period2Data.productionOutput,
    ending_inventory: state.period2Data.endingInventory,
    stockout: state.period2Data.stockout,
    service_level: state.period2Data.serviceLevel,
  };

  const generatedTable: MPSTableRow[] = [period1Row, period2Row];

  // 从期3开始生成，使用期2的结果作为初始状态。
  // 余额 = 库存量 - 缺货量（缺货为欠交，由下期产出优先补发），与后端
  // buildCanonicalProductionMps 完全一致，见 fzbe/docs/production-plan-mps.md。
  let previousPlannedProduction = state.period2Data.plannedProduction ?? 0;
  let previousBalance = (state.period2Data.endingInventory ?? 0) - (state.period2Data.stockout ?? 0);

  // 从期3开始循环（i=2对应期3）
  for (let i = 2; i < totalPeriods; i++) {
    const prediction = predictions[i];
    if (!prediction) continue;

    // 1. 产出量 = min(上月投入量, 产能)
    const productionOutput = Math.max(0, Math.min(previousPlannedProduction, state.productionCapacity));

    // 2. 需求量 = round(预测结果)
    let demandForecast = Math.round(prediction.prediction);
    if (!Number.isFinite(demandForecast) || demandForecast < 0) {
      reportWarning(`⚠️ 期 ${i + 1} 需求预测值异常(${prediction.prediction})，已修正为0`);
      demandForecast = 0;
    }

    // 3. 余额 = 上月余额 + 产出量 - 需求量；库存量、缺货量为余额的正负部分
    const beginningInventory = Math.max(0, previousBalance);
    const balance = previousBalance + productionOutput - demandForecast;
    const endingInventory = Math.max(0, balance);
    const stockout = Math.max(0, -balance);
    const serviceLevel = demandForecast > 0 ? Math.max(0, 1 - (stockout / demandForecast)) : 1.0;

    // 4. 安全库存 = Z × σ（提前期固定 1 个月），预测量 = 需求预测结果 + 安全库存
    const safetyStock = calculateSafetyStock(
      prediction.std_dev,
      state.safetyStockZScore,
    );
    const forecastQuantity = demandForecast + safetyStock;

    // 5. 投入量 = 预测量 - 上月库存量 + 上月缺货量 = 预测量 - 上月余额
    const plannedProduction = Math.max(0, forecastQuantity - previousBalance);

    const row: MPSTableRow = {
      period: i + 1,
      period_label: `期 ${i + 1}`,
      demand_forecast: demandForecast,
      safety_stock: safetyStock,
      forecast_quantity: forecastQuantity,
      planned_production: plannedProduction,
      beginning_inventory: beginningInventory,
      production_output: productionOutput,
      ending_inventory: endingInventory,
      stockout: stockout,
      service_level: serviceLevel,
    };

    generatedTable.push(row);

    // 6. 更新循环变量
    previousPlannedProduction = plannedProduction;
    previousBalance = balance;
  }

  return generatedTable;
};
