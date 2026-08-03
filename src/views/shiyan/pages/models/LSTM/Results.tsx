import React, { useState } from 'react';
import PredictionResultsTable from '../components/PredictionResultsTable';
import PredictionChart from '../components/PredictionChart';
import GuidedTrainingPanel from '../components/GuidedTrainingPanel';
import OuterSelectionAssessmentNote from '../components/OuterSelectionAssessmentNote';
import type { ModelJobProgressEvent } from '../hooks/useModelJob';
import type { GuidedTrainingSession } from '../../../services/guidedTraining';

export interface ResultsProps {
  data: {
    predictions: { date: string; actual: number; predicted: number | null }[];
    metrics: { rmse: number; mae: number; r2: number };
    trainingRegime?: string | null;
    trainingMetadata?: {
      regime?: string;
      look_back?: number;
      units?: number;
      parameter_count?: number;
      parameter_budget?: number;
      batch_size?: number;
      max_epochs?: number;
      epochs_ran?: number;
      windows?: number;
      validation_windows?: number;
      purge_windows?: number;
      feature_keys?: string[];
      random_seed?: number;
      seed_runs?: number;
      stability_note?: string;
      seed_stability?: {
        scope?: string;
        run_count?: number;
        seeds?: number[];
        validation_rmse_mean?: number;
        validation_rmse_std?: number;
        validation_mae_mean?: number;
        validation_mae_std?: number;
        runs?: Array<{
          seed?: number;
          epochs_ran?: number;
          validation_rmse?: number;
          validation_mae?: number;
        }>;
      } | null;
    } | null;
  } | null;
  guidedSession?: GuidedTrainingSession | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onInitialize?: () => void;
  onRunNextStep?: () => void;
  currentProgress?: ModelJobProgressEvent | null;
  progressEvents?: ModelJobProgressEvent[];
}

const Results: React.FC<ResultsProps> = ({
  data,
  guidedSession,
  isLoading,
  error,
  onRetry,
  onInitialize,
  onRunNextStep,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'chart'>('table');
  const trainingRegime = data?.trainingRegime ?? data?.trainingMetadata?.regime ?? null;
  const trainingRegimeLabel = trainingRegime === 'teaching_demo'
    ? '教学演示模式'
    : trainingRegime === 'standard'
      ? '标准训练模式'
      : '未提供';
  const stabilityRunCount = data?.trainingMetadata?.seed_stability?.run_count
    ?? data?.trainingMetadata?.seed_runs
    ?? data?.trainingMetadata?.seed_stability?.seeds?.length
    ?? '—';

  const guidedPanel = (
    <GuidedTrainingPanel
      title="LSTM 模型 - 分阶段训练"
      session={guidedSession ?? null}
      isLoading={isLoading}
      error={error}
      onInitialize={onInitialize ?? (() => {})}
      onRunNextStep={onRunNextStep ?? (() => {})}
      onRetry={onRetry}
    />
  );

  if (!data) {
    return guidedPanel;
  }

  return (
    <div className="space-y-6">
      {guidedPanel}
      <OuterSelectionAssessmentNote />
      {data.trainingMetadata && (
        <div className={`rounded-xl border p-5 ${
          trainingRegime === 'teaching_demo'
            ? 'border-amber-300 bg-amber-50'
            : 'border-sky-200 bg-sky-50'
        }`}>
          <h4 className="text-lg font-bold text-slate-900">LSTM 训练模式与内部配置</h4>
          <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2 lg:grid-cols-4">
            <div>模式：{trainingRegimeLabel}</div>
            <div>回看窗口：{data.trainingMetadata.look_back ?? '—'}</div>
            <div>隐藏单元：{data.trainingMetadata.units ?? '—'}</div>
            <div>训练轮数：{data.trainingMetadata.epochs_ran ?? '—'}；上限：{data.trainingMetadata.max_epochs ?? '—'}</div>
            <div>监督窗口：{data.trainingMetadata.windows ?? '—'}</div>
            <div>验证窗口：{data.trainingMetadata.validation_windows ?? '—'}</div>
            <div>隔离窗口：{data.trainingMetadata.purge_windows ?? '—'}</div>
            <div>参数量：{data.trainingMetadata.parameter_count ?? '—'}；预算上限：{data.trainingMetadata.parameter_budget ?? '—'}</div>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-600">
            目标销量历史：自动包含；附加特征：{data.trainingMetadata.feature_keys?.join('、') || '未选择'}；随机种子：{data.trainingMetadata.random_seed ?? '—'}；稳定性诊断运行数：{stabilityRunCount}。
            {trainingRegime === 'teaching_demo'
              ? ' 当前未留出用于早停和不确定性校准的内部时间验证段，结果只作小样本教学演示。'
              : trainingRegime === 'standard'
                ? ' 当前为标准训练模式；单独留出的内部时间验证段同时用于选择训练轮数和生成残差诊断。最终模型使用上方所示随机种子的验证结果选择训练轮数，其余随机种子仅用于稳定性诊断。'
                : ' 当前产物未提供训练模式标记，请不要据此推断是否留出了内部时间验证段。'}
          </p>
          {data.trainingMetadata.seed_stability && (
            <div className="mt-3 rounded-lg border border-sky-200 bg-white/70 p-3 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">
                多随机种子的内部时间验证稳定性（{stabilityRunCount} 次）
              </div>
              <div className="mt-1">
                随机种子：{data.trainingMetadata.seed_stability.seeds?.join('、') || '—'}；
                RMSE 均值 ± 标准差：
                {typeof data.trainingMetadata.seed_stability.validation_rmse_mean === 'number'
                  ? data.trainingMetadata.seed_stability.validation_rmse_mean.toFixed(4)
                  : '—'}
                {' ± '}
                {typeof data.trainingMetadata.seed_stability.validation_rmse_std === 'number'
                  ? data.trainingMetadata.seed_stability.validation_rmse_std.toFixed(4)
                  : '—'}；
                MAE 均值 ± 标准差：
                {typeof data.trainingMetadata.seed_stability.validation_mae_mean === 'number'
                  ? data.trainingMetadata.seed_stability.validation_mae_mean.toFixed(4)
                  : '—'}
                {' ± '}
                {typeof data.trainingMetadata.seed_stability.validation_mae_std === 'number'
                  ? data.trainingMetadata.seed_stability.validation_mae_std.toFixed(4)
                  : '—'}。
              </div>
            </div>
          )}
        </div>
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

      {viewMode === 'table' ? (
        <PredictionResultsTable
          title="LSTM 模型 - 计算结果"
          predictions={data.predictions}
        />
      ) : (
        <PredictionChart data={data.predictions} />
      )}
    </div>
  );
};

export default Results;
