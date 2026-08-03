/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import type { AdfStationarityRow } from '../../../contexts/ExperimentContext.zustand';
import {
  getDifferencingGuidance,
  getRecommendedDifferencingOrder,
} from './adfGuidance';

const row = (
  diffOrder: number,
  stationary: boolean,
  pValue: number,
): AdfStationarityRow => ({
  diff_order: diffOrder,
  statistic: -2,
  p_value: pValue,
  used_lags: 1,
  n_obs: 20,
  stationary,
  critical_values: {
    '1%': -3.8,
    '5%': -3,
    '10%': -2.6,
  },
});

describe('ADF differencing guidance', () => {
  it('recommends the smallest order with evidence against a unit root', () => {
    const results = [
      row(2, true, 0.01),
      row(0, false, 0.4),
      row(1, true, 0.03),
    ];

    expect(getRecommendedDifferencingOrder(results)).toBe(1);
  });

  it('returns no recommendation when no order crosses the evidence threshold', () => {
    expect(getRecommendedDifferencingOrder([
      row(0, false, 0.8),
      row(1, false, 0.4),
      row(2, false, 0.2),
    ])).toBeNull();
  });

  it('allows a valid order when ADF evidence is insufficient', () => {
    const guidance = getDifferencingGuidance(0, [row(0, false, 0.71)]);

    expect(guidance.canContinue).toBe(true);
    expect(guidance.evidence).toBe('advisory');
    expect(guidance.detail).toContain('不能证明序列不平稳');
  });

  it('only marks the smallest stationary order as supported', () => {
    const results = [
      row(0, true, 0.01),
      row(1, true, 0.005),
      row(2, true, 0.001),
    ];

    const smallest = getDifferencingGuidance(0, results);
    expect(smallest.evidence).toBe('supported');
    expect(smallest.message).toContain('最小满足阈值');

    const overDifferenced = getDifferencingGuidance(2, results);
    expect(overDifferenced.canContinue).toBe(true);
    expect(overDifferenced.evidence).toBe('advisory');
    expect(overDifferenced.message).toContain('过度差分风险');
    expect(overDifferenced.detail).toContain('更小的 d = 0');
    expect(overDifferenced.detail).toContain('不能证明较大的差分阶数更合适');
  });

  it('still blocks missing, non-integer, and out-of-range orders', () => {
    const results = [row(0, true, 0.01)];

    expect(getDifferencingGuidance('', results).canContinue).toBe(false);
    expect(getDifferencingGuidance(0.5, results).canContinue).toBe(false);
    expect(getDifferencingGuidance(3, results).canContinue).toBe(false);
    expect(getDifferencingGuidance(1, results).canContinue).toBe(false);
  });
});
