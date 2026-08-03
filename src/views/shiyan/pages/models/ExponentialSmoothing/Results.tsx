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
    alphaComparison?: {
      scope?: string;
      selected_alpha?: number;
      validation_count?: number;
      best_alpha_by_rmse?: number;
      candidates?: Array<{
        alpha?: number;
        selected?: boolean;
        rmse?: number;
        mae?: number;
      }>;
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

  const guidedPanel = (
    <GuidedTrainingPanel
      title="指数平滑法 - 分阶段训练"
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
      {data.alphaComparison && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 p-5">
          <h4 className="font-bold text-slate-900">α 教学对比（训练尾部时间留出）</h4>
          {data.alphaComparison.candidates?.length ? (
            <>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-violet-200 text-left">
                      <th className="py-2">α</th>
                      <th className="py-2">RMSE</th>
                      <th className="py-2">MAE</th>
                      <th className="py-2">说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.alphaComparison.candidates.map((candidate) => (
                      <tr key={candidate.alpha} className="border-b border-violet-100 last:border-0">
                        <td className="py-2">{candidate.alpha ?? '—'}</td>
                        <td className="py-2">
                          {typeof candidate.rmse === 'number' ? candidate.rmse.toFixed(4) : '—'}
                        </td>
                        <td className="py-2">
                          {typeof candidate.mae === 'number' ? candidate.mae.toFixed(4) : '—'}
                        </td>
                        <td className="py-2">
                          {candidate.selected
                            ? (
                              candidate.alpha === data.alphaComparison?.best_alpha_by_rmse
                                ? '本次输入；本留出段最低 RMSE'
                                : '本次输入'
                            )
                            : (
                              candidate.alpha === data.alphaComparison?.best_alpha_by_rmse
                                ? '本留出段最低 RMSE'
                                : '参考值'
                            )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-600">
                比较使用训练区间末尾 n = {data.alphaComparison.validation_count ?? '—'} 个点，不读取统一评估区间，也不会自动替换学生选择的 α。
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-amber-800">
              训练历史不足，无法再切出满足要求的 α 教学比较留出段。
            </p>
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
          title="指数平滑法 - 计算结果"
          predictions={data.predictions}
        />
      ) : (
        <PredictionChart data={data.predictions} />
      )}
    </div>
  );
};

export default Results;
