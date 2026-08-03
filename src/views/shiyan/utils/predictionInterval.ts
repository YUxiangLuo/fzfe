export const PREDICTION_INTERVAL_KINDS = [
  'model_prediction_interval',
  'empirical_residual_quantile',
  'normal_approximation',
  'fallback_normal_approximation',
] as const;

export type PredictionIntervalKind = (typeof PREDICTION_INTERVAL_KINDS)[number];
export type PredictionCoverageClaim = 'model_nominal' | 'none';

export interface PredictionIntervalMetadata {
  interval_lower: number;
  interval_upper: number;
  interval_level: 0.95;
  interval_kind: PredictionIntervalKind;
  coverage_claim: PredictionCoverageClaim;
}

export const PREDICTION_INTERVAL_FIELDS = [
  'interval_lower',
  'interval_upper',
  'interval_level',
  'interval_kind',
  'coverage_claim',
] as const satisfies readonly (keyof PredictionIntervalMetadata)[];

export type LegacyPredictionInterval = {
  [Key in keyof PredictionIntervalMetadata]?: never;
};

export type VersionedPredictionInterval =
  | LegacyPredictionInterval
  | PredictionIntervalMetadata;

export const isPredictionIntervalKind = (
  value: unknown,
): value is PredictionIntervalKind =>
  typeof value === 'string'
  && PREDICTION_INTERVAL_KINDS.includes(value as PredictionIntervalKind);

export const expectedCoverageClaim = (
  kind: PredictionIntervalKind,
): PredictionCoverageClaim =>
  kind === 'model_prediction_interval' ? 'model_nominal' : 'none';

export const hasValidPredictionInterval = (
  value: Record<string, unknown>,
): value is Record<string, unknown> & PredictionIntervalMetadata => {
  const lower = value.interval_lower;
  const upper = value.interval_upper;
  const level = value.interval_level;
  const kind = value.interval_kind;
  const coverageClaim = value.coverage_claim;

  return typeof lower === 'number'
    && Number.isFinite(lower)
    && typeof upper === 'number'
    && Number.isFinite(upper)
    && lower <= upper
    && typeof level === 'number'
    && Number.isFinite(level)
    && Math.abs(level - 0.95) <= 1e-9
    && isPredictionIntervalKind(kind)
    && coverageClaim === expectedCoverageClaim(kind);
};

export type PredictionIntervalContractVersion = 'v1' | 'v2' | 'invalid';

/**
 * v1 predictions predate interval metadata. A point is v2 only when all five
 * interval fields are present and valid. Treating a partial payload as v1
 * would silently hide a backend contract error, so partial metadata is always
 * invalid.
 */
export const getPredictionIntervalContractVersion = (
  value: Record<string, unknown>,
): PredictionIntervalContractVersion => {
  const presentFields = PREDICTION_INTERVAL_FIELDS.filter((field) =>
    Object.prototype.hasOwnProperty.call(value, field),
  );

  if (presentFields.length === 0) return 'v1';
  if (presentFields.length !== PREDICTION_INTERVAL_FIELDS.length) return 'invalid';
  return hasValidPredictionInterval(value) ? 'v2' : 'invalid';
};

export const hasPredictionInterval = (
  value: VersionedPredictionInterval,
): value is PredictionIntervalMetadata =>
  getPredictionIntervalContractVersion(value as Record<string, unknown>) === 'v2';
