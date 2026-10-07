import type {
  CurrentProductionPredictionPoint,
  ExperimentState,
  LegacyProductionPredictionPoint,
  MPSTableRow,
  ProductionPredictionPoint,
  WritableProductionPredictionPoint,
} from '../store/experiment/types';
import {
  getPredictionIntervalContractVersion,
  hasPredictionInterval,
} from './predictionInterval';
import { calculateCapacityScenarioOptions } from '../pages/production/utils/productionCapacityHelper';

export const PRODUCTION_FORECAST_PERIODS_MIN = 2;
export const PRODUCTION_FORECAST_PERIODS_MAX = 12;
export const PRODUCTION_FORECAST_EVIDENCE_MAX_LENGTH = 4096;
export const PRODUCTION_SERVICE_LEVEL_PAIRS = [
  { serviceLevel: 0.90, zScore: 1.28 },
  { serviceLevel: 0.95, zScore: 1.65 },
  { serviceLevel: 0.99, zScore: 2.33 },
] as const;

const MPS_ROW_FIELDS = new Set([
  'period',
  'period_label',
  'demand_forecast',
  'safety_stock',
  'forecast_quantity',
  'planned_production',
  'beginning_inventory',
  'production_output',
  'ending_inventory',
  'stockout',
  'service_level',
]);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const toFiniteNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toBoolean = (value: unknown): boolean => {
  if (value === true || value === 1) return true;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === 'true' || normalized === '1';
  }
  return false;
};

export const normalizeProductionForecastEvidence = (value: unknown): string | null =>
  typeof value === 'string'
    && value.trim().length > 0
    && value.length <= PRODUCTION_FORECAST_EVIDENCE_MAX_LENGTH
    ? value
    : null;

export const hasReusableProductionForecastSnapshot = (
  forecasts: unknown,
  evidence: unknown,
): boolean => normalizeWritableProductionForecastSnapshot(forecasts, evidence) !== null;

const PRODUCTION_FORECAST_EVIDENCE_ERROR_CODES = new Set([
  'PRODUCTION_FORECAST_EVIDENCE_REQUIRED',
  'PRODUCTION_FORECAST_EVIDENCE_INVALID',
  'PRODUCTION_FORECAST_EVIDENCE_STALE',
]);

const getProductionForecastErrorCode = (error: unknown): string | null => {
  if (typeof error !== 'object' || error === null) return null;
  const payload = (error as { payload?: unknown }).payload;
  if (typeof payload !== 'object' || payload === null) return null;
  const code = (payload as Record<string, unknown>).code;
  return typeof code === 'string' ? code : null;
};

export const isProductionForecastEvidenceError = (error: unknown): boolean => {
  const code = getProductionForecastErrorCode(error);
  return code !== null && PRODUCTION_FORECAST_EVIDENCE_ERROR_CODES.has(code);
};

/**
 * Returns true only for backend codes that make the locally cached forecast
 * unusable and therefore require a fresh model prediction before retrying.
 * Generic plan validation failures deliberately stay on the ordinary retry
 * path so a formula/input bug cannot trigger an unnecessary model run.
 */
export const isProductionForecastRefreshRequiredError = (error: unknown): boolean => {
  const code = getProductionForecastErrorCode(error);
  return code === 'PRODUCTION_FORECAST_LEGACY_REJECTED'
    || (code !== null && PRODUCTION_FORECAST_EVIDENCE_ERROR_CODES.has(code));
};

const numbersEqual = (actual: number, expected: number): boolean =>
  Math.abs(actual - expected) <= 1e-9;

export const isProductionPredictionPoint = (
  value: unknown,
): value is ProductionPredictionPoint => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const point = value as Record<string, unknown>;
  const intervalVersion = getPredictionIntervalContractVersion(point);
  if (
    !isFiniteNumber(point.prediction)
    || point.prediction < 0
    || !isFiniteNumber(point.std_dev)
    || point.std_dev < 0
    || intervalVersion === 'invalid'
  ) {
    return false;
  }

  // Real completed v1 rows in the historical SQL predate every audit field
  // except prediction/std_dev. Extra legacy fields are tolerated, but the
  // presence of even one interval field above makes the row invalid.
  if (intervalVersion === 'v1') {
    return true;
  }

  return isWritableProductionPredictionPoint(point);
};

export const isWritableProductionPredictionPoint = (
  value: unknown,
): value is WritableProductionPredictionPoint => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const point = value as Record<string, unknown>;
  const intervalVersion = getPredictionIntervalContractVersion(point);
  const hasValidCalibration = (
    point.calibration_mean_error === null
    && point.calibration_count === null
  ) || (
    isFiniteNumber(point.calibration_mean_error)
    && Number.isInteger(point.calibration_count)
    && Number(point.calibration_count) > 0
  );

  return isFiniteNumber(point.prediction)
    && point.prediction >= 0
    && isFiniteNumber(point.std_dev)
    && point.std_dev >= 0
    && isFiniteNumber(point.upper_error_p99)
    && point.upper_error_p99 >= 0
    && ['model', 'empirical', 'fallback'].includes(String(point.uncertainty_source))
    && (
      point.uncertainty_reason === undefined
      || typeof point.uncertainty_reason === 'string'
    )
    && (
      point.calibration_source === undefined
      || (
        typeof point.calibration_source === 'string'
        && point.calibration_source.length > 0
      )
    )
    && (
      point.bias_diagnostic_source === undefined
      || point.bias_diagnostic_source === null
      || (
        typeof point.bias_diagnostic_source === 'string'
        && point.bias_diagnostic_source.length > 0
      )
    )
    && intervalVersion !== 'invalid'
    && hasValidCalibration;
};

const normalizePredictionArray = <T extends ProductionPredictionPoint>(
  value: unknown,
  predicate: (point: unknown) => point is T,
): T[] | null => {
  if (
    !Array.isArray(value)
    || value.length === 0
    || value.length > PRODUCTION_FORECAST_PERIODS_MAX
    || !value.every(predicate)
  ) {
    return null;
  }
  const versions = new Set(value.map((point) =>
    getPredictionIntervalContractVersion(point as Record<string, unknown>),
  ));
  return versions.size === 1 ? value : null;
};

export const normalizeProductionForecastResults = (
  value: unknown,
): ExperimentState['production_forecast_results'] => {
  return normalizePredictionArray(value, isProductionPredictionPoint);
};

export const normalizeWritableProductionForecastResults = (
  value: unknown,
): WritableProductionPredictionPoint[] | null =>
  normalizePredictionArray(value, isWritableProductionPredictionPoint);

export type WritableProductionForecastSnapshot =
  | {
    contractVersion: 'v1';
    predictions: LegacyProductionPredictionPoint[];
    forecastEvidence: null;
  }
  | {
    contractVersion: 'v2';
    predictions: CurrentProductionPredictionPoint[];
    forecastEvidence: string;
  };

export const normalizeWritableProductionForecastSnapshot = (
  forecasts: unknown,
  evidence: unknown,
): WritableProductionForecastSnapshot | null => {
  const predictions = normalizeWritableProductionForecastResults(forecasts);
  if (!predictions) return null;

  const contractVersion = getPredictionIntervalContractVersion(
    predictions[0] as unknown as Record<string, unknown>,
  );
  if (contractVersion === 'v1') {
    // A v1 request targets the old strict update schema, which does not know
    // the evidence field. Even a blank token is a mixed-version snapshot.
    return evidence === null || evidence === undefined
      ? {
        contractVersion,
        predictions: predictions as LegacyProductionPredictionPoint[],
        forecastEvidence: null,
      }
      : null;
  }

  if (contractVersion === 'v2') {
    const forecastEvidence = normalizeProductionForecastEvidence(evidence);
    return forecastEvidence
      ? {
        contractVersion,
        predictions: predictions as CurrentProductionPredictionPoint[],
        forecastEvidence,
      }
      : null;
  }

  return null;
};

export const isProductionMpsRow = (value: unknown): value is MPSTableRow => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some((key) => !MPS_ROW_FIELDS.has(key))) {
    return false;
  }

  return Number.isInteger(row.period)
    && Number(row.period) >= 1
    && Number(row.period) <= PRODUCTION_FORECAST_PERIODS_MAX
    && typeof row.period_label === 'string'
    && row.period_label.length > 0
    && [
      row.demand_forecast,
      row.safety_stock,
      row.forecast_quantity,
      row.planned_production,
      row.beginning_inventory,
      row.production_output,
      row.ending_inventory,
      row.stockout,
    ].every((item) => isFiniteNumber(item) && item >= 0)
    && isFiniteNumber(row.service_level)
    && row.service_level >= 0
    && row.service_level <= 1;
};

export const normalizeProductionMpsTable = (value: unknown): MPSTableRow[] => {
  if (
    !Array.isArray(value)
    || value.length > PRODUCTION_FORECAST_PERIODS_MAX
    || !value.every(isProductionMpsRow)
  ) {
    return [];
  }
  const rows = value as MPSTableRow[];
  return rows.every(
    (row, index) => row.period === index + 1 && row.period_label === `期 ${index + 1}`,
  )
    ? rows
    : [];
};

export const resolveProductionServiceLevelPair = (
  serviceLevelValue: unknown,
  zScoreValue: unknown,
) => {
  const serviceLevel = toFiniteNumber(serviceLevelValue);
  const zScore = toFiniteNumber(zScoreValue);
  if (serviceLevel === null || zScore === null) return null;
  return PRODUCTION_SERVICE_LEVEL_PAIRS.find(
    (pair) => numbersEqual(serviceLevel, pair.serviceLevel)
      && numbersEqual(zScore, pair.zScore),
  ) ?? null;
};

export const getCompletedProductionPlanError = (
  snapshot: Record<string, unknown>,
  mode: 'current-write' | 'historical-read' = 'current-write',
): string | null => {
  if (!toBoolean(snapshot.production_plan_completed)) {
    return '生产计划尚未标记为完成';
  }

  const periods = toFiniteNumber(snapshot.production_forecast_periods);
  // The backend grandfathers a single-period plan on a completed v1 record
  // (`minimumPeriods` in fzbe `getCompletedProductionPlanValidationError`).
  // Historical reads must match, or the client calls an experiment invalid
  // that the server happily serves.
  const minimumPeriods = mode === 'historical-read'
    ? 1
    : PRODUCTION_FORECAST_PERIODS_MIN;
  if (
    periods === null
    || !Number.isInteger(periods)
    || periods < minimumPeriods
    || periods > PRODUCTION_FORECAST_PERIODS_MAX
  ) {
    return `预测期数必须是 ${minimumPeriods}-${PRODUCTION_FORECAST_PERIODS_MAX} 的整数`;
  }

  const forecasts = mode === 'historical-read'
    ? normalizeProductionForecastResults(snapshot.production_forecast_results)
    : normalizeWritableProductionForecastResults(snapshot.production_forecast_results);
  if (!forecasts || forecasts.length !== periods) {
    return '生产预测结果必须完整覆盖全部预测期';
  }

  const forecastContractVersion = getPredictionIntervalContractVersion(
    forecasts[0] as Record<string, unknown>,
  );
  if (forecastContractVersion === 'v1') {
    // The old backend update object is strict and has no evidence property.
    // Reject mixed snapshots here so serialization cannot accidentally send
    // a v2-only field alongside v1 rows.
    if (
      snapshot.production_forecast_evidence !== null
      && snapshot.production_forecast_evidence !== undefined
    ) {
      return '旧版生产预测不能携带新版签名凭证';
    }
  } else if (
    // Immutable completed history may be displayed after key rotation, but a
    // current v2 write or reusable active draft always needs its signed token.
    mode === 'current-write'
    || snapshot.status !== 'Completed'
  ) {
    if (!normalizeProductionForecastEvidence(snapshot.production_forecast_evidence)) {
      return '生产预测缺少服务端生成的有效凭证，请重新生成预测';
    }
  }

  // A v1 record predates both the row-level MPS contract and the exact replay
  // rules, so neither proves anything about whether the student completed the
  // plan. The backend grandfathers these on row count alone — see the
  // `version === "v1"` branch of `getCompletedProductionPlanValidationError`
  // in fzbe — and the two must agree, or the client calls an experiment
  // invalid that the server serves as valid.
  //
  // Deciding "is this plan complete" and deciding "can these rows be rendered
  // safely" are separate questions. Only the first is answered here; the
  // second stays with `normalizeProductionMpsTable`, which still drops rows
  // that would render as, say, a 10000% service level.
  //
  // The backend runs the same count through `jsonPreprocess`, so it would also
  // accept the raw JSON string straight out of the column. This function does
  // not, and does not need to: `normalizeExperimentRow` parses every JSON
  // column before the API responds, so a client only ever sees arrays. Adding
  // string parsing here would add a branch nothing can reach.
  if (mode === 'historical-read' && forecasts.some((point) => !hasPredictionInterval(point))) {
    const legacyRows = Array.isArray(snapshot.production_mps_table)
      ? snapshot.production_mps_table
      : [];
    return legacyRows.length === periods
      ? null
      : 'MPS 表必须包含与预测期数一致的完整连续行';
  }

  const mpsTable = normalizeProductionMpsTable(snapshot.production_mps_table);
  if (mpsTable.length !== periods) {
    return 'MPS 表必须包含与预测期数一致的完整连续行';
  }

  const servicePair = resolveProductionServiceLevelPair(
    snapshot.production_target_service_level,
    snapshot.production_safety_stock_z_score,
  );
  if (!servicePair) {
    return '目标服务水平与安全库存 Z 值不是受支持的配对';
  }

  const initialInventory = toFiniteNumber(snapshot.production_initial_inventory);
  if (initialInventory === null || initialInventory < 0) {
    return '期初库存必须是非负有限数字';
  }

  const capacityMode = snapshot.production_capacity_mode;
  const capacity = toFiniteNumber(snapshot.production_capacity);
  const customCapacity = toFiniteNumber(snapshot.production_custom_capacity);
  if (!['scenario', 'auto', 'custom'].includes(String(capacityMode))) {
    return '产能模式无效';
  }
  if (capacity === null || !Number.isInteger(capacity) || capacity < 0) {
    return '生产产能必须是非负整数';
  }
  if (
    capacityMode === 'scenario'
    && !['tight', 'normal', 'abundant'].includes(
      String(snapshot.production_capacity_scenario),
    )
  ) {
    return '场景产能模式必须选择有效的产能场景';
  }
  if (capacityMode === 'auto' && mode === 'current-write') {
    return '自动产能模式已停用，请选择场景产能或自定义产能';
  }
  if (capacityMode === 'scenario') {
    const scenario = String(snapshot.production_capacity_scenario);
    const expectedCapacity = calculateCapacityScenarioOptions(
      forecasts,
      servicePair.zScore,
    ).find((option) => option.id === scenario)?.capacity;
    if (expectedCapacity === undefined || capacity !== expectedCapacity) {
      return `生产产能与 ${scenario} 场景的计算结果不一致`;
    }
  }
  if (
    capacityMode === 'custom'
    && (
      customCapacity === null
      || !Number.isInteger(customCapacity)
      || customCapacity <= 0
      || customCapacity !== capacity
    )
  ) {
    return '自定义产能必须是正整数并与生产产能一致';
  }

  // 与后端 buildCanonicalProductionMps 逐格一致（fzbe/docs/production-plan-mps.md）：
  // 余额 = 上月余额 + 产出量 - 需求量；投入量 = 预测量 - 上月库存量 + 上月缺货量。
  let previousBalance = initialInventory;
  for (let index = 0; index < periods; index += 1) {
    const row = mpsTable[index]!;
    const forecast = forecasts[index]!;
    const previous = index > 0 ? mpsTable[index - 1]! : null;
    const demand = Math.max(0, Math.round(forecast.prediction));
    const safetyStock = index === 0
      ? 0
      : Math.max(0, Math.round(servicePair.zScore * forecast.std_dev));
    const forecastQuantity = demand + safetyStock;
    const beginningInventory = Math.max(0, previousBalance);
    const productionOutput = previous
      ? Math.max(0, Math.min(previous.planned_production, capacity))
      : demand;
    const balance = previousBalance + productionOutput - demand;
    const endingInventory = Math.max(0, balance);
    const stockout = Math.max(0, -balance);
    const serviceLevel = demand > 0 ? Math.max(0, 1 - stockout / demand) : 1;
    const plannedProduction = Math.max(0, forecastQuantity - previousBalance);
    const expectedValues = {
      demand_forecast: demand,
      safety_stock: safetyStock,
      forecast_quantity: forecastQuantity,
      planned_production: plannedProduction,
      beginning_inventory: beginningInventory,
      production_output: productionOutput,
      ending_inventory: endingInventory,
      stockout,
      service_level: serviceLevel,
    } as const;

    for (const [field, expected] of Object.entries(expectedValues)) {
      if (!numbersEqual(row[field as keyof typeof expectedValues], expected)) {
        return `MPS 第 ${index + 1} 行的 ${field} 与生产计划公式不一致`;
      }
    }
    previousBalance = balance;
  }

  return null;
};
