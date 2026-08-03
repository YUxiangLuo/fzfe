import React, { useState } from 'react';
import PredictionResultsTable from '../components/PredictionResultsTable';
import GuidedTrainingPanel from '../components/GuidedTrainingPanel';
import PredictionChart from '../components/PredictionChart';
import OuterSelectionAssessmentNote from '../components/OuterSelectionAssessmentNote';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';
import type { ModelJobProgressEvent } from '../hooks/useModelJob';
import { isNoPostLineSearchShrinkagePolicy } from '../../../utils/modelObservability';

export interface ResultsProps {
  data: {
    predictions: { date: string; actual: number; predicted: number | null }[];
    metrics: { rmse: number; mae: number; r2: number };
    baseline?: {
      kind?: string;
      label?: string;
      seasonal_period?: number | null;
    };
    model_chain?: string[];
    stage_coefficients?: number[];
    search_summary?: Record<string, unknown>;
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

const BASELINE_LABELS: Record<string, string> = {
  mean: '训练均值基线',
  naive: '上一期延续基线',
  seasonal_naive: '同季延续基线',
  zero: '零值基线',
  'Naïve（最后观测值）': '上一期延续基线',
  'Seasonal naïve': '同季延续基线',
};

const getBaselineLabel = (
  baseline?: NonNullable<ResultsProps['data']>['baseline'],
) => {
  if (!baseline) return '未提供第 0 阶段基线';
  if (baseline.kind && BASELINE_LABELS[baseline.kind]) {
    return BASELINE_LABELS[baseline.kind];
  }
  if (baseline.label && BASELINE_LABELS[baseline.label]) {
    return BASELINE_LABELS[baseline.label];
  }
  return '未识别的第 0 阶段基线';
};

const ModelChainSummary: React.FC<{
  baseline?: NonNullable<ResultsProps['data']>['baseline'];
  modelChain: string[];
  stageCoefficients: number[];
  usesFullLineSearchCoefficient: boolean;
}> = ({ baseline, modelChain, stageCoefficients, usesFullLineSearchCoefficient }) => {
  if (modelChain.length !== stageCoefficients.length) return null;

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-5">
      <h4 className="text-lg font-semibold text-gray-800">第 0 阶段与最终残差提升模型链</h4>
      <p className="mt-1 text-sm leading-6 text-gray-600">
        第 0 阶段是可独立保存和预测的简单基线；后续阶段仅拟合有正有负的残差。以下系数来自完整训练区间重拟合。
      </p>
      {usesFullLineSearchCoefficient && (
        <p className="mt-2 text-sm leading-6 text-gray-600">
          系统完整应用每个阶段由非负线搜索得到的系数 γ；线搜索之后不再乘额外收缩因子（因子为 1.0）。
        </p>
      )}
      <div className="mt-4 rounded-md border border-amber-200 bg-white px-4 py-3 text-sm">
        <span className="font-medium">第 0 阶段：</span>
        {getBaselineLabel(baseline)}
      </div>
      {modelChain.length === 0 && (
        <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">
          没有残差候选达到最小改善阈值。本次“空链”是有效结果：保留第 0 阶段基线，而不是训练失败。
        </div>
      )}
      <ol className="mt-4 space-y-2">
        {modelChain.map((modelName, index) => (
          <li key={`${modelName}-${index}`} className="flex items-center justify-between rounded-md bg-white px-4 py-3 text-sm shadow-sm">
            <span className="font-medium text-gray-800">
              第 {index + 1} 阶段：{BASE_MODEL_LABELS[modelName] ?? '未识别的基础模型'}
            </span>
            <span className="font-mono text-amber-800">γ = {stageCoefficients[index]!.toFixed(4)}</span>
          </li>
        ))}
      </ol>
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
  const postLineSearchShrinkage = data?.search_summary?.post_line_search_shrinkage;
  const usesFullLineSearchCoefficient = isNoPostLineSearchShrinkagePolicy(
    postLineSearchShrinkage,
  );

  const guidedPanel = (
    <GuidedTrainingPanel
      title="Boosting 融合 - 分阶段训练"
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
      {data.model_chain && data.stage_coefficients && (
        <ModelChainSummary
          baseline={data.baseline}
          modelChain={data.model_chain}
          stageCoefficients={data.stage_coefficients}
          usesFullLineSearchCoefficient={usesFullLineSearchCoefficient}
        />
      )}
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
          title="Boosting 融合 - 计算结果"
          predictions={data.predictions}
        />
      ) : (
        <PredictionChart data={data.predictions} />
      )}
    </div>
  );
};

export default Results;
