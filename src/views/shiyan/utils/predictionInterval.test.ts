/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import { getPredictionIntervalContractVersion } from './predictionInterval';

const currentInterval = {
  interval_lower: 90,
  interval_upper: 110,
  interval_level: 0.95,
  interval_kind: 'empirical_residual_quantile',
  coverage_claim: 'none',
};

describe('versioned prediction interval contract', () => {
  it('classifies all five absent fields as v1', () => {
    expect(getPredictionIntervalContractVersion({
      prediction: 100,
      std_dev: 4,
    })).toBe('v1');
  });

  it('classifies all five valid fields as v2', () => {
    expect(getPredictionIntervalContractVersion(currentInterval)).toBe('v2');
  });

  it('rejects partial fields, including an explicitly undefined field', () => {
    expect(getPredictionIntervalContractVersion({
      interval_lower: 90,
    })).toBe('invalid');
    expect(getPredictionIntervalContractVersion({
      ...currentInterval,
      interval_upper: undefined,
    })).toBe('invalid');
  });

  it('rejects invalid bounds and kind-to-claim combinations', () => {
    expect(getPredictionIntervalContractVersion({
      ...currentInterval,
      interval_lower: 120,
    })).toBe('invalid');
    expect(getPredictionIntervalContractVersion({
      ...currentInterval,
      coverage_claim: 'model_nominal',
    })).toBe('invalid');
  });
});
