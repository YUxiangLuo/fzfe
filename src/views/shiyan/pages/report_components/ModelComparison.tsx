import React from 'react';
import { Brain } from 'lucide-react';
import { ReportCard } from './ReportCard';
import type { ReportModelSummary } from '../../utils/reportBuilder';
import {
  calculateRmseSkill,
  type BaselineEvaluationSummary,
} from '../../utils/evaluationBaselines';

interface ModelComparisonProps {
  allModels: ReportModelSummary[];
  baselineEvaluation: BaselineEvaluationSummary | null;
  getAnalysisValue: (key: string) => string;
  getAnalysisSetter: (key: string) => (value: string) => void;
  isSubmitting: boolean;
  renderValue: (
    value: string | number | null | undefined,
    emptyLabel?: string,
  ) => React.ReactNode;
}

export const ModelComparison: React.FC<ModelComparisonProps> = ({
  allModels,
  baselineEvaluation,
  getAnalysisValue,
  getAnalysisSetter,
  isSubmitting,
  renderValue,
}) => {
  const bestBaselineRmse = baselineEvaluation?.best.rmse ?? null;

  return (
    <ReportCard
      icon={<Brain className="w-6 h-6 text-purple-600" />}
      title="二、模型性能对比"
      analysisKey="comparison"
      getAnalysisValue={getAnalysisValue}
      getAnalysisSetter={getAnalysisSetter}
      isSubmitting={isSubmitting}
    >
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-950" role="note">
        本节使用的是<strong>外层选择评估集</strong>：这些靠后的历史实际值用于比较并选择后续模型，
        因此冠军分数可能带有选择乐观偏差，不等同于模型选定后仍未使用的独立最终测试成绩。
      </div>

      {baselineEvaluation ? (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-gray-800">同一外层选择评估集上的简单基线</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="p-3 font-semibold">基线</th>
                  <th className="p-3 font-semibold">RMSE</th>
                  <th className="p-3 font-semibold">MAE</th>
                </tr>
              </thead>
              <tbody>
                {baselineEvaluation.baselines.map((baseline) => (
                  <tr key={baseline.kind} className="border-b">
                    <td className="p-3 font-medium">
                      {baseline.label}{baseline.kind === baselineEvaluation.best.kind ? '（最佳基线）' : ''}
                    </td>
                    <td className="p-3">{baseline.rmse.toFixed(4)}</td>
                    <td className="p-3">{baseline.mae.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          当前数据窗口不足，无法在同一外层选择评估集上复算简单基线。
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-gray-100 text-gray-600">
            <tr>
              <th className="p-3 font-semibold">模型</th>
              <th className="p-3 font-semibold">参数</th>
              <th className="p-3 font-semibold">RMSE</th>
              <th className="p-3 font-semibold">MAE</th>
              <th className="p-3 font-semibold">R²（辅助）</th>
              <th className="p-3 font-semibold">RMSE 相对改进率</th>
            </tr>
          </thead>
          <tbody>
            {allModels.map((model) => {
              const skill = calculateRmseSkill(model, bestBaselineRmse);
              return (
                <tr key={model.name} className="border-b">
                  <td className="p-3 font-medium">{model.name}</td>
                  <td className="p-3 font-mono text-xs">{model.params}</td>
                  <td className="p-3">{renderValue(model.rmse?.toFixed(4), '不适用')}</td>
                  <td className="p-3">{renderValue(model.mae?.toFixed(4), '不适用')}</td>
                  <td className="p-3">{renderValue(model.r2?.toFixed(4), '不适用')}</td>
                  <td className={`p-3 font-semibold ${skill !== null && skill > 0 ? 'text-emerald-700' : 'text-amber-800'}`}>
                    {skill === null ? '不适用' : `${(skill * 100).toFixed(2)}%`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs leading-5 text-gray-500">
        RMSE 相对改进率 = 1 − 模型 RMSE / 最佳基线 RMSE；正值表示模型在当前外层选择评估集上优于最佳简单基线，不能单独证明未来泛化优势。
      </p>
    </ReportCard>
  );
};
