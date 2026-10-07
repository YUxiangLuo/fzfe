/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import {
  getCompletedProductionPlanError,
  hasReusableProductionForecastSnapshot,
  isProductionForecastEvidenceError,
  isProductionForecastRefreshRequiredError,
  normalizeProductionForecastEvidence,
  PRODUCTION_FORECAST_EVIDENCE_MAX_LENGTH,
  normalizeProductionForecastResults,
  normalizeProductionMpsTable,
  normalizeWritableProductionForecastSnapshot,
  normalizeWritableProductionForecastResults,
} from './productionPlanContract';
import { PRODUCTION_PLAN_PARITY_CASES } from '../../../../tests/e2e/helpers/production-plan-contract-parity';

const prediction = (value: number) => ({
  prediction: value,
  std_dev: 10,
  upper_error_p99: 24,
  uncertainty_source: 'empirical' as const,
  calibration_mean_error: 1,
  calibration_count: 8,
  interval_lower: value - 20,
  interval_upper: value + 20,
  interval_level: 0.95 as const,
  interval_kind: 'empirical_residual_quantile' as const,
  coverage_claim: 'none' as const,
});

const legacyPrediction = (value: number) => {
  const {
    interval_lower: _lower,
    interval_upper: _upper,
    interval_level: _level,
    interval_kind: _kind,
    coverage_claim: _claim,
    ...legacy
  } = prediction(value);
  return legacy;
};

const buildValidPlan = () => ({
  status: 'In Progress',
  production_plan_completed: true,
  production_forecast_periods: 2,
  production_initial_inventory: 0,
  production_target_service_level: 0.95,
  production_safety_stock_z_score: 1.65,
  production_forecast_results: [prediction(100), prediction(110)],
  production_forecast_evidence: 'test-signed-evidence',
  production_mps_table: [
    {
      period: 1,
      period_label: '期 1',
      demand_forecast: 100,
      safety_stock: 0,
      forecast_quantity: 100,
      planned_production: 100,
      beginning_inventory: 0,
      production_output: 100,
      ending_inventory: 0,
      stockout: 0,
      service_level: 1,
    },
    {
      period: 2,
      period_label: '期 2',
      demand_forecast: 110,
      safety_stock: 17,
      forecast_quantity: 127,
      planned_production: 127,
      beginning_inventory: 0,
      production_output: 100,
      ending_inventory: 0,
      stockout: 10,
      service_level: 1 - (10 / 110),
    },
  ],
  production_capacity_mode: 'scenario',
  production_capacity_scenario: 'normal',
  production_capacity: 114,
  production_custom_capacity: null,
});

describe('production plan contract', () => {
  it('reuses only a complete v1/no-evidence or v2/signed-evidence snapshot', () => {
    const forecasts = [prediction(100), prediction(110)];
    const legacyForecasts = [legacyPrediction(100), legacyPrediction(110)];

    expect(hasReusableProductionForecastSnapshot(forecasts, 'opaque-token')).toBeTrue();
    expect(hasReusableProductionForecastSnapshot(forecasts, null)).toBeFalse();
    expect(hasReusableProductionForecastSnapshot(forecasts, '   ')).toBeFalse();
    expect(hasReusableProductionForecastSnapshot(legacyForecasts, null)).toBeTrue();
    expect(hasReusableProductionForecastSnapshot(legacyForecasts, 'opaque-token')).toBeFalse();
    expect(hasReusableProductionForecastSnapshot([
      { prediction: 100, std_dev: 10 },
    ], null)).toBeFalse();
    expect(hasReusableProductionForecastSnapshot([], 'opaque-token')).toBeFalse();
    expect(normalizeWritableProductionForecastSnapshot(legacyForecasts, undefined)).toEqual({
      contractVersion: 'v1',
      predictions: legacyForecasts,
      forecastEvidence: null,
    });
    expect(normalizeProductionForecastEvidence(' token-bytes ')).toBe(' token-bytes ');
    expect(normalizeProductionForecastEvidence(
      'x'.repeat(PRODUCTION_FORECAST_EVIDENCE_MAX_LENGTH),
    )).toHaveLength(PRODUCTION_FORECAST_EVIDENCE_MAX_LENGTH);
    expect(normalizeProductionForecastEvidence(
      'x'.repeat(PRODUCTION_FORECAST_EVIDENCE_MAX_LENGTH + 1),
    )).toBeNull();
    expect(isProductionForecastEvidenceError({
      payload: { code: 'PRODUCTION_FORECAST_EVIDENCE_STALE' },
    })).toBeTrue();
    expect(isProductionForecastEvidenceError({
      payload: { code: 'PRODUCTION_PLAN_MISMATCH' },
    })).toBeFalse();
    expect(isProductionForecastRefreshRequiredError({
      payload: { code: 'PRODUCTION_FORECAST_LEGACY_REJECTED' },
    })).toBeTrue();
    expect(isProductionForecastRefreshRequiredError({
      payload: { code: 'PRODUCTION_FORECAST_EVIDENCE_STALE' },
    })).toBeTrue();
    expect(isProductionForecastRefreshRequiredError({
      payload: { code: 'PRODUCTION_PLAN_INVALID' },
    })).toBeFalse();
  });

  it('accepts a complete, aligned, formula-consistent plan', () => {
    expect(getCompletedProductionPlanError(buildValidPlan())).toBeNull();
  });

  it('accepts the complete origin/main v1 core on the transitional write path', () => {
    const plan = buildValidPlan();
    plan.production_forecast_results = [
      legacyPrediction(100),
      legacyPrediction(110),
    ] as typeof plan.production_forecast_results;
    delete (plan as { production_forecast_evidence?: unknown }).production_forecast_evidence;

    expect(getCompletedProductionPlanError(plan)).toBeNull();
    expect(getCompletedProductionPlanError(plan, 'historical-read')).toBeNull();
    expect(normalizeWritableProductionForecastResults(
      plan.production_forecast_results,
    )).toEqual(plan.production_forecast_results);

    plan.production_forecast_evidence = 'mixed-v2-token';
    expect(getCompletedProductionPlanError(plan)).toContain('不能携带');
  });

  it('accepts real minimal v1 rows only for historical reads', () => {
    const historicalPlan = {
      ...buildValidPlan(),
      production_forecast_evidence: null,
      production_forecast_results: [
        { prediction: 100, std_dev: 10, legacy_note: 'old sql row' },
        { prediction: 110, std_dev: 10 },
      ],
    };

    expect(
      getCompletedProductionPlanError(historicalPlan, 'historical-read'),
    ).toBeNull();
    expect(getCompletedProductionPlanError(historicalPlan)).toContain('完整覆盖');
    expect(normalizeProductionForecastResults(
      historicalPlan.production_forecast_results,
    )).toEqual(historicalPlan.production_forecast_results);
    expect(normalizeWritableProductionForecastResults(
      historicalPlan.production_forecast_results,
    )).toBeNull();
    expect(normalizeProductionForecastResults([
      { prediction: -1, std_dev: 10 },
    ])).toBeNull();
    expect(normalizeProductionForecastResults([
      { prediction: 100, std_dev: Number.POSITIVE_INFINITY },
    ])).toBeNull();
  });

  it('rejects partial v2 interval metadata instead of treating it as v1', () => {
    const plan = buildValidPlan();
    plan.production_forecast_results = [
      {
        ...prediction(100),
        interval_upper: undefined,
      },
      prediction(110),
    ] as typeof plan.production_forecast_results;
    expect(getCompletedProductionPlanError(plan)).toContain('完整覆盖');
  });

  it('rejects partial and mixed interval contracts in historical-read mode', () => {
    const partialPlan = {
      ...buildValidPlan(),
      production_forecast_results: [
        { prediction: 100, std_dev: 10, interval_lower: 90 },
        { prediction: 110, std_dev: 10 },
      ],
    };
    expect(
      getCompletedProductionPlanError(partialPlan, 'historical-read'),
    ).toContain('完整覆盖');

    const mixedPlan = {
      ...buildValidPlan(),
      production_forecast_results: [
        { prediction: 100, std_dev: 10 },
        prediction(110),
      ],
    };
    expect(
      getCompletedProductionPlanError(mixedPlan, 'historical-read'),
    ).toContain('完整覆盖');
  });

  it('rejects shape-only rows, horizon mismatches, and forged formula values', () => {
    expect(normalizeProductionMpsTable([{ period: 1 }])).toEqual([]);
    expect(getCompletedProductionPlanError({
      ...buildValidPlan(),
      production_forecast_periods: 3,
    })).toContain('完整覆盖');
    expect(getCompletedProductionPlanError({
      ...buildValidPlan(),
      production_mps_table: [
        buildValidPlan().production_mps_table[0],
        {
          ...buildValidPlan().production_mps_table[1],
          planned_production: 999,
        },
      ],
    })).toContain('公式不一致');
  });

  it('rejects non-canonical service-level pairs and inconsistent custom capacity', () => {
    expect(getCompletedProductionPlanError({
      ...buildValidPlan(),
      production_safety_stock_z_score: 1.64,
    })).toContain('配对');
    expect(getCompletedProductionPlanError({
      ...buildValidPlan(),
      production_capacity_mode: 'custom',
      production_capacity: 120,
      production_custom_capacity: 119,
    })).toContain('自定义产能');
  });

  // The backend implements this same contract independently.
  // `assertProductionPlanContractsAgree` (run by tests/e2e/run.ts) checks both
  // sides against this table; pinning the client side here as well means a
  // frontend-only regression fails in `bun run test:check` instead of waiting
  // for an E2E run.
  describe('cross-repository parity cases', () => {
    for (const parityCase of PRODUCTION_PLAN_PARITY_CASES) {
      it(`${parityCase.valid ? 'accepts' : 'rejects'}: ${parityCase.name}`, () => {
        const error = getCompletedProductionPlanError(
          parityCase.snapshot,
          parityCase.mode,
        );
        if (parityCase.valid) {
          expect(error).toBeNull();
        } else {
          expect(error).not.toBeNull();
        }
      });
    }
  });
});
