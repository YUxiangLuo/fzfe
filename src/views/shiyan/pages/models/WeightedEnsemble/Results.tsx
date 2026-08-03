import React, { useState } from 'react';
import GuidedTrainingPanel from '../components/GuidedTrainingPanel';
import WeightsPieChart from '../components/WeightsPieChart';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';
import type { ModelJobProgressEvent } from '../hooks/useModelJob';

export interface ResultsProps {
  data: {
    weights: number[];
    model_names: string[];
    weight_diagnostics?: {
      residual_mse?: Record<string, number>;
      raw_weights?: Record<string, number>;
      reliability?: number;
      equal_weight_rmse?: number;
      selected_weight_rmse?: number;
      best_member?: { model_name?: string; rmse?: number };
    };
  } | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  guidedSession?: GuidedTrainingSession | null;
  onInitialize: () => void;
  onRunNextStep: () => void;
  currentProgress?: ModelJobProgressEvent | null;
  progressEvents?: ModelJobProgressEvent[];
}

const Results: React.FC<ResultsProps> = ({
  data,
  isLoading,
  error,
  onRetry,
  guidedSession,
  onInitialize,
  onRunNextStep,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'chart'>('chart');

  const modelIdToName: Record<string, string> = {
    ma: '移动平均法',
    es: '指数平滑法',
    arima: 'ARIMA 模型',
    lstm: 'LSTM 模型',
  };
  const getModelLabel = (id: string) =>
    modelIdToName[id] ?? '未识别的基础模型';

  const guidedPanel = (
    <GuidedTrainingPanel
      title="加权平均融合 - 分阶段训练"
      session={guidedSession ?? null}
      isLoading={isLoading}
      error={error}
      onInitialize={onInitialize}
      onRunNextStep={onRunNextStep}
      onRetry={onRetry}
    />
  );

  if (!data) {
    return (
      <div className="space-y-6">
        {guidedPanel}
        <p className="text-sm text-gray-600">完成全部训练阶段后会显示权重结果。</p>
      </div>
    );
  }

  const chartData = data.model_names.map((id, index) => ({
    name: getModelLabel(id),
    value: data.weights?.[index] ?? 0,
  }));

  return (
    <div className="space-y-6">
      {guidedPanel}
      <div className="flex justify-between items-center">
        <h3 className="text-2xl font-bold text-gray-800">加权平均融合 - 计算结果</h3>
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
        <div>
          <h4 className="text-lg font-semibold text-gray-800 mb-3">各模型权重分布</h4>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 bg-white rounded-lg shadow-sm border border-gray-200">
              <thead className="bg-gradient-to-r from-purple-50 to-pink-50">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-purple-200">
                    模型名称
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-bold text-gray-700 border-b-2 border-purple-200">
                    权重
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-100">
                {data.model_names?.map((id, index) => (
                  <tr key={id} className="hover:bg-purple-50 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap text-base text-gray-800 font-medium">
                      {getModelLabel(id)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-base text-center text-purple-600 font-bold">
                      {(data.weights?.[index] != null ? data.weights[index] * 100 : 0).toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div>
          <h4 className="text-lg font-semibold text-gray-800 mb-3 text-center">各模型权重分布</h4>
          <WeightsPieChart data={chartData} />
        </div>
      )}

      <div className="p-5 bg-purple-50 rounded-lg border border-purple-200">
        <p className="text-gray-700 text-base leading-relaxed">
          以上结果展示各成员的固定权重。系统先按内部时间选择段的残差 MSE 倒数计算候选权重，再根据选择样本数向等权组合收缩；选择证据越少，收缩越强。因此高权重只表示该成员在这段内部选择中相对较好，不代表它在统一评估区间或未来一定最好。
        </p>
      </div>

      {data.weight_diagnostics && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h4 className="text-lg font-semibold text-slate-900">权重选择诊断</h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded bg-slate-50 p-3">
              <div className="text-xs text-slate-500">样本可靠度系数 ρ</div>
              <div className="mt-1 font-mono text-lg">
                {typeof data.weight_diagnostics.reliability === 'number'
                  ? data.weight_diagnostics.reliability.toFixed(3)
                  : '—'}
              </div>
            </div>
            <div className="rounded bg-slate-50 p-3">
              <div className="text-xs text-slate-500">等权组合内部选择段 RMSE</div>
              <div className="mt-1 font-mono text-lg">
                {typeof data.weight_diagnostics.equal_weight_rmse === 'number'
                  ? data.weight_diagnostics.equal_weight_rmse.toFixed(3)
                  : '—'}
              </div>
            </div>
            <div className="rounded bg-slate-50 p-3">
              <div className="text-xs text-slate-500">收缩权重内部选择段 RMSE</div>
              <div className="mt-1 font-mono text-lg">
                {typeof data.weight_diagnostics.selected_weight_rmse === 'number'
                  ? data.weight_diagnostics.selected_weight_rmse.toFixed(3)
                  : '—'}
              </div>
            </div>
            <div className="rounded bg-slate-50 p-3">
              <div className="text-xs text-slate-500">选择段最佳单成员</div>
              <div className="mt-1 text-sm font-semibold">
                {data.weight_diagnostics.best_member?.model_name
                  ? `${getModelLabel(data.weight_diagnostics.best_member.model_name)}；RMSE ${
                    data.weight_diagnostics.best_member.rmse?.toFixed(3) ?? '—'
                  }`
                  : '—'}
              </div>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            以上均来自内部选择段，只用于解释权重如何选出；ρ 越接近 1，候选权重向等权组合收缩得越少。选择后校准段另行估计经验范围，统一评估区间不参与权重或校准。
          </p>
        </div>
      )}
    </div>
  );
};

export default Results;
