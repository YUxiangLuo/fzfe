export interface PredictionRow {
  date: string;
  actual: number;
  predicted: number;
  stdDev?: number;
  uncertaintySource?: 'model' | 'empirical' | 'fallback';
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

export interface ModelMetrics {
  rmse: number;
  mae: number;
  r2: number;
}

export interface ArimaOrder {
  p: number;
  d: number;
  q: number;
}

export interface ArimaModelSpec {
  withIntercept: boolean;
  trend: string | null;
}

export interface ArimaSearchMetadata {
  modelSpec?: ArimaModelSpec;
  convergenceBoundaryCase: boolean;
}

const isFiniteNumber = (value: unknown): value is number => {
  return typeof value === 'number' && Number.isFinite(value);
};

const requireFiniteNumberArray = (value: unknown, label: string): number[] => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label}必须是非空数组`);
  }

  return value.map((item, index) => {
    if (!isFiniteNumber(item)) {
      throw new Error(`${label}第 ${index + 1} 项必须是有限数字`);
    }
    return item;
  });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

interface ParsedPredictionPoint {
  prediction: number;
  stdDev: number;
  uncertaintySource: 'model' | 'empirical' | 'fallback';
  uncertaintyReason: string | null;
  calibrationSource: string | null;
  intervalLower: number | null;
  intervalUpper: number | null;
  intervalLevel: number | null;
  intervalKind: string | null;
  coverageClaim: 'model_nominal' | 'none' | null;
  upperErrorP99: number | null;
  calibrationMeanError: number | null;
  calibrationCount: number | null;
  biasDiagnosticSource: string | null;
}

const parsePredictionPoints = (value: unknown, expectedLength: number): ParsedPredictionPoint[] | null => {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length !== expectedLength) {
    throw new Error(`带不确定性的预测点数量必须为 ${expectedLength}`);
  }

  return value.map((item, index) => {
    if (!isRecord(item) || !isFiniteNumber(item.prediction)) {
      throw new Error(`预测点第 ${index + 1} 项的预测值无效`);
    }
    if (!isFiniteNumber(item.std_dev) || item.std_dev < 0) {
      throw new Error(`预测点第 ${index + 1} 项的标准差必须是非负有限数字`);
    }
    if (!['model', 'empirical', 'fallback'].includes(String(item.uncertainty_source))) {
      throw new Error(`预测点第 ${index + 1} 项的不确定性来源无效`);
    }

    if (!hasValidPredictionInterval(item)) {
      throw new Error(`预测点第 ${index + 1} 项的预测区间无效`);
    }
    if (item.uncertainty_reason !== undefined && typeof item.uncertainty_reason !== 'string') {
      throw new Error(`预测点第 ${index + 1} 项的不确定性说明无效`);
    }
    if (item.calibration_source !== undefined && (
      typeof item.calibration_source !== 'string' || item.calibration_source.length === 0
    )) {
      throw new Error(`预测点第 ${index + 1} 项的校准数据来源无效`);
    }
    if (item.upper_error_p99 !== undefined && (
      !isFiniteNumber(item.upper_error_p99) || item.upper_error_p99 < 0
    )) {
      throw new Error(`预测点第 ${index + 1} 项的单侧 P99 压力偏移无效`);
    }
    const hasCalibrationMeanError = item.calibration_mean_error !== undefined;
    const hasCalibrationCount = item.calibration_count !== undefined;
    if (hasCalibrationMeanError || hasCalibrationCount) {
      const bothNull = item.calibration_mean_error === null && item.calibration_count === null;
      const bothValid = (
        isFiniteNumber(item.calibration_mean_error)
        && typeof item.calibration_count === 'number'
        && Number.isInteger(item.calibration_count)
        && item.calibration_count > 0
      );
      if (!bothNull && !bothValid) {
        throw new Error(`预测点第 ${index + 1} 项的校准偏差与样本数必须同时有效或同时为空`);
      }
    }
    if (item.bias_diagnostic_source !== undefined && item.bias_diagnostic_source !== null && (
      typeof item.bias_diagnostic_source !== 'string' || item.bias_diagnostic_source.length === 0
    )) {
      throw new Error(`预测点第 ${index + 1} 项的偏差诊断来源无效`);
    }

    return {
      prediction: item.prediction,
      stdDev: item.std_dev,
      uncertaintySource: item.uncertainty_source as ParsedPredictionPoint['uncertaintySource'],
      uncertaintyReason: typeof item.uncertainty_reason === 'string' ? item.uncertainty_reason : null,
      calibrationSource: typeof item.calibration_source === 'string' ? item.calibration_source : null,
      intervalLower: item.interval_lower,
      intervalUpper: item.interval_upper,
      intervalLevel: item.interval_level,
      intervalKind: item.interval_kind,
      coverageClaim: item.coverage_claim,
      upperErrorP99: isFiniteNumber(item.upper_error_p99) ? item.upper_error_p99 : null,
      calibrationMeanError: isFiniteNumber(item.calibration_mean_error)
        ? item.calibration_mean_error
        : null,
      calibrationCount: typeof item.calibration_count === 'number'
        ? item.calibration_count
        : null,
      biasDiagnosticSource: typeof item.bias_diagnostic_source === 'string'
        ? item.bias_diagnostic_source
        : null,
    };
  });
};

export const parseModelMetrics = (value: unknown): ModelMetrics => {
  if (
    !isRecord(value)
    || !isFiniteNumber(value.rmse)
    || !isFiniteNumber(value.mae)
    || !isFiniteNumber(value.r2)
  ) {
    throw new Error('模型评估指标格式无效');
  }

  return { rmse: value.rmse, mae: value.mae, r2: value.r2 };
};

export const parseArimaOrder = (value: unknown): ArimaOrder => {
  if (!isRecord(value)) {
    throw new Error('ARIMA 阶数格式无效');
  }

  const isValidOrder = (order: unknown): order is number =>
    typeof order === 'number' && Number.isInteger(order) && order >= 0;
  if (!isValidOrder(value.p) || !isValidOrder(value.d) || !isValidOrder(value.q)) {
    throw new Error('ARIMA 阶数必须是非负整数');
  }

  return { p: value.p, d: value.d, q: value.q };
};

/**
 * Reads optional ARIMA diagnostics without making completed sessions from an
 * older backend unreadable. Invalid optional model specifications are omitted;
 * the deterministic-boundary flag remains fail-closed unless explicitly true.
 */
export const parseArimaSearchMetadata = (
  searchSummaryValue: unknown,
  metricsValue: unknown,
): ArimaSearchMetadata => {
  const searchSummary = isRecord(searchSummaryValue) ? searchSummaryValue : null;
  const metrics = isRecord(metricsValue) ? metricsValue : null;
  const rawModelSpec = isRecord(searchSummary?.model_spec)
    ? searchSummary.model_spec
    : null;
  const hasValidTrend = rawModelSpec?.trend === null
    || typeof rawModelSpec?.trend === 'string';
  const modelSpec = rawModelSpec
    && typeof rawModelSpec.with_intercept === 'boolean'
    && hasValidTrend
    ? {
      withIntercept: rawModelSpec.with_intercept,
      trend: rawModelSpec.trend as string | null,
    }
    : undefined;

  return {
    ...(modelSpec ? { modelSpec } : {}),
    convergenceBoundaryCase: searchSummary?.convergence_boundary_case === true
      || metrics?.convergence_boundary_case === true,
  };
};

export const alignPredictionRows = ({
  actualValues,
  predictedValues,
  predictionPoints,
  backendMonths,
  fallbackMonths,
}: {
  actualValues: unknown;
  predictedValues: unknown;
  predictionPoints?: unknown;
  backendMonths: unknown;
  fallbackMonths: string[];
}): PredictionRow[] => {
  const actualArray = requireFiniteNumberArray(actualValues, '实际值');
  const predictedArray = requireFiniteNumberArray(predictedValues, '预测值');
  if (actualArray.length !== predictedArray.length) {
    throw new Error(`实际值与预测值数量不一致：${actualArray.length} / ${predictedArray.length}`);
  }
  const parsedPredictionPoints = parsePredictionPoints(predictionPoints, predictedArray.length);
  parsedPredictionPoints?.forEach((point, index) => {
    if (Math.abs(point.prediction - predictedArray[index]!) > 1e-9) {
      throw new Error(`预测值与带不确定性的预测点第 ${index + 1} 项不一致`);
    }
  });

  const backendMonthArray = Array.isArray(backendMonths) ? backendMonths : [];
  const hasAlignedBackendMonths =
    backendMonthArray.length === actualArray.length
    && backendMonthArray.every((month) => typeof month === 'string' && month.length > 0);

  const monthSource = hasAlignedBackendMonths ? backendMonthArray : fallbackMonths;
  const rows: PredictionRow[] = [];

  for (let index = 0; index < actualArray.length; index += 1) {
    const actual = actualArray[index];
    const predicted = predictedArray[index];
    const predictionPoint = parsedPredictionPoints?.[index] ?? null;

    const monthValue = monthSource[index];
    rows.push({
      date: typeof monthValue === 'string' && monthValue.length > 0 ? monthValue : `评估点${index + 1}`,
      actual: actual!,
      predicted: predicted!,
      ...(predictionPoint ? {
        stdDev: predictionPoint.stdDev,
        uncertaintySource: predictionPoint.uncertaintySource,
        uncertaintyReason: predictionPoint.uncertaintyReason,
        calibrationSource: predictionPoint.calibrationSource,
        intervalLower: predictionPoint.intervalLower,
        intervalUpper: predictionPoint.intervalUpper,
        intervalLevel: predictionPoint.intervalLevel,
        intervalKind: predictionPoint.intervalKind,
        coverageClaim: predictionPoint.coverageClaim,
        upperErrorP99: predictionPoint.upperErrorP99,
        calibrationMeanError: predictionPoint.calibrationMeanError,
        calibrationCount: predictionPoint.calibrationCount,
        biasDiagnosticSource: predictionPoint.biasDiagnosticSource,
      } : {}),
    });
  }

  return rows;
};
import { hasValidPredictionInterval } from '../../utils/predictionInterval';
