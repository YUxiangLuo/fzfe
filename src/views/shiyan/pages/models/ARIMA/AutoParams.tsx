import React, { useState } from 'react';
import PredictionChart from '../components/PredictionChart';
import PredictionResultsTable from '../components/PredictionResultsTable';
import GuidedTrainingPanel from '../components/GuidedTrainingPanel';
import OuterSelectionAssessmentNote from '../components/OuterSelectionAssessmentNote';
import type { ModelJobProgressEvent } from '../hooks/useModelJob';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';
import type { ArimaModelSpec } from '../resultAlignment';

const ARIMA_TREND_LABELS: Record<string, string> = {
  n: '不含趋势项',
  c: '常数项',
  t: '线性趋势项',
  ct: '常数项与线性趋势项',
};

const formatTrend = (trend: string | null): string => {
  if (trend === null || trend.length === 0) {
    return '未单独指定（由截距设置决定）';
  }
  return ARIMA_TREND_LABELS[trend] ?? '已指定自定义趋势项';
};

interface AutoParamsProps {
  view: 'params' | 'results';
  data: {
    predictions: { date: string; actual: number; predicted: number | null }[];
    metrics: { rmse: number; mae: number; r2: number };
    order: { p: number; d: number; q: number };
    modelSpec?: ArimaModelSpec;
    convergenceBoundaryCase?: boolean;
  } | null;
  guidedSession?: GuidedTrainingSession | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onInitialize?: () => void;
  onRunNextStep?: () => void;
  onShowInformationCriteriaInfo: () => void;
  currentProgress?: ModelJobProgressEvent | null;
  progressEvents?: ModelJobProgressEvent[];
}

const AutoParams: React.FC<AutoParamsProps> = ({
  view,
  data,
  guidedSession,
  isLoading,
  error,
  onRetry,
  onInitialize,
  onRunNextStep,
  onShowInformationCriteriaInfo,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'chart'>('table');

  const guidedPanel = (
    <GuidedTrainingPanel
      title="ARIMA p、q 逐步搜索 - 分阶段训练"
      session={guidedSession ?? null}
      isLoading={isLoading}
      error={error}
      onInitialize={onInitialize ?? (() => {})}
      onRunNextStep={onRunNextStep ?? (() => {})}
      onRetry={onRetry}
    />
  );

  const convergenceBoundaryNotice = data?.convergenceBoundaryCase ? (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-5 text-amber-950" role="status">
      <h4 className="font-semibold">确定性拟合边界</h4>
      <p className="mt-1 text-sm leading-relaxed">
        该 ARIMA(0,d,0) 的创新波动接近 0，优化器没有报告常规随机模型收敛。系统仅将其有限预测作为确定性教学案例接受；不要把它解释为一般随机 ARIMA 已正常收敛。
      </p>
    </div>
  ) : null;

  if (!data) {
    return guidedPanel;
  }

  // View 1: Parameters table (p, d, q)
  if (view === 'params') {
    return (
      <div className="flex flex-col h-full">
        <div className="flex-1 space-y-6">
          {guidedPanel}
          {convergenceBoundaryNotice}
          <div>
            <h3 className="text-2xl font-bold text-gray-800 mb-4">ARIMA 模型 - p、q 逐步搜索结果</h3>
          </div>

          <div className="p-6 bg-gradient-to-br from-green-50 to-emerald-50 rounded-lg border border-green-200 shadow-sm">
            <h4 className="text-lg font-semibold text-gray-800 mb-2">本次选定阶数</h4>
            <p className="mb-4 text-sm text-gray-700">
              差分阶数 d 来自上一页选择；系统根据差分后有效训练点数限制 p、q 范围，执行一次以 AICc 为目标的逐步搜索，并检查胜出模型的收敛状态与残差诊断。该过程不是穷举全部组合。
            </p>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 bg-white rounded-lg shadow-sm">
                <thead className="bg-gradient-to-r from-blue-50 to-indigo-50">
                  <tr>
                    <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                      AR 参数 p
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                      差分阶数 d
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                      MA 参数 q
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-100">
                  <tr className="hover:bg-blue-50 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap text-base font-semibold text-blue-600">
                      {data.order.p}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-base font-semibold text-indigo-600">
                      {data.order.d}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-base font-semibold text-purple-600">
                      {data.order.q}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-4 text-base text-gray-700">
              选定模型：<span className="font-bold text-blue-700">ARIMA({data.order.p}, {data.order.d}, {data.order.q})</span>
            </p>
            {data.modelSpec && (
              <div className="mt-4 grid gap-3 rounded-lg border border-blue-100 bg-white p-4 text-sm text-gray-700 sm:grid-cols-2">
                <p>
                  <span className="font-semibold text-gray-800">截距或漂移项：</span>
                  {data.modelSpec.withIntercept
                    ? data.order.d === 0
                      ? '包含原序列截距项'
                      : data.order.d === 1
                        ? '包含差分方程常数项（对应原序列线性漂移）'
                        : '包含差分方程常数项（高阶差分时不能简单解释为线性漂移）'
                    : '不包含'}
                </p>
                <p>
                  <span className="font-semibold text-gray-800">趋势设定：</span>
                  {formatTrend(data.modelSpec.trend)}
                </p>
              </div>
            )}
          </div>
        </div>
        <div>
          <button
            onClick={onShowInformationCriteriaInfo}
            className="px-5 py-2 bg-gray-200 text-gray-700 font-medium rounded-md hover:bg-gray-300 transition-colors text-sm"
          >
            了解 AIC、AICc 与 BIC
          </button>
        </div>
      </div>
    );
  }

  // View 2: Predictions table (date, actual, predicted, accuracy)
  return (
    <div className="space-y-6">
      {guidedPanel}
      {convergenceBoundaryNotice}
      <OuterSelectionAssessmentNote />
      <div className="flex justify-between items-center">
        <h3 className="text-2xl font-bold text-gray-800">ARIMA 模型 - 预测结果</h3>
        <div>
          <button
            onClick={() => setViewMode('table')}
            className={`px-4 py-2 text-sm font-medium rounded-l-lg ${viewMode === 'table' ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700'}`}
          >
            表格
          </button>
          <button
            onClick={() => setViewMode('chart')}
            className={`px-4 py-2 text-sm font-medium rounded-r-lg ${viewMode === 'chart' ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700'}`}
          >
            图表
          </button>
        </div>
      </div>

      {viewMode === 'table' ? (
        <PredictionResultsTable
          title="ARIMA 模型 - 预测明细与区间"
          predictions={data.predictions}
        />
      ) : (
        <PredictionChart
          data={data.predictions}
          intervalLabel="模型给出的名义 95% 预测区间"
        />
      )}
    </div>
  );
};

export default AutoParams;
