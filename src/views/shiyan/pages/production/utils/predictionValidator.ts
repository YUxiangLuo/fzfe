/**
 * 预测数据验证工具
 *
 * 职责：
 * - 严格验证当前预测与不确定性契约
 * - 拒绝缺字段或非有限值，避免用前端猜测替代模型结果
 * - 提供清晰的警告信息
 */

import type {
  ProductionPredictionPoint,
  WritableProductionPredictionPoint,
} from '../../../store/experiment/types';
import { getPredictionIntervalContractVersion } from '../../../utils/predictionInterval';

const UNCERTAINTY_REASON_LABELS: Record<string, string> = {
  first_difference_scale: '可用残差不足，改用训练序列一阶差分尺度',
  first_difference_rms_floor: '差分波动接近零但存在稳定趋势，改用一阶差分均方根作为启发式尺度',
  insufficient_residuals: '残差和差分样本不足，改用启发式基准波动',
  nonfinite_scale: '估计尺度无效，改用启发式基准波动',
  outer_evaluation_undercoverage_rmse_floor: '外层观察纳入率低于 80%，改用外层 RMSE 作为规划波动下限',
};

export const describeUncertaintyReason = (reason: string): string =>
  UNCERTAINTY_REASON_LABELS[reason] ?? '未提供可解释的回退原因';

export interface UncertaintyAuditPoint {
  uncertainty_source?: 'model' | 'empirical' | 'fallback';
  uncertainty_reason?: string;
}

export interface FallbackUncertaintySummary {
  fallbackCount: number;
  reasons: string[];
}

export const summarizeFallbackUncertainty = (
  predictions?: readonly UncertaintyAuditPoint[] | null,
): FallbackUncertaintySummary => {
  const fallbackPoints = (predictions ?? []).filter(
    point => point.uncertainty_source === 'fallback',
  );
  const reasons = Array.from(new Set(
    fallbackPoints
      .map(point => point.uncertainty_reason?.trim())
      .filter((reason): reason is string => Boolean(reason))
      .map(describeUncertaintyReason),
  ));
  return { fallbackCount: fallbackPoints.length, reasons };
};

/**
 * 批量验证预测数据
 *
 * @param predictions - 预测数据数组
 * @returns 验证后的数据和汇总警告
 */
interface PredictionValidationResult<TPrediction extends ProductionPredictionPoint> {
  validatedData: TPrediction[];
  allWarnings: string[];
}

interface CurrentPredictionValidationOptions {
  allowHistoricalMinimalV1?: false;
}

interface HistoricalPredictionValidationOptions {
  allowHistoricalMinimalV1: true;
}

export function validatePredictions(
  predictions: unknown,
  options?: CurrentPredictionValidationOptions,
): PredictionValidationResult<WritableProductionPredictionPoint>;
export function validatePredictions(
  predictions: unknown,
  options: HistoricalPredictionValidationOptions,
): PredictionValidationResult<ProductionPredictionPoint>;
export function validatePredictions(
  predictions: unknown,
  options: CurrentPredictionValidationOptions | HistoricalPredictionValidationOptions = {},
): PredictionValidationResult<ProductionPredictionPoint> {
  if (!Array.isArray(predictions)) {
    throw new Error('预测数据格式无效：预测结果必须为数组');
  }

  const allowHistoricalMinimalV1 = options.allowHistoricalMinimalV1 === true;
  const allWarnings: string[] = [];
  let hasLegacyPrediction = false;
  const intervalVersions = new Set<'v1' | 'v2'>();

  const validatedData = predictions.map((pred, index) => {
    if (typeof pred !== 'object' || pred === null || Array.isArray(pred)) {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期不是有效对象`);
    }

    const point = pred as Record<string, unknown>;
    if (typeof point.prediction !== 'number' || !Number.isFinite(point.prediction)) {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期 prediction 必须是有限数字`);
    }
    if (typeof point.std_dev !== 'number' || !Number.isFinite(point.std_dev) || point.std_dev < 0) {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期 std_dev 必须是非负有限数字`);
    }

    const prediction = point.prediction;
    const stdDev = point.std_dev;
    const intervalContractVersion = getPredictionIntervalContractVersion(point);
    if (intervalContractVersion === 'invalid') {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期区间元数据不完整或无效`);
    }
    intervalVersions.add(intervalContractVersion);

    if (allowHistoricalMinimalV1 && intervalContractVersion === 'v1') {
      if (prediction < 0) {
        throw new Error(`预测数据格式无效：第 ${index + 1} 期历史 prediction 必须是非负有限数字`);
      }
      hasLegacyPrediction = true;
      return {
        ...point,
        prediction,
        std_dev: stdDev,
      } as ProductionPredictionPoint;
    }

    if (
      typeof point.upper_error_p99 !== 'number'
      || !Number.isFinite(point.upper_error_p99)
      || point.upper_error_p99 < 0
    ) {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期 upper_error_p99 必须是非负有限数字`);
    }

    const uncertaintySource = point.uncertainty_source;
    const uncertaintyReason = point.uncertainty_reason;
    const calibrationSource = point.calibration_source;
    const biasDiagnosticSource = point.bias_diagnostic_source;
    if (
      !['model', 'empirical', 'fallback'].includes(String(uncertaintySource))
    ) {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期 uncertainty_source 无效`);
    }
    if (uncertaintyReason !== undefined && typeof uncertaintyReason !== 'string') {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期 uncertainty_reason 无效`);
    }
    if (calibrationSource !== undefined && (
      typeof calibrationSource !== 'string' || calibrationSource.length === 0
    )) {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期 calibration_source 无效`);
    }
    if (biasDiagnosticSource !== undefined && biasDiagnosticSource !== null && (
      typeof biasDiagnosticSource !== 'string' || biasDiagnosticSource.length === 0
    )) {
      throw new Error(`预测数据格式无效：第 ${index + 1} 期 bias_diagnostic_source 无效`);
    }
    const hasValidCalibrationDiagnostics = (
      point.calibration_mean_error === null
      && point.calibration_count === null
    ) || (
      typeof point.calibration_mean_error === 'number'
      && Number.isFinite(point.calibration_mean_error)
      && typeof point.calibration_count === 'number'
      && Number.isInteger(point.calibration_count)
      && point.calibration_count > 0
    );
    if (!hasValidCalibrationDiagnostics) {
      throw new Error(
        `预测数据格式无效：第 ${index + 1} 期偏差诊断必须同时为有效均值与样本数，或同时为 null`,
      );
    }
    // A complete v1 core is writable during the rolling upgrade. Minimal v1
    // history returned above never reaches this branch, so it remains read-only.
    // Fallback uncertainty is reported by ProductionForecastAssumptionNote,
    // which both callers render and which aggregates the periods and reasons.
    // Repeating it per period here produced a second, unrendered copy.
    let normalizedPrediction = prediction;

    if (normalizedPrediction < 0) {
      allWarnings.push(`第${index + 1}期的预测需求为负数（${normalizedPrediction}），已修正为 0`);
      normalizedPrediction = 0;
    }

    const predictionCore = {
      prediction: normalizedPrediction,
      std_dev: stdDev,
      upper_error_p99: point.upper_error_p99,
      uncertainty_source: uncertaintySource as WritableProductionPredictionPoint['uncertainty_source'],
      calibration_mean_error: point.calibration_mean_error as number | null,
      calibration_count: point.calibration_count as number | null,
      ...(typeof uncertaintyReason === 'string'
        ? { uncertainty_reason: uncertaintyReason }
        : {}),
      ...(typeof calibrationSource === 'string'
        ? { calibration_source: calibrationSource }
        : {}),
      ...(typeof biasDiagnosticSource === 'string'
        ? { bias_diagnostic_source: biasDiagnosticSource }
        : biasDiagnosticSource === null
          ? { bias_diagnostic_source: null }
          : {}),
    };
    if (intervalContractVersion === 'v1') {
      hasLegacyPrediction = true;
      return predictionCore as WritableProductionPredictionPoint;
    }
    return {
      ...predictionCore,
      interval_lower: point.interval_lower as number,
      interval_upper: point.interval_upper as number,
      interval_level: point.interval_level as 0.95,
      interval_kind: point.interval_kind as WritableProductionPredictionPoint['interval_kind'],
      coverage_claim: point.coverage_claim as WritableProductionPredictionPoint['coverage_claim'],
    } as ProductionPredictionPoint;
  });

  if (intervalVersions.size > 1) {
    throw new Error('预测数据格式无效：同一批预测不能混用有区间和无区间的契约版本');
  }

  if (hasLegacyPrediction) {
    allWarnings.unshift(
      '检测到旧版生产预测：可以继续计算安全库存和主生产计划，但预测区间不可用；重新训练后可获得完整区间说明。',
    );
  }

  return {
    validatedData,
    allWarnings,
  };
}
