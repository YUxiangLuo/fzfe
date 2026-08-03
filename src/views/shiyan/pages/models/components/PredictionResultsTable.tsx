import React from 'react';
import { CALIBRATION_SOURCE_LABELS } from '../../../utils/uncertaintyVocabulary';

interface Prediction {
  date: string;
  actual: number;
  predicted: number | null;
  stdDev?: number | null;
  uncertaintySource?: 'model' | 'empirical' | 'fallback' | null;
  uncertaintyReason?: string | null;
  calibrationSource?: string | null;
  intervalLower?: number | null;
  intervalUpper?: number | null;
  intervalLevel?: number | null;
  intervalKind?: string | null;
  coverageClaim?: 'model_nominal' | 'none' | null;
  upperErrorP99?: number | null;
  calibrationMeanError?: number | null;
  calibrationCount?: number | null;
  biasDiagnosticSource?: string | null;
}

interface PredictionResultsTableProps {
  title: string;
  predictions: Prediction[];
  showAccuracy?: boolean;
}

export const formatPredictionAccuracy = (
  actual: number,
  predicted: number | null,
): string => {
  if (predicted === null || actual === 0) return '不适用';
  const accuracy = (1 - Math.abs(actual - predicted) / Math.abs(actual)) * 100;
  return `${accuracy.toFixed(2)}%`;
};

export const getPredictionAccuracyClassName = (
  actual: number,
  predicted: number | null,
): string => {
  if (predicted === null || actual === 0) return 'bg-gray-100 text-gray-600';
  const accuracy = (1 - Math.abs(actual - predicted) / Math.abs(actual)) * 100;

  if (accuracy >= 85) return 'bg-green-50 text-green-700 font-semibold';
  if (accuracy >= 70) return 'bg-blue-50 text-blue-700 font-semibold';
  if (accuracy >= 60) return 'bg-yellow-50 text-yellow-700 font-semibold';
  return 'bg-red-50 text-red-700 font-semibold';
};

const uncertaintySourceLabels: Record<string, string> = {
  model: '模型预测分布',
  empirical: '经验残差估计',
  fallback: '正态近似回退',
};

const uncertaintyReasonLabels: Record<string, string> = {
  first_difference_scale: '一阶差分尺度',
  first_difference_rms_floor: '稳定趋势差分均方根',
  insufficient_residuals: '可用残差不足',
  missing_horizon_calibration: '当前预测期缺少可用校准残差',
  nonfinite_scale: '原尺度无效',
};


const hasStoredPredictionInterval = (
  prediction: Prediction,
): prediction is Prediction & {
  intervalLower: number;
  intervalUpper: number;
  intervalLevel: number;
  intervalKind: string;
  coverageClaim: 'model_nominal' | 'none';
} => {
  const supportedKinds = [
    'model_prediction_interval',
    'empirical_residual_quantile',
    'normal_approximation',
    'fallback_normal_approximation',
  ];
  return typeof prediction.intervalLower === 'number'
    && Number.isFinite(prediction.intervalLower)
    && typeof prediction.intervalUpper === 'number'
    && Number.isFinite(prediction.intervalUpper)
    && prediction.intervalLower <= prediction.intervalUpper
    && typeof prediction.intervalLevel === 'number'
    && Math.abs(prediction.intervalLevel - 0.95) <= 1e-9
    && typeof prediction.intervalKind === 'string'
    && supportedKinds.includes(prediction.intervalKind)
    && (
      prediction.intervalKind === 'model_prediction_interval'
        ? prediction.coverageClaim === 'model_nominal'
        : prediction.coverageClaim === 'none'
    );
};

export const formatPredictionInterval = (prediction: Prediction): string => {
  if (prediction.predicted === null || !hasStoredPredictionInterval(prediction)) {
    return '未提供';
  }
  return `[${prediction.intervalLower.toFixed(2)}, ${prediction.intervalUpper.toFixed(2)}]`;
};

export const formatIntervalEvidenceLabel = (prediction: Prediction): string => {
  if (!hasStoredPredictionInterval(prediction)) {
    return '未提供可审计预测区间';
  }
  if (prediction.intervalKind === 'model_prediction_interval') {
    return '模型给出的名义 95% 预测区间';
  }
  if (prediction.intervalKind === 'empirical_residual_quantile') {
    return '2.5%–97.5% 经验残差分位范围（无覆盖保证）';
  }
  if (prediction.intervalKind === 'fallback_normal_approximation') {
    return '按 95% 正态系数构造的回退范围（无覆盖保证）';
  }
  return '按 95% 正态系数构造的近似范围（无覆盖保证）';
};

export interface IntervalEvaluationSummary {
  count: number;
  includedCount: number;
  observedInclusionRate: number;
  meanWidth: number;
  meanWinklerScore: number;
  hasNominalCoverageClaim: boolean;
}

export const summarizeIntervalEvaluation = (
  predictions: Prediction[],
): IntervalEvaluationSummary | null => {
  if (
    predictions.length === 0
    || !predictions.every((prediction) => (
      Number.isFinite(prediction.actual)
      && hasStoredPredictionInterval(prediction)
    ))
  ) {
    return null;
  }
  const rows = predictions as Array<Prediction & {
    intervalLower: number;
    intervalUpper: number;
    intervalLevel: number;
    coverageClaim: 'model_nominal' | 'none';
  }>;

  let includedCount = 0;
  let totalWidth = 0;
  let totalWinklerScore = 0;
  for (const row of rows) {
    const lower = row.intervalLower;
    const upper = row.intervalUpper;
    const width = upper - lower;
    const level = row.intervalLevel;
    const alpha = 1 - level;
    let score = width;
    if (row.actual < lower) {
      score += (2 / alpha) * (lower - row.actual);
    } else if (row.actual > upper) {
      score += (2 / alpha) * (row.actual - upper);
    } else {
      includedCount += 1;
    }
    totalWidth += width;
    totalWinklerScore += score;
  }

  return {
    count: rows.length,
    includedCount,
    observedInclusionRate: includedCount / rows.length,
    meanWidth: totalWidth / rows.length,
    meanWinklerScore: totalWinklerScore / rows.length,
    hasNominalCoverageClaim: rows.every((row) => row.coverageClaim === 'model_nominal'),
  };
};

const PredictionResultsTable: React.FC<PredictionResultsTableProps> = ({
  title,
  predictions,
  showAccuracy = true,
}) => {
  const hasUncertainty = predictions.some((prediction) => (
    typeof prediction.stdDev === 'number' && Number.isFinite(prediction.stdDev)
  ));
  const intervalEvaluation = summarizeIntervalEvaluation(predictions);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-2xl font-bold text-gray-800 mb-3">{title}</h3>
      </div>

      <div
        className="overflow-x-auto"
        role="region"
        aria-label={`${title}横向滚动区域`}
        tabIndex={0}
      >
        <table className="min-w-full divide-y divide-gray-200 bg-white rounded-lg shadow-sm border border-gray-200">
          <thead className="bg-gradient-to-r from-blue-50 to-indigo-50">
            <tr>
              <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                日期
              </th>
              <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                实际值
              </th>
              <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                预测值
              </th>
              {hasUncertainty && (
                <>
                  <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                    标准差 σ
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                    不确定性范围（按证据类型）
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                    估计来源
                  </th>
                </>
              )}
              {showAccuracy && (
                <th className="px-6 py-4 text-left text-sm font-bold text-gray-700 border-b-2 border-blue-200">
                  单点相对误差换算值（100% − APE）
                </th>
              )}
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-100">
            {predictions.map((row) => (
              <tr key={row.date} className="hover:bg-blue-50 transition-colors">
                <td className="px-6 py-4 whitespace-nowrap text-base text-gray-700">
                  {row.date}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-base text-gray-900 font-medium">
                  {row.actual}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-base text-blue-600 font-semibold">
                  {row.predicted !== null ? row.predicted.toFixed(2) : '未提供'}
                </td>
                {hasUncertainty && (
                  <>
                    <td className="px-6 py-4 whitespace-nowrap text-base text-gray-700">
                      {typeof row.stdDev === 'number' ? row.stdDev.toFixed(2) : '未提供'}
                    </td>
                    <td className="px-6 py-4 text-base text-gray-700">
                      <div className="whitespace-nowrap">{formatPredictionInterval(row)}</div>
                      <div className="mt-1 text-xs leading-relaxed text-gray-500">
                        {formatIntervalEvidenceLabel(row)}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      <div>{row.uncertaintySource ? uncertaintySourceLabels[row.uncertaintySource] ?? '其他估计方式' : '未提供'}</div>
                      {row.calibrationSource && (
                        <div className="mt-1 text-xs text-sky-700">
                          校准：{CALIBRATION_SOURCE_LABELS[row.calibrationSource] ?? '未识别的校准来源'}
                        </div>
                      )}
                      {typeof row.calibrationCount === 'number' && (
                        <div className="mt-1 text-xs text-sky-700">
                          {row.biasDiagnosticSource
                            && row.biasDiagnosticSource !== row.calibrationSource
                            ? '偏差诊断样本'
                            : '校准样本'}：n = {row.calibrationCount}
                        </div>
                      )}
                      {typeof row.calibrationMeanError === 'number' && (
                        <div className="mt-1 text-xs text-slate-600">
                          平均残差（实际值 − 预测值）：{row.calibrationMeanError.toFixed(2)}
                          {row.biasDiagnosticSource
                            ? `（${CALIBRATION_SOURCE_LABELS[row.biasDiagnosticSource] ?? '未识别的诊断来源'}）`
                            : ''}
                        </div>
                      )}
                      {typeof row.upperErrorP99 === 'number' && (
                        <div className="mt-1 text-xs text-violet-700">
                          单侧 P99 压力偏移：{row.upperErrorP99.toFixed(2)}（诊断）
                        </div>
                      )}
                      {row.uncertaintyReason && (
                        <div className="mt-1 text-xs text-amber-700">
                          {uncertaintyReasonLabels[row.uncertaintyReason] ?? '未提供可解释的回退原因'}
                        </div>
                      )}
                    </td>
                  </>
                )}
                {showAccuracy && (
                  <td className={`px-6 py-4 whitespace-nowrap text-base ${getPredictionAccuracyClassName(row.actual, row.predicted)}`}>
                    {formatPredictionAccuracy(row.actual, row.predicted)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {intervalEvaluation && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h4 className="text-lg font-bold text-slate-900">统一评估区间的范围表现</h4>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            {intervalEvaluation.hasNominalCoverageClaim
              ? '下面是在当前统一评估区间上观察到的范围表现；单次短评估仍不足以验证长期名义覆盖率。'
              : '经验范围没有名义覆盖率保证，因此这里只报告观察纳入率、平均宽度和 Winkler 分数。'}
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-500">观察纳入率</div>
              <div className="mt-1 text-lg font-semibold text-slate-900">
                {(intervalEvaluation.observedInclusionRate * 100).toFixed(1)}%
                <span className="ml-1 text-xs font-normal text-slate-500">
                  ({intervalEvaluation.includedCount}/{intervalEvaluation.count})
                </span>
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-500">平均范围宽度</div>
              <div className="mt-1 text-lg font-semibold text-slate-900">
                {intervalEvaluation.meanWidth.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-500">平均 Winkler 分数（越低越好）</div>
              <div className="mt-1 text-lg font-semibold text-slate-900">
                {intervalEvaluation.meanWinklerScore.toFixed(2)}
              </div>
            </div>
          </div>
        </div>
      )}

      {hasUncertainty && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm leading-6 text-sky-900">
          ARIMA 展示基于模型分布假设的名义 95% 预测区间。其他模型展示“实际值 − 预测值”校准残差的 2.5%–97.5% 经验分位范围；无论校准样本数是否达到某个阈值，该范围都不自动获得 95% 覆盖保证。样本不足的期次使用明确标记的正态近似回退。σ 是残差离散程度的辅助指标，不用于反推经验分位范围；单侧 P99 仅作压力诊断，不参与当前安全库存公式。
        </div>
      )}

      {showAccuracy && (
        <div className="mt-6 p-6 bg-gradient-to-br from-indigo-50 via-blue-50 to-cyan-50 rounded-xl border-2 border-indigo-200 shadow-md">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-1 h-6 bg-indigo-600 rounded-full"></div>
            <h4 className="text-lg font-bold text-gray-800">单点相对误差换算值说明</h4>
          </div>

          <div className="flex flex-row gap-6">
            {/* 左侧：公式容器 */}
            <div className="flex-[3] bg-white rounded-lg p-5 border-l-4 border-indigo-500 shadow-sm flex items-center justify-center">
              <div className="space-y-4 w-full">
                {/* 主公式 */}
                <div className="text-center">
                  <div className="text-xl font-bold text-gray-800 leading-relaxed">
                    单点相对误差换算值 =（1 − <span className="text-indigo-600">误差绝对值</span> ÷ |<span className="text-blue-600">实际需求量</span>|）× 100%
                  </div>
                </div>

                {/* 分隔线 */}
                <div className="border-t border-gray-200"></div>

                {/* 辅助说明 */}
                <div className="text-center">
                  <div className="text-sm text-gray-600 leading-relaxed">
                    其中：<span className="font-semibold text-indigo-600">误差绝对值</span> = |<span className="text-blue-600">实际需求量</span> − <span className="text-purple-600">预测需求量</span>|
                  </div>
                  <div className="mt-2 text-xs text-gray-500">
                    这是 100% − 单点绝对百分比误差（APE）的页面展示值，不是统计学准确率，也不是训练或模型选择指标；当误差大于实际值绝对值时可为负数。实际需求量为 0 时无定义，表中显示“不适用”。
                  </div>
                </div>
              </div>
            </div>

            {/* 右侧：评价标准 */}
            <div className="flex-[2] bg-white rounded-lg p-5 border border-gray-200 shadow-sm">
              <div className="text-sm font-semibold text-gray-700 mb-3">页面色带（非统计标准）</div>
              <div className="space-y-2">
                <div className="flex items-center p-2 bg-green-50 rounded border border-green-200">
                  <div className="flex-1">
                    <div className="text-sm font-bold text-green-700">≥ 85% <span className="text-xs font-normal text-green-600">相对误差较小</span></div>
                  </div>
                </div>
                <div className="flex items-center p-2 bg-blue-50 rounded border border-blue-200">
                  <div className="flex-1">
                    <div className="text-sm font-bold text-blue-700">70% ≤ 换算值 &lt; 85% <span className="text-xs font-normal text-blue-600">仅作显示分组</span></div>
                  </div>
                </div>
                <div className="flex items-center p-2 bg-yellow-50 rounded border border-yellow-200">
                  <div className="flex-1">
                    <div className="text-sm font-bold text-yellow-700">60% ≤ 换算值 &lt; 70% <span className="text-xs font-normal text-yellow-600">仅作显示分组</span></div>
                  </div>
                </div>
                <div className="flex items-center p-2 bg-red-50 rounded border border-red-200">
                  <div className="flex-1">
                    <div className="text-sm font-bold text-red-700">&lt; 60% <span className="text-xs font-normal text-red-600">相对误差较大</span></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PredictionResultsTable;
