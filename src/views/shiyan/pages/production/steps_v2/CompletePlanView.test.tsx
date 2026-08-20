/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { buildInitialState } from '../../../store/experiment/initialState';
import type { ExperimentState } from '../../../store/experiment/types';
import {
  ProductionPlanProvider,
  useProductionPlan,
} from '../ProductionPlanContextV2';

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

const currentPredictions = [201, 211].map((prediction) => ({
  prediction,
  std_dev: 12,
  upper_error_p99: 28,
  uncertainty_source: 'empirical' as const,
  calibration_mean_error: 2,
  calibration_count: 9,
  interval_lower: prediction - 20,
  interval_upper: prediction + 20,
  interval_level: 0.95 as const,
  interval_kind: 'empirical_residual_quantile' as const,
  coverage_claim: 'none' as const,
}));

const staleEvidenceError = Object.assign(new Error('stale forecast rejected'), {
  payload: { code: 'PRODUCTION_FORECAST_EVIDENCE_STALE' },
});
const freshPredictionResponse = {
  status: 'success' as const,
  results: {
    predictions: currentPredictions,
    forecast_evidence: 'fresh-v2-evidence',
  },
};
const updateState = mock(async (
  _updates: Partial<ExperimentState>,
  _options?: {
    forceSync?: boolean;
    throwOnSyncError?: boolean;
    includeUnchangedFields?: ReadonlyArray<keyof ExperimentState>;
  },
) => undefined);
const predictWithBestModel = mock(async () => freshPredictionResponse);
let liveExperimentState: {
  experiment_id: number;
  selected_best_model: ExperimentState['selected_best_model'];
} = {
  experiment_id: 7,
  selected_best_model: 'ma',
};

const useExperimentStore = Object.assign(
  () => ({
    state: liveExperimentState,
    updateState,
  }),
  {
    getState: () => ({
      state: liveExperimentState,
      updateState,
    }),
  },
);

beforeEach(() => {
  latestContext = null;
  liveExperimentState = {
    experiment_id: 7,
    selected_best_model: 'ma',
  };
  updateState.mockReset();
  updateState.mockRejectedValueOnce(staleEvidenceError);
  predictWithBestModel.mockReset();
  predictWithBestModel.mockResolvedValue(freshPredictionResponse);
});

class MockProductionPredictionError extends Error {}

mock.module(modulePath('../../../contexts/ExperimentContext.zustand.tsx'), () => ({
  useExperiment: () => ({
    state: liveExperimentState,
    updateState,
  }),
  useExperimentStore,
}));

mock.module(modulePath('../../../services/modelLifecycle.ts'), () => ({
  ProductionPredictionError: MockProductionPredictionError,
  predictWithBestModel,
}));

type ProductionContext = ReturnType<typeof useProductionPlan>;
let latestContext: ProductionContext | null = null;

const ContextObserver = () => {
  latestContext = useProductionPlan();
  return null;
};

const TestProvider = ({
  children,
  model = 'ma',
  predictions = legacyPredictions,
  forecastPeriods = 2,
}: {
  children: ReactNode;
  model?: 'ma' | 'arima';
  predictions?: ExperimentState['production_forecast_results'];
  forecastPeriods?: number;
}) => (
  <ProductionPlanProvider
    initialModel={model}
    avgDemand={100}
    persistedState={{
      ...buildInitialState(),
      experiment_id: 7,
      selected_best_model: model,
      production_forecast_periods: forecastPeriods,
      production_initial_inventory: 0,
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_forecast_results: predictions,
      production_capacity_mode: 'custom',
      production_capacity_scenario: 'abundant',
      production_capacity: 200,
      production_custom_capacity: 200,
    }}
  >
    <ContextObserver />
    {children}
  </ProductionPlanProvider>
);

const seedCompletedTeaching = () => {
  act(() => {
    latestContext!.fillPeriod1Data({
      demandForecast: 100,
      safetyStock: 0,
      plannedProduction: 100,
      beginningInventory: 0,
      productionOutput: 100,
      endingInventory: 0,
      stockout: 0,
      serviceLevel: 1,
    });
    latestContext!.updatePeriod2Data({
      demandForecast: 110,
      safetyStock: 17,
      plannedProduction: 127,
      beginningInventory: 0,
      productionOutput: 100,
      endingInventory: 0,
      stockout: 10,
      serviceLevel: 1 - (10 / 110),
    });
    for (let step = 0; step < 5; step += 1) {
      latestContext!.completeCurrentStep();
    }
    latestContext!.hideCompletePlanTeaching();
  });
};

describe('CompletePlanView forecast compatibility recovery', () => {
  it('persists the fresh snapshot, clears stale teaching state, and does not save a mixed plan', async () => {
    const { default: CompletePlanView } = await import('./CompletePlanView');
    const view = render(<TestProvider><div /></TestProvider>);

    await waitFor(() => expect(latestContext).not.toBeNull());
    seedCompletedTeaching();

    view.rerender(<TestProvider><CompletePlanView /></TestProvider>);

    await waitFor(() => expect(updateState).toHaveBeenCalledTimes(1));
    const firstSave = updateState.mock.calls[0]![0];
    expect(firstSave.production_plan_completed).toBeTrue();
    expect(firstSave.production_forecast_results).toEqual(legacyPredictions);
    expect(firstSave.production_mps_table).toEqual(expect.arrayContaining([
      expect.objectContaining({ period: 1, demand_forecast: 100 }),
      expect.objectContaining({ period: 2, demand_forecast: 110 }),
    ]));

    await waitFor(() => {
      expect(view.getByText('当前缓存的生产预测已失效，请重新生成需求预测后再保存。')).toBeDefined();
    });
    fireEvent.click(view.getByRole('button', { name: '重新生成完整计划' }));

    await waitFor(() => expect(updateState).toHaveBeenCalledTimes(2));
    expect(predictWithBestModel).toHaveBeenCalledWith('ma', 7, 2);

    const refreshUpdate = updateState.mock.calls[1]?.[0];
    expect(refreshUpdate).toMatchObject({
      production_plan_completed: false,
      production_forecast_periods: 2,
      production_initial_inventory: null,
      production_target_service_level: null,
      production_safety_stock_z_score: null,
      production_forecast_results: currentPredictions,
      production_forecast_evidence: 'fresh-v2-evidence',
      production_mps_table: [],
      production_capacity_mode: null,
      production_capacity_scenario: null,
      production_capacity: null,
      production_custom_capacity: null,
      quiz_about_plan_completed: false,
    });
    expect(updateState.mock.calls[1]?.[1]).toMatchObject({
      forceSync: true,
      throwOnSyncError: true,
      includeUnchangedFields: [
        'production_forecast_results',
        'production_forecast_evidence',
      ],
    });

    await waitFor(() => {
      expect(view.getByText('需求预测已更新。原教学计算已清除，请从第1步重新完成生产计划。')).toBeDefined();
    });
    expect(updateState).toHaveBeenCalledTimes(2);
    expect(latestContext!.state).toMatchObject({
      currentStep: 1,
      completedSteps: [],
      predictions: currentPredictions,
      forecastEvidence: 'fresh-v2-evidence',
      fullMPSTable: [],
      isFullPlanGenerated: false,
      isCompletePlanTeachingHidden: false,
      targetServiceLevel: null,
      safetyStockZScore: null,
      productionCapacity: null,
      customCapacity: null,
      isSaving: false,
      savingError: null,
      hasSavedToGlobal: false,
    });
    expect(latestContext!.state.period1Data.demandForecast).toBeNull();
    expect(latestContext!.state.period2Data.demandForecast).toBeNull();
  });

  it('rejects a surplus fresh response without truncating its signed snapshot', async () => {
    const { default: CompletePlanView } = await import('./CompletePlanView');
    const surplusResponse = {
      status: 'success' as const,
      results: {
        predictions: [...currentPredictions, {
          ...currentPredictions[1]!,
          prediction: 221,
          interval_lower: 201,
          interval_upper: 241,
        }],
        forecast_evidence: 'surplus-v2-evidence',
      },
    };
    predictWithBestModel.mockResolvedValueOnce(surplusResponse);

    const view = render(<TestProvider><div /></TestProvider>);
    await waitFor(() => expect(latestContext).not.toBeNull());
    seedCompletedTeaching();
    view.rerender(<TestProvider><CompletePlanView /></TestProvider>);

    await waitFor(() => expect(updateState).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(view.getByText('当前缓存的生产预测已失效，请重新生成需求预测后再保存。')).toBeDefined();
    });
    fireEvent.click(view.getByRole('button', { name: '重新生成完整计划' }));
    await waitFor(() => expect(predictWithBestModel).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(view.getByText('生成完整生产计划失败，请稍后重试')).toBeDefined();
    });

    expect(updateState).toHaveBeenCalledTimes(1);
    expect(latestContext!.state.predictions).toEqual(legacyPredictions);
    expect(latestContext!.state.forecastEvidence).toBeNull();
  });

  it('rejects a surplus cached snapshot and requests an untouched replacement', async () => {
    const { default: CompletePlanView } = await import('./CompletePlanView');
    const surplusCached = [...legacyPredictions, {
      ...legacyPredictions[1]!,
      prediction: 120,
    }];
    updateState.mockReset();
    updateState.mockResolvedValue(undefined);
    predictWithBestModel.mockImplementationOnce(() => new Promise(() => undefined));

    const view = render(<TestProvider predictions={surplusCached}><div /></TestProvider>);
    await waitFor(() => expect(latestContext).not.toBeNull());
    seedCompletedTeaching();
    view.rerender(
      <TestProvider predictions={surplusCached}><CompletePlanView /></TestProvider>,
    );

    await waitFor(() => expect(predictWithBestModel).toHaveBeenCalledWith('ma', 7, 2));
    expect(updateState).not.toHaveBeenCalled();
    expect(latestContext!.state.predictions).toEqual(surplusCached);
    view.unmount();
  });

  it('rejects a surplus initial prediction before persisting evidence', async () => {
    const { default: NewStep1 } = await import('./NewStep1');
    const sixPredictions = Array.from({ length: 7 }, (_, index) => ({
      ...currentPredictions[index % currentPredictions.length]!,
      prediction: 200 + index,
      interval_lower: 180 + index,
      interval_upper: 220 + index,
    }));
    predictWithBestModel.mockResolvedValueOnce({
      status: 'success',
      results: {
        predictions: sixPredictions,
        forecast_evidence: 'surplus-step1-evidence',
      },
    });
    updateState.mockReset();
    updateState.mockResolvedValue(undefined);

    const view = render(
      <TestProvider predictions={null} forecastPeriods={6}><NewStep1 /></TestProvider>,
    );
    await waitFor(() => expect(latestContext).not.toBeNull());
    fireEvent.click(view.getByRole('button', { name: '预测第一期需求' }));

    await waitFor(() => expect(predictWithBestModel).toHaveBeenCalledWith(
      'ma',
      7,
      6,
      expect.any(Object),
    ));
    await waitFor(() => {
      expect(view.getByText('生成预测失败，请稍后重试。')).toBeDefined();
    });
    expect(updateState).not.toHaveBeenCalled();
    expect(latestContext!.state.predictions).toBeNull();
    expect(latestContext!.state.forecastEvidence).toBeNull();
  });

  it('ignores a deferred prediction response after the provider lineage remounts', async () => {
    const { default: CompletePlanView } = await import('./CompletePlanView');
    let resolvePrediction: ((response: typeof freshPredictionResponse) => void) | null = null;
    predictWithBestModel.mockImplementationOnce(() => new Promise((resolve) => {
      resolvePrediction = resolve;
    }));

    const view = render(<TestProvider><div /></TestProvider>);
    await waitFor(() => expect(latestContext).not.toBeNull());
    seedCompletedTeaching();
    view.rerender(<TestProvider><CompletePlanView /></TestProvider>);

    await waitFor(() => expect(updateState).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(view.getByText('当前缓存的生产预测已失效，请重新生成需求预测后再保存。')).toBeDefined();
    });
    fireEvent.click(view.getByRole('button', { name: '重新生成完整计划' }));
    await waitFor(() => expect(predictWithBestModel).toHaveBeenCalledTimes(1));
    expect(updateState).toHaveBeenCalledTimes(1);

    view.rerender(<TestProvider model="arima"><div data-testid="replacement-lineage" /></TestProvider>);
    expect(view.getByTestId('replacement-lineage')).toBeDefined();
    expect(latestContext!.state).toMatchObject({
      selectedBestModel: 'arima',
      currentStep: 1,
      completedSteps: [],
      predictions: null,
      forecastEvidence: null,
      fullMPSTable: [],
      isFullPlanGenerated: false,
      productionCapacity: null,
      customCapacity: null,
      hasSavedToGlobal: false,
    });

    await act(async () => {
      resolvePrediction!(freshPredictionResponse);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    // The stale MA completion must not persist its forecast or touch the new
    // ARIMA provider after the lineage-key remount.
    expect(updateState).toHaveBeenCalledTimes(1);
    expect(latestContext!.state).toMatchObject({
      selectedBestModel: 'arima',
      predictions: null,
      forecastEvidence: null,
      fullMPSTable: [],
      completedSteps: [],
      hasSavedToGlobal: false,
    });
  });

  it('does not persist a forecast after the live selected model has changed', async () => {
    const { default: CompletePlanView } = await import('./CompletePlanView');
    let resolvePrediction: ((response: typeof freshPredictionResponse) => void) | null = null;
    predictWithBestModel.mockImplementationOnce(() => new Promise((resolve) => {
      resolvePrediction = resolve;
    }));

    const view = render(<TestProvider><div /></TestProvider>);
    await waitFor(() => expect(latestContext).not.toBeNull());
    seedCompletedTeaching();
    view.rerender(<TestProvider><CompletePlanView /></TestProvider>);

    await waitFor(() => expect(updateState).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(view.getByText('当前缓存的生产预测已失效，请重新生成需求预测后再保存。')).toBeDefined();
    });
    fireEvent.click(view.getByRole('button', { name: '重新生成完整计划' }));
    await waitFor(() => expect(predictWithBestModel).toHaveBeenCalledTimes(1));
    expect(updateState).toHaveBeenCalledTimes(1);

    liveExperimentState = {
      experiment_id: 7,
      selected_best_model: 'arima',
    };

    await act(async () => {
      resolvePrediction!(freshPredictionResponse);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(updateState).toHaveBeenCalledTimes(1);
    expect(latestContext!.state.predictions).toEqual(legacyPredictions);
  });
});
