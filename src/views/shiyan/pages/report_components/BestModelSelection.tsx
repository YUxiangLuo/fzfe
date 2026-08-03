import React from 'react';
import { TrendingUp } from 'lucide-react';
import { ReportCard } from './ReportCard';
import type { ExperimentState, ModelMetrics, SelectedBestModel } from '../../contexts/ExperimentContext.zustand';
import {
  calculateRmseSkill,
  type BaselineEvaluationSummary,
} from '../../utils/evaluationBaselines';

interface BestModelSelectionProps {
  state: ExperimentState;
  bestModelMetrics: ModelMetrics | null;
  baselineEvaluation: BaselineEvaluationSummary | null;
  getAnalysisValue: (key: string) => string;
  getAnalysisSetter: (key: string) => (value: string) => void;
  isSubmitting: boolean;
  renderValue: (
    value: string | number | null | undefined,
    emptyLabel?: string,
  ) => React.ReactNode;
}

const modelDisplayNames: Record<SelectedBestModel, string> = {
  ma: '移动平均',
  exp: '指数平滑',
  arima: 'ARIMA 模型',
  lstm: 'LSTM 模型',
  ensemble_weighted: '加权平均融合',
  ensemble_boosting: 'Boosting 融合',
  ensemble_stacking: 'Stacking 融合',
};

export const BestModelSelection: React.FC<BestModelSelectionProps> = ({
  state,
  bestModelMetrics,
  baselineEvaluation,
  getAnalysisValue,
  getAnalysisSetter,
  isSubmitting,
  renderValue,
}) => {
  const skill = calculateRmseSkill(
    bestModelMetrics ?? { rmse: null },
    baselineEvaluation?.best.rmse,
  );

  return (
    <ReportCard
    icon={<TrendingUp className="w-6 h-6 text-green-600" />}
    title="三、后续使用模型选择"
    analysisKey="selection"
    getAnalysisValue={getAnalysisValue}
    getAnalysisSetter={getAnalysisSetter}
    isSubmitting={isSubmitting}
    >
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-950" role="note">
        所选模型及下列指标来自外层选择评估集。它们是后续生产预测的选模依据，不是独立最终测试结论。
      </div>
      <table className="w-full text-sm text-left text-gray-700">
      <tbody>
        <tr className="border-b">
          <td className="py-2 font-medium text-gray-500 w-1/4">选定模型</td>
          <td className="py-2 font-semibold">
            {renderValue(state.selected_best_model ? modelDisplayNames[state.selected_best_model] : null)}
          </td>
        </tr>
        <tr className="border-b">
          <td className="py-2 font-medium text-gray-500">RMSE</td>
          <td className="py-2 font-semibold">{renderValue(bestModelMetrics?.rmse?.toFixed(4), '不适用')}</td>
        </tr>
        <tr className="border-b">
          <td className="py-2 font-medium text-gray-500">MAE</td>
          <td className="py-2 font-semibold">{renderValue(bestModelMetrics?.mae?.toFixed(4), '不适用')}</td>
        </tr>
        <tr>
          <td className="py-2 font-medium text-gray-500">R²（辅助）</td>
          <td className="py-2 font-semibold">{renderValue(bestModelMetrics?.r2?.toFixed(4), '不适用')}</td>
        </tr>
        <tr className="border-t">
          <td className="py-2 font-medium text-gray-500">最佳简单基线</td>
          <td className="py-2 font-semibold">
            {baselineEvaluation
              ? `${baselineEvaluation.best.label}（RMSE ${baselineEvaluation.best.rmse.toFixed(4)}）`
              : '不适用'}
          </td>
        </tr>
        <tr>
          <td className="py-2 font-medium text-gray-500">RMSE 相对改进率</td>
          <td className={`py-2 font-semibold ${skill !== null && skill > 0 ? 'text-emerald-700' : 'text-amber-800'}`}>
            {skill === null ? '不适用' : `${(skill * 100).toFixed(2)}%`}
          </td>
        </tr>
      </tbody>
      </table>
    </ReportCard>
  );
};
