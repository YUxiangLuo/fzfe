import React, { useState } from 'react';
import PredictionResultsTable from '../components/PredictionResultsTable';
import GuidedTrainingPanel from '../components/GuidedTrainingPanel';
import PredictionChart from '../components/PredictionChart';
import OuterSelectionAssessmentNote from '../components/OuterSelectionAssessmentNote';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';
import type { ModelJobProgressEvent } from '../hooks/useModelJob';

export interface ResultsProps {
  data: {
    predictions: { date: string; actual: number; predicted: number | null }[];
    metrics: { rmse: number; mae: number; r2: number };
    meta_model?: {
      kind?: string;
      strategy?: string;
      model_names?: string[];
      coefficients?: number[];
      coefficient_sum?: number;
      residual_norm?: number;
      training_strategy?: string;
      oof_fold_count?: number;
      oof_row_count?: number;
      recommended_min_oof_rows?: number;
      teaching_demo?: boolean;
      condition_number?: number | null;
      max_abs_member_correlation?: number | null;
      regularized?: boolean;
      regularization_strength?: number;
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

const BASE_MODEL_LABELS: Record<string, string> = {
  ma: '移动平均（MA）',
  es: '一次指数平滑（ES）',
  arima: 'ARIMA',
  lstm: 'LSTM',
};

const MetaModelSummary: React.FC<{ metaModel: NonNullable<NonNullable<ResultsProps['data']>['meta_model']> }> = ({ metaModel }) => {
  const modelNames = metaModel.model_names ?? [];
  const coefficients = metaModel.coefficients ?? [];

  if (modelNames.length === 0 || coefficients.length !== modelNames.length) {
    return null;
  }

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        <p className="text-sm font-semibold text-gray-700">
          NNLS 元模型系数（非负、未归一化）
        </p>
        <p className="mt-1 text-xs text-gray-500">
          系数由扩展窗口滚动起点折外预测学习，不要求总和为 1；每个折外预测点的成员只能看到该点以前的数据。它们是当前线性组合的系数，不是特征重要性或因果贡献。
        </p>
        <ul className="mt-2 space-y-1">
          {modelNames.map((name, index) => (
            <li key={name} className="flex items-center justify-between text-sm text-gray-600">
              <span>{BASE_MODEL_LABELS[name] ?? '未识别的基础模型'}</span>
              <span className="font-mono">{Number(coefficients[index]).toFixed(4)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 grid gap-2 border-t border-gray-100 pt-3 text-xs text-gray-600 sm:grid-cols-2">
          <div>系数和：{Number(metaModel.coefficient_sum ?? coefficients.reduce((sum, value) => sum + Number(value), 0)).toFixed(4)}</div>
          <div>折外预测：n = {metaModel.oof_row_count ?? '—'}，{metaModel.oof_fold_count ?? '—'} 折</div>
          <div>条件数：{typeof metaModel.condition_number === 'number' ? metaModel.condition_number.toFixed(2) : '不可稳定估计'}</div>
          <div>成员最大绝对相关：{typeof metaModel.max_abs_member_correlation === 'number' ? metaModel.max_abs_member_correlation.toFixed(3) : '—'}</div>
          <div>
            共线稳定策略：{metaModel.regularized
              ? `带 L2 岭式稳定项的 NNLS（λ = ${Number(metaModel.regularization_strength ?? 0).toExponential(2)}）`
              : '标准 NNLS'}
          </div>
        </div>
        {metaModel.regularized && (
          <div className="mt-3 rounded border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900">
            折外成员预测高度相关或矩阵接近奇异，系统已自动加入尺度化 L2 岭式稳定项，并继续保持系数非负。
          </div>
        )}
        {metaModel.teaching_demo && (
          <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
            当前折外预测样本 n = {metaModel.oof_row_count ?? '—'}，低于教学稳定性参考值 {metaModel.recommended_min_oof_rows ?? '—'}。点预测可以用于演示，但系数可能不稳定；请同时比较加权平均、等权组合与简单基线。
          </div>
        )}
      </div>
    </div>
  );
};

const Results: React.FC<ResultsProps> = ({
  data,
  isLoading,
  error,
  onRetry,
  guidedSession,
  onInitialize,
  onRunNextStep,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'chart'>('table');

  const guidedPanel = (
    <GuidedTrainingPanel
      title="Stacking 融合 - 分阶段训练"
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
        <p className="text-sm text-gray-600">完成全部训练阶段后会显示预测结果。</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {guidedPanel}
      {data.meta_model && <MetaModelSummary metaModel={data.meta_model} />}
      <div className="flex justify-end">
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

      <OuterSelectionAssessmentNote />

      {viewMode === 'table' ? (
        <PredictionResultsTable
          title="Stacking 融合 - 计算结果"
          predictions={data.predictions}
        />
      ) : (
        <PredictionChart data={data.predictions} />
      )}
    </div>
  );
};

export default Results;
