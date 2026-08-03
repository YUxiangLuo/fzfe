/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { fireEvent, render, waitFor } from '@testing-library/react';

mock.restore();

const originalConsoleError = console.error;

beforeEach(() => {
  console.error = mock((..._args: unknown[]) => undefined) as typeof console.error;
});

afterEach(() => {
  console.error = originalConsoleError;
});

const modulePath = (relativePath: string) => resolve(import.meta.dir, relativePath);

const legacyPredictions = [100, 110].map((prediction) => ({
  prediction,
  std_dev: 10,
  upper_error_p99: 24,
  uncertainty_source: 'empirical' as const,
  calibration_mean_error: 1,
  calibration_count: 8,
}));

const currentPredictions = [101, 111].map((prediction) => ({
  prediction,
  std_dev: 10,
  upper_error_p99: 24,
  uncertainty_source: 'empirical' as const,
  calibration_mean_error: 1,
  calibration_count: 8,
  interval_lower: prediction - 20,
  interval_upper: prediction + 20,
  interval_level: 0.95 as const,
  interval_kind: 'empirical_residual_quantile' as const,
  coverage_claim: 'none' as const,
}));

const generatedTable = [{ period: 1 }, { period: 2 }];
const generateFullMPS = mock(() => generatedTable);
const savePredictions = mock(() => undefined);
const legacyRejectedError = Object.assign(new Error('legacy forecast rejected'), {
  payload: { code: 'PRODUCTION_FORECAST_LEGACY_REJECTED' },
});
const saveMPSDataToGlobal = mock(async (
  _updateState: unknown,
  _table: unknown,
  _predictions: unknown,
  _forecastEvidence: unknown,
) => undefined);
saveMPSDataToGlobal.mockRejectedValueOnce(legacyRejectedError);

const productionContextValue = {
  state: {
    predictions: legacyPredictions,
    forecastEvidence: null,
    forecastPeriods: 2,
    selectedBestModel: 'ma' as const,
    isFullPlanGenerated: false,
    fullMPSTable: [],
    isSaving: false,
    savingError: null,
    hasSavedToGlobal: false,
    targetServiceLevel: 0.95,
    safetyStockZScore: 1.65,
  },
  generateFullMPS,
  hideCompletePlanTeaching: mock(() => undefined),
  savePredictions,
  saveMPSDataToGlobal,
};

const updateState = mock(async () => undefined);
const predictWithBestModel = mock(async () => ({
  status: 'success' as const,
  results: {
    predictions: currentPredictions,
    forecast_evidence: 'fresh-v2-evidence',
  },
}));

class MockProductionPredictionError extends Error {}

mock.module(modulePath('../ProductionPlanContextV2.tsx'), () => ({
  useProductionPlan: () => productionContextValue,
}));

mock.module(modulePath('../../../contexts/ExperimentContext.zustand.tsx'), () => ({
  useExperiment: () => ({
    state: { experiment_id: 7 },
    updateState,
  }),
}));

mock.module(modulePath('../../../services/modelLifecycle.ts'), () => ({
  ProductionPredictionError: MockProductionPredictionError,
  predictWithBestModel,
}));

describe('CompletePlanView forecast compatibility recovery', () => {
  it('refreshes a cached v1 forecast after the backend explicitly rejects legacy writes', async () => {
    const { default: CompletePlanView } = await import('./CompletePlanView');
    const view = render(<CompletePlanView />);

    await waitFor(() => expect(saveMPSDataToGlobal).toHaveBeenCalledTimes(1));
    expect(predictWithBestModel).not.toHaveBeenCalled();
    expect(saveMPSDataToGlobal.mock.calls[0]?.[2]).toEqual(legacyPredictions);
    expect(saveMPSDataToGlobal.mock.calls[0]?.[3]).toBeNull();

    await waitFor(() => {
      expect(view.getByText('当前缓存的生产预测已失效，请重新生成需求预测后再保存。')).toBeDefined();
    });
    fireEvent.click(view.getByRole('button', { name: '重新生成完整计划' }));

    await waitFor(() => expect(saveMPSDataToGlobal).toHaveBeenCalledTimes(2));
    expect(predictWithBestModel).toHaveBeenCalledTimes(1);
    expect(predictWithBestModel).toHaveBeenCalledWith('ma', 7, 2);
    expect(savePredictions).toHaveBeenCalledWith(currentPredictions, 'fresh-v2-evidence');
    expect(saveMPSDataToGlobal.mock.calls[1]?.[2]).toEqual(currentPredictions);
    expect(saveMPSDataToGlobal.mock.calls[1]?.[3]).toBe('fresh-v2-evidence');
  });
});
