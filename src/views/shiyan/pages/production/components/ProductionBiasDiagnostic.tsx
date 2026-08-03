import React from 'react';
import { Info, TriangleAlert } from 'lucide-react';
import { calculateSafetyStock } from '../utils/productionCapacityHelper';

interface BiasPredictionPoint {
  prediction?: number;
  calibration_mean_error?: number | null;
  calibration_count?: number | null;
  std_dev: number;
  upper_error_p99?: number;
  uncertainty_source?: 'model' | 'empirical' | 'fallback';
  calibration_source?: string;
  bias_diagnostic_source?: string | null;
  coverage_claim?: 'model_nominal' | 'none';
}

interface ProductionBiasDiagnosticProps {
  predictions?: readonly BiasPredictionPoint[];
  zScore?: number | null;
  focusIndex?: number;
  className?: string;
}

const BIAS_SOURCE_LABELS: Record<string, string> = {
  outer_selection_assessment: '外层选择评估集',
  post_selection_calibration: '选择后时间留出校准段',
  training_rolling_origin: '训练段扩展窗口回测',
  production_full_refit_in_sample: '生产窗口完整重拟合诊断',
};

const formatBiasSource = (source: string | null | undefined): string | null => {
  if (!source) return null;
  return BIAS_SOURCE_LABELS[source] ?? '未识别来源';
};

/**
 * Shows calibration bias as a diagnostic only. It never modifies forecasts,
 * safety stock, capacity, or grading inputs.
 */
const ProductionBiasDiagnostic: React.FC<ProductionBiasDiagnosticProps> = ({
  predictions = [],
  zScore = null,
  focusIndex,
  className = '',
}) => {
  const indexed = predictions.map((point, index) => ({ point, index }));
  const candidates = focusIndex === undefined
    ? indexed.filter(({ index }) => index > 0)
    : indexed.filter(({ index }) => index === focusIndex);
  if (candidates.length === 0) return null;

  const renderP99Diagnostic = () => {
    const available = candidates.filter(({ point }) => (
      typeof point.upper_error_p99 === 'number'
      && Number.isFinite(point.upper_error_p99)
      && point.upper_error_p99 >= 0
    ));
    if (available.length === 0) return null;

    const representativeP99 = available.reduce((largest, current) => (
      (current.point.upper_error_p99 ?? 0) > (largest.point.upper_error_p99 ?? 0)
        ? current
        : largest
    ));
    const offset = representativeP99.point.upper_error_p99 ?? 0;
    const stressDemand = typeof representativeP99.point.prediction === 'number'
      && Number.isFinite(representativeP99.point.prediction)
      ? representativeP99.point.prediction + offset
      : null;
    const sourceLabel = representativeP99.point.uncertainty_source === 'model'
      ? '模型原生分布'
      : representativeP99.point.uncertainty_source === 'empirical'
        ? `经验残差分位${representativeP99.point.calibration_count == null ? '' : `（n=${representativeP99.point.calibration_count}）`}`
        : '正态近似回退';

    return (
      <div className="flex items-start gap-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm text-violet-950" role="note">
        <Info className="mt-0.5 h-5 w-5 flex-shrink-0 text-violet-600" />
        <div>
          <p className="font-semibold">单侧 P99 压力诊断（第 {representativeP99.index + 1} 期）</p>
          <p className="mt-1">
            上侧误差偏移为 {offset.toFixed(1)} 件
            {stressDemand === null ? '' : `，点预测加偏移后的压力需求约为 ${stressDemand.toFixed(1)} 件`}
            ；来源为{sourceLabel}。该值只用于独立情景复核，不进入固定一个月提前期的 Z × σ 公式，也不构成 99% 服务水平保证。
          </p>
        </div>
      </div>
    );
  };

  const wrapDiagnostics = (biasDiagnostic: React.ReactNode) => (
    <div className={`space-y-2 ${className}`}>
      {biasDiagnostic}
      {renderP99Diagnostic()}
    </div>
  );

  const calibrated = candidates.filter(({ point }) => (
    point.calibration_mean_error !== null && point.calibration_count !== null
  ));
  if (calibrated.length === 0) {
    return wrapDiagnostics(
      <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
        <Info className="mt-0.5 h-5 w-5 flex-shrink-0 text-slate-500" />
        <p>可用校准残差不足，历史平均偏差诊断不可用；这不会阻止继续制定教学计划。</p>
      </div>,
    );
  }

  const underpredicted = calibrated.filter(({ point }) => (point.calibration_mean_error ?? 0) > 0);
  const riskPoints = zScore == null
    ? []
    : underpredicted.filter(({ point }) => (
      (point.calibration_mean_error ?? 0) > calculateSafetyStock(point.std_dev, zScore)
    ));
  const representative = calibrated.reduce((largest, current) => (
    Math.abs(current.point.calibration_mean_error ?? 0)
      > Math.abs(largest.point.calibration_mean_error ?? 0)
      ? current
      : largest
  ));

  if (riskPoints.length > 0) {
    const warningPoint = riskPoints.reduce((largest, current) => (
      (current.point.calibration_mean_error ?? 0) > (largest.point.calibration_mean_error ?? 0)
        ? current
        : largest
    ));
    const warningMeanError = warningPoint.point.calibration_mean_error ?? 0;
    const warningCount = warningPoint.point.calibration_count ?? 0;
    const biasSource = formatBiasSource(warningPoint.point.bias_diagnostic_source);
    const diagnosticSampleLabel = warningPoint.point.bias_diagnostic_source
      && warningPoint.point.bias_diagnostic_source !== warningPoint.point.calibration_source
      ? '偏差诊断样本'
      : '校准样本';
    return wrapDiagnostics(
      <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
        <TriangleAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600" />
        <div>
          <p className="font-semibold">历史平均低估超过当前公式缓冲</p>
          <p className="mt-1">
            {diagnosticSampleLabel}显示模型平均低估约 {warningMeanError.toFixed(1)} 件（样本数 {warningCount}{biasSource ? `，来源：${biasSource}` : ''}）。这是诊断提示，不会修正点预测、安全库存或产能。
          </p>
        </div>
      </div>,
    );
  }

  const meanError = representative.point.calibration_mean_error ?? 0;
  const count = representative.point.calibration_count ?? 0;
  const direction = meanError > 0 ? '低估' : meanError < 0 ? '高估' : '无明显偏差';
  const biasSource = formatBiasSource(representative.point.bias_diagnostic_source);
  return wrapDiagnostics(
    <div className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
      <Info className="mt-0.5 h-5 w-5 flex-shrink-0 text-blue-600" />
      <p>
        历史偏差诊断：平均{direction}{meanError === 0 ? '' : `约 ${Math.abs(meanError).toFixed(1)} 件`}（样本数 {count}{biasSource ? `，来源：${biasSource}` : ''}）。
        {zScore == null ? ' 选择目标服务水平后，系统会将其与公式缓冲比较。' : ' 该诊断仅供复核，不参与公式计算。'}
      </p>
    </div>,
  );
};

export default ProductionBiasDiagnostic;
