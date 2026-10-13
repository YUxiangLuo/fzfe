import React from 'react';
import { ClipboardList } from 'lucide-react';
import { ReportCard } from './ReportCard';
import type { ExperimentState } from '../../contexts/ExperimentContext.zustand';
import { getCompletedProductionPlanError } from '../../utils/productionPlanContract';

interface PlanDecisionResultsProps {
  state: ExperimentState;
  planSummary: {
    avgServiceLevel: number;
    totalStockout: number;
    avgInventory: number;
    periodsWithStockout: number;
    totalPeriods: number;
  } | null;
  getAnalysisValue: (key: string) => string;
  getAnalysisSetter: (key: string) => (value: string) => void;
  isSubmitting: boolean;
}

const getServiceLevelStyle = (serviceLevel: number): string => {
  if (serviceLevel >= 0.99) return 'text-green-700 bg-green-50 font-semibold';
  if (serviceLevel >= 0.95) return 'text-yellow-800 bg-yellow-50 font-semibold';
  return 'text-red-700 bg-red-50 font-semibold';
};

const getInventoryStyle = (inventory: number): string => {
  if (inventory > 500) return 'text-amber-700 bg-amber-50 font-medium';
  if (inventory === 0) return 'text-gray-500';
  return 'text-gray-800';
};

export const PlanDecisionResults: React.FC<PlanDecisionResultsProps> = ({
  state,
  planSummary,
  getAnalysisValue,
  getAnalysisSetter,
  isSubmitting,
}) => {
  const planError = getCompletedProductionPlanError({ ...state }, 'historical-read');

  return (
    <ReportCard
      icon={<ClipboardList className="w-6 h-6 text-indigo-600" />}
      title="五、生产计划决策结果"
      analysisKey="decision"
      getAnalysisValue={getAnalysisValue}
      getAnalysisSetter={getAnalysisSetter}
      isSubmitting={isSubmitting}
    >
      <div className="space-y-4">
        {planError === null ? (
        <>
          <div
            className="overflow-x-auto"
            role="region"
            aria-label="生产计划决策结果表"
            tabIndex={0}
          >
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-100 text-gray-600 text-xs">
                <tr>
                  {['周期', '预测需求', '安全库存', '预测量', '计划生产 (投入量)', '期初库存', '产出量', '期末库存', '模拟缺货量', '计划内模拟服务水平'].map(h => <th key={h} className="p-2 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {state.production_mps_table.map((row, i) => (
                  <tr key={i} className="border-b hover:bg-gray-50 transition-colors">
                    <td className="p-2 font-medium">{row.period_label}</td>
                    <td className="p-2">{row.demand_forecast.toLocaleString()}</td>
                    <td className="p-2">{row.safety_stock.toLocaleString()}</td>
                    <td className="p-2">{row.forecast_quantity.toLocaleString()}</td>
                    <td className="p-2 font-medium">{row.planned_production.toLocaleString()}</td>
                    <td className="p-2">{row.beginning_inventory.toLocaleString()}</td>
                    <td className="p-2">{row.production_output.toLocaleString()}</td>
                    <td className={`p-2 rounded ${getInventoryStyle(row.ending_inventory)}`}>
                      {row.ending_inventory.toLocaleString()}
                    </td>
                    <td className="p-2">
                      {row.stockout > 0 ? (
                        <span className="text-red-700 font-semibold bg-red-50 px-2 py-1 rounded">
                          {row.stockout.toLocaleString()} ⚠️
                        </span>
                      ) : (
                        row.stockout
                      )}
                    </td>
                    <td className={`p-2 rounded ${getServiceLevelStyle(row.service_level)}`}>
                      {`${(row.service_level * 100).toFixed(1)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {planSummary && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-2">计划总体评估</h3>
              <div className="grid grid-cols-4 gap-4">
                <div className="bg-gray-50 p-4 rounded-lg">
                  <div className="text-xs text-gray-500">平均计划内模拟服务水平</div>
                  <div className="text-2xl font-bold text-indigo-600">
                    {(planSummary.avgServiceLevel * 100).toFixed(1)}%
                  </div>
                  <p className="text-xs text-gray-500 mt-1">各期数量指标的算术平均，不代表周期服务水平概率目标已达成。</p>
                </div>
                <div className="bg-gray-50 p-4 rounded-lg">
                  <div className="text-xs text-gray-500">累计模拟欠交（件·月）</div>
                  <div className={`text-2xl font-bold ${planSummary.totalStockout > 0 ? 'text-red-600' : 'text-green-600'}`}>
                    {planSummary.totalStockout.toLocaleString()}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">各月期末欠交之和；同一欠交跨月持续时重复计入，不代表不同需求的缺货件数。</p>
                </div>
                <div className="bg-gray-50 p-4 rounded-lg">
                  <div className="text-xs text-gray-500">平均期末库存</div>
                  <div className="text-2xl font-bold text-indigo-600">
                    {Math.round(planSummary.avgInventory).toLocaleString()}
                  </div>
                </div>
                <div className="bg-gray-50 p-4 rounded-lg">
                  <div className="text-xs text-gray-500">模拟缺货周期数</div>
                  <div className="text-2xl font-bold">
                    {planSummary.periodsWithStockout} / {planSummary.totalPeriods}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
          <div
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
          >
            生产计划数据不完整，暂不展示决策表。请返回生产计划页面重新生成并保存。
          </div>
        )}
      </div>
    </ReportCard>
  );
};
