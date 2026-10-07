import React from 'react';
import { useProductionPlan } from '../ProductionPlanContextV2';

// 列的类型定义
type ColumnKey =
  | 'period'  // 月份
  | 'demand_forecast'  // 预测需求
  | 'safety_stock'  // 安全库存
  | 'forecast_quantity'  // 预测量（需求+安全库存，计算列）
  | 'planned_production'  // 投入量（计划生产）
  | 'beginning_inventory'  // 期初库存
  | 'production_output'  // 产出量
  | 'ending_inventory'  // 库存（期末库存）
  | 'stockout'  // 缺货
  | 'service_level';  // 服务水平

// 定义每一步应该显示的列
const STEP_COLUMNS: Record<number, ColumnKey[]> = {
  1: ['period', 'demand_forecast', 'planned_production', 'beginning_inventory', 'production_output', 'ending_inventory', 'stockout', 'service_level'],  // Step 1: Show planned_production from the start
  2: ['period', 'demand_forecast', 'planned_production', 'beginning_inventory', 'production_output', 'ending_inventory', 'stockout', 'service_level'],  // Step 2: Keep planned_production visible
  3: ['period', 'demand_forecast', 'planned_production', 'beginning_inventory', 'production_output', 'ending_inventory', 'stockout', 'service_level'],  // Step 3: Keep planned_production visible
  4: ['period', 'demand_forecast', 'safety_stock', 'forecast_quantity', 'planned_production', 'beginning_inventory', 'production_output', 'ending_inventory', 'stockout', 'service_level'],  // Step 4: Add safety_stock and forecast_quantity
  5: ['period', 'demand_forecast', 'safety_stock', 'forecast_quantity', 'planned_production', 'beginning_inventory', 'production_output', 'ending_inventory', 'stockout', 'service_level'],  // Step 5: All columns visible
  6: ['period', 'demand_forecast', 'safety_stock', 'forecast_quantity', 'planned_production', 'beginning_inventory', 'production_output', 'ending_inventory', 'stockout', 'service_level'],  // Step 6: All columns visible
};

const DEFAULT_COLUMNS = STEP_COLUMNS[1]!;

const MPSTableViewV2: React.FC = () => {
  const { state } = useProductionPlan();

  // 根据当前步骤获取可见列
  const visibleColumns: ColumnKey[] =
    STEP_COLUMNS[state.currentStep] ?? DEFAULT_COLUMNS;

  // 格式化数值显示
  const formatValue = (value: number | null): string => {
    if (value === null) return '未提供';
    return value.toLocaleString();
  };

  // 格式化百分比
  const formatPercent = (value: number | null): string => {
    if (value === null) return '未提供';
    if (value === 0) return '0.0%';
    return `${(value * 100).toFixed(1)}%`;
  };

  // 判断字段是否已填充
  const isFilled = (value: number | null): boolean => value !== null;

  // 获取单元格样式
  const getCellStyle = (value: number | null, isHighlight: boolean = false, isNegative: boolean = false): string => {
    const base = 'py-3 px-4 text-right transition-colors duration-200';
    if (value === null) return `${base} text-gray-600 bg-gray-50/50`;
    if (isNegative && value > 0) return `${base} font-semibold text-red-600 bg-red-50`;
    if (isHighlight) return `${base} font-semibold text-blue-700 bg-blue-50`;
    return `${base} text-gray-800 hover:bg-gray-50`;
  };

  // 获取服务水平单元格样式
  const getServiceLevelStyle = (value: number | null): string => {
    const base = 'py-3 px-4 text-right font-semibold';
    if (value === null) return `${base} text-gray-600 bg-gray-50/50`;
    if (value >= 0.99) return `${base} text-green-600 bg-green-50`;
    if (value >= 0.95) return `${base} text-yellow-600 bg-yellow-50`;
    return `${base} text-red-600 bg-red-50`;
  };

  // 获取库存单元格样式
  const getInventoryStyle = (value: number | null): string => {
    const base = 'py-3 px-4 text-right';
    if (value === null) return `${base} text-gray-600 bg-gray-50/50`;
    if (value > 500) return `${base} text-amber-700 bg-amber-50 font-medium`; // 高库存警告
    if (value === 0) return `${base} text-gray-500`;
    return `${base} text-gray-800`;
  };

  // 计算预测量（需求预测 + 安全库存）
  const calculateForecastQuantity = (demand: number | null, safety: number | null): number | null => {
    if (demand === null || safety === null) return null;
    return demand + safety;
  };

  // 判断列是否可见
  const isColumnVisible = (column: ColumnKey): boolean => {
    return visibleColumns.includes(column);
  };

  // 获取列的标题和说明
  const getColumnInfo = (column: ColumnKey): { title: string; subtitle?: string } => {
    const info: Record<ColumnKey, { title: string; subtitle?: string }> = {
      period: { title: '月份' },
      demand_forecast: { title: '预测需求', subtitle: '模型预测结果' },
      safety_stock: { title: '安全库存' },
      forecast_quantity: { title: '预测量', subtitle: '需求+安全库存' },
      planned_production: { title: '投入量', subtitle: '计划生产' },
      beginning_inventory: { title: '期初库存' },
      production_output: { title: '产出量' },
      ending_inventory: { title: '期末库存' },
      stockout: { title: '模拟缺货' },
      service_level: { title: '模拟服务水平', subtitle: '计划内计算' },
    };
    return info[column] ?? { title: column };
  };

  return (
    <div
      className="overflow-x-auto"
      role="region"
      tabIndex={0}
      aria-label="主生产计划表横向滚动区域"
    >
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="bg-gray-100">
            {visibleColumns.map((column) => {
              const { title, subtitle } = getColumnInfo(column);
              const isFirstColumn = column === 'period';
              return (
                <th
                  key={column}
                  className={`py-3 px-4 font-semibold text-gray-700 border-b-2 border-gray-300 ${
                    column === 'period' ? 'text-left' : 'text-right'
                  } ${
                    isFirstColumn ? 'sticky left-0 bg-gray-100 z-10 shadow-[2px_0_4px_rgba(0,0,0,0.1)]' : ''
                  }`}
                >
                  <div>{title}</div>
                  {subtitle && <div className="text-xs font-normal text-gray-600">{subtitle}</div>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {/* 第1期：完整数据（作为参考） */}
          <tr className="border-b border-gray-200 bg-gray-50">
            {isColumnVisible('period') && (
              <td className="py-3 px-4 text-left text-gray-600 font-medium sticky left-0 bg-gray-50 z-10 shadow-[2px_0_4px_rgba(0,0,0,0.05)]">
                期 1 <span className="text-xs text-gray-500">(参考)</span>
              </td>
            )}
            {isColumnVisible('demand_forecast') && (
              <td className={getCellStyle(state.period1Data.demandForecast)}>
                {formatValue(state.period1Data.demandForecast)}
              </td>
            )}
            {isColumnVisible('safety_stock') && (
              <td className={getCellStyle(state.period1Data.safetyStock)}>
                {formatValue(state.period1Data.safetyStock)}
              </td>
            )}
            {isColumnVisible('forecast_quantity') && (
              <td className={getCellStyle(
                calculateForecastQuantity(state.period1Data.demandForecast, state.period1Data.safetyStock)
              )}>
                {formatValue(calculateForecastQuantity(state.period1Data.demandForecast, state.period1Data.safetyStock))}
              </td>
            )}
            {isColumnVisible('planned_production') && (
              <td className={getCellStyle(state.period1Data.plannedProduction)}>
                {formatValue(state.period1Data.plannedProduction)}
              </td>
            )}
            {isColumnVisible('beginning_inventory') && (
              <td className={getCellStyle(state.period1Data.beginningInventory)}>
                {formatValue(state.period1Data.beginningInventory)}
              </td>
            )}
            {isColumnVisible('production_output') && (
              <td className={getCellStyle(state.period1Data.productionOutput)}>
                {formatValue(state.period1Data.productionOutput)}
              </td>
            )}
            {isColumnVisible('ending_inventory') && (
              <td className={getInventoryStyle(state.period1Data.endingInventory)}>
                {formatValue(state.period1Data.endingInventory)}
              </td>
            )}
            {isColumnVisible('stockout') && (
              <td className={getCellStyle(state.period1Data.stockout, false, true)}>
                {state.period1Data.stockout !== null && state.period1Data.stockout > 0 ? (
                  <span className="text-red-600 font-semibold">{formatValue(state.period1Data.stockout)} ⚠️</span>
                ) : (
                  formatValue(state.period1Data.stockout)
                )}
              </td>
            )}
            {isColumnVisible('service_level') && (
              <td className={getServiceLevelStyle(state.period1Data.serviceLevel)}>
                {formatPercent(state.period1Data.serviceLevel)}
              </td>
            )}
          </tr>

          {/* 第2期：渐进式填充（学习重点） */}
          <tr className="border-b-2 border-blue-200 bg-blue-50">
            {isColumnVisible('period') && (
              <td className="py-3 px-4 text-left text-blue-800 font-semibold sticky left-0 bg-blue-50 z-10 shadow-[2px_0_4px_rgba(0,0,0,0.05)]">
                期 2 <span className="text-xs text-blue-600">(学习演示)</span>
              </td>
            )}
            {isColumnVisible('demand_forecast') && (
              <td className={getCellStyle(state.period2Data.demandForecast, isFilled(state.period2Data.demandForecast))}>
                {formatValue(state.period2Data.demandForecast)}
              </td>
            )}
            {isColumnVisible('safety_stock') && (
              <td className={getCellStyle(state.period2Data.safetyStock, isFilled(state.period2Data.safetyStock))}>
                {formatValue(state.period2Data.safetyStock)}
              </td>
            )}
            {isColumnVisible('forecast_quantity') && (
              <td className={getCellStyle(
                calculateForecastQuantity(state.period2Data.demandForecast, state.period2Data.safetyStock),
                isFilled(calculateForecastQuantity(state.period2Data.demandForecast, state.period2Data.safetyStock))
              )}>
                {formatValue(calculateForecastQuantity(state.period2Data.demandForecast, state.period2Data.safetyStock))}
              </td>
            )}
            {isColumnVisible('planned_production') && (
              <td className={getCellStyle(state.period2Data.plannedProduction, isFilled(state.period2Data.plannedProduction))}>
                {formatValue(state.period2Data.plannedProduction)}
              </td>
            )}
            {isColumnVisible('beginning_inventory') && (
              <td className={getCellStyle(state.period2Data.beginningInventory, isFilled(state.period2Data.beginningInventory))}>
                {formatValue(state.period2Data.beginningInventory)}
              </td>
            )}
            {isColumnVisible('production_output') && (
              <td className={getCellStyle(state.period2Data.productionOutput, isFilled(state.period2Data.productionOutput))}>
                {formatValue(state.period2Data.productionOutput)}
              </td>
            )}
            {isColumnVisible('ending_inventory') && (
              <td className={getInventoryStyle(state.period2Data.endingInventory)}>
                {formatValue(state.period2Data.endingInventory)}
              </td>
            )}
            {isColumnVisible('stockout') && (
              <td className={getCellStyle(state.period2Data.stockout, isFilled(state.period2Data.stockout), true)}>
                {state.period2Data.stockout !== null && state.period2Data.stockout > 0 ? (
                  <span className="text-red-600 font-semibold">{formatValue(state.period2Data.stockout)} ⚠️</span>
                ) : (
                  formatValue(state.period2Data.stockout)
                )}
              </td>
            )}
            {isColumnVisible('service_level') && (
              <td className={getServiceLevelStyle(state.period2Data.serviceLevel)}>
                {formatPercent(state.period2Data.serviceLevel)}
              </td>
            )}
          </tr>

          {/* 第3期及以后 */}
          {state.isFullPlanGenerated ? (
            // 结果视图：显示完整生成的计划
            state.fullMPSTable.slice(2).map((row) => (
              <tr key={row.period} className="border-b border-gray-100 hover:bg-gray-50">
                {isColumnVisible('period') && (
                  <td className="py-3 px-4 text-left text-gray-700 font-medium sticky left-0 bg-white z-10 shadow-[2px_0_4px_rgba(0,0,0,0.05)] hover:bg-gray-50">{row.period_label}</td>
                )}
                {isColumnVisible('demand_forecast') && (
                  <td className="py-3 px-4 text-right text-gray-800">{formatValue(row.demand_forecast)}</td>
                )}
                {isColumnVisible('safety_stock') && (
                  <td className="py-3 px-4 text-right text-gray-800">{formatValue(row.safety_stock)}</td>
                )}
                {isColumnVisible('forecast_quantity') && (
                  <td className="py-3 px-4 text-right text-gray-800">
                    {formatValue(row.forecast_quantity ?? calculateForecastQuantity(row.demand_forecast, row.safety_stock))}
                  </td>
                )}
                {isColumnVisible('planned_production') && (
                  <td className="py-3 px-4 text-right text-gray-800">{formatValue(row.planned_production)}</td>
                )}
                {isColumnVisible('beginning_inventory') && (
                  <td className="py-3 px-4 text-right text-gray-800">{formatValue(row.beginning_inventory)}</td>
                )}
                {isColumnVisible('production_output') && (
                  <td className="py-3 px-4 text-right text-gray-800">{formatValue(row.production_output)}</td>
                )}
                {isColumnVisible('ending_inventory') && (
                  <td className={getInventoryStyle(row.ending_inventory)}>{formatValue(row.ending_inventory)}</td>
                )}
                {isColumnVisible('stockout') && (
                  <td className="py-3 px-4 text-right">
                    {row.stockout !== null && row.stockout > 0 ? (
                      <span className="text-red-600 font-semibold bg-red-50 px-2 py-1 rounded">{formatValue(row.stockout)} ⚠️</span>
                    ) : (
                      <span className="text-gray-600">{formatValue(row.stockout)}</span>
                    )}
                  </td>
                )}
                {isColumnVisible('service_level') && (
                  <td className={getServiceLevelStyle(row.service_level)}>
                    {formatPercent(row.service_level)}
                  </td>
                )}
              </tr>
            ))
          ) : (
            // 显示占位符
            Array.from({ length: Math.max(0, state.forecastPeriods - 2) }).map((_, idx) => (
              <tr key={idx + 3} className="border-b border-gray-100">
                {visibleColumns.map((column, _colIdx) => {
                  const isFirstColumn = column === 'period';
                  return (
                    <td
                      key={column}
                      className={`py-3 px-4 text-gray-600 bg-gray-50 ${
                        column === 'period' ? 'text-left' : 'text-center'
                      } ${
                        isFirstColumn ? 'sticky left-0 z-10 shadow-[2px_0_4px_rgba(0,0,0,0.05)]' : ''
                      }`}
                    >
                      {column === 'period' ? `期 ${idx + 3}` : '待计算'}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>

      {/* 说明 */}
      <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
        <p className="text-xs text-blue-800">
          <strong>💡 提示：</strong>
          {state.currentStep === 1
            ? '设置生产计划参数后，将开始逐步学习MPS表的每一列。'
            : state.isFullPlanGenerated
            ? '完整的生产计划已生成！您已掌握MPS制定的全过程。'
            : `第1期作为参考示例，第2期用于渐进式学习。随着您逐步学习每个概念，表格会逐列解锁并填充数据。`}
        </p>
      </div>
    </div>
  );
};

export default MPSTableViewV2;
