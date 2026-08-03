import { useState, useCallback, useEffect } from 'react';
import { useLocation } from 'react-router';
import { useExperiment } from '../../../contexts/ExperimentContext.zustand';
import type { ExperimentState } from '../../../store/experiment/types';
import { alignPredictionRows, parseModelMetrics, type ModelMetrics, type PredictionRow } from '../resultAlignment';
import { useGuidedModelTraining } from './useGuidedModelTraining';
import type { GuidedModelType } from '../../../services/guidedTraining';

type SimpleModelType = 'exponential_smoothing' | 'moving_average';

interface SimpleModelConfig<T> {
  type: SimpleModelType;
  guidedModelType?: GuidedModelType;
  stateKeys: {
    param: keyof ExperimentState;
    completed: keyof ExperimentState;
    metricsRmse: keyof ExperimentState;
    metricsMae: keyof ExperimentState;
    metricsR2: keyof ExperimentState;
  };
  paramKey: string;
  validateParam: (param: T) => boolean;
}

interface SimpleModelResults {
  predictions: PredictionRow[];
  metrics: ModelMetrics;
  alphaComparison?: {
    scope?: string;
    selected_alpha?: number;
    validation_count?: number;
    best_alpha_by_rmse?: number;
    candidates?: Array<{
      alpha?: number;
      selected?: boolean;
      rmse?: number;
      mae?: number;
    }>;
  } | null;
}

interface SimpleModelApiResults {
  eval_y_true?: unknown;
  eval_predictions?: unknown;
  prediction_points?: unknown;
  evaluate_months?: unknown;
  metrics: unknown;
  alpha_comparison?: unknown;
}

interface SimpleModelGuidedResult {
  status: string;
  message?: string;
  results: unknown;
  experiment_state_patch?: Record<string, unknown>;
}

export function useSimpleModel<T extends number | ''>(config: SimpleModelConfig<T>) {
  const { state, updateState, productSalesData, setTrainingLock } = useExperiment();
  const location = useLocation();

  const [param, setParam] = useState<T>((state[config.stateKeys.param] as T) ?? '' as T);
  const [results, setResults] = useState<SimpleModelResults | null>(null);
  const guidedModelType: GuidedModelType = config.guidedModelType
    ?? (config.type === 'moving_average' ? 'ma' : 'es');

  const isValidParam = config.validateParam(param);

  const buildRequestBody = useCallback(() => {
    if (!state.experiment_id) {
      return null;
    }

    return {
      experiment_id: state.experiment_id,
      selected_industry: state.selected_industry,
      selected_company: state.selected_company,
      selected_product: state.selected_product,
      data_window_train_start_index: state.data_window_train_start_index,
      data_window_train_end_index: state.data_window_train_end_index,
      data_window_evaluate_start_index: state.data_window_evaluate_start_index,
      data_window_evaluate_end_index: state.data_window_evaluate_end_index,
      [config.paramKey]: param,
    };
  }, [
    config.paramKey,
    param,
    state.data_window_evaluate_end_index,
    state.data_window_evaluate_start_index,
    state.data_window_train_end_index,
    state.data_window_train_start_index,
    state.experiment_id,
    state.selected_company,
    state.selected_industry,
    state.selected_product,
  ]);

  const handleFinalResult = useCallback(async (result: SimpleModelGuidedResult) => {
    if (!result || typeof result !== 'object') {
      throw new Error('模型计算结果格式无效');
    }
    if (result.status !== "success") {
      throw new Error(result.message || "模型计算返回失败状态");
    }

    if (!result.results || typeof result.results !== 'object' || Array.isArray(result.results)) {
      throw new Error('模型计算结果格式无效');
    }
    const apiResults = result.results as SimpleModelApiResults;
    const metrics = parseModelMetrics(apiResults.metrics);
    const fallbackMonths = productSalesData?.monthlySales
      .slice(state.data_window_evaluate_start_index!, state.data_window_evaluate_end_index! + 1)
      .map(item => item.month) || [];

    const modelResults: SimpleModelResults = {
      predictions: alignPredictionRows({
        actualValues: apiResults.eval_y_true,
        predictedValues: apiResults.eval_predictions,
        predictionPoints: apiResults.prediction_points,
        backendMonths: apiResults.evaluate_months,
        fallbackMonths,
      }),
      metrics,
      alphaComparison: apiResults.alpha_comparison
        && typeof apiResults.alpha_comparison === 'object'
        && !Array.isArray(apiResults.alpha_comparison)
        ? apiResults.alpha_comparison as SimpleModelResults['alphaComparison']
        : null,
    };

    const recoveredModelState = {
      [config.stateKeys.param]: param === '' ? null : param,
      [config.stateKeys.metricsRmse]: metrics.rmse,
      [config.stateKeys.metricsMae]: metrics.mae,
      [config.stateKeys.metricsR2]: metrics.r2,
      [config.stateKeys.completed]: true,
      ...(result.experiment_state_patch ?? {}),
    } as Partial<ExperimentState>;
    await updateState(recoveredModelState, { skipSync: true });
    setResults(modelResults);
  }, [
    config.stateKeys,
    param,
    productSalesData,
    state.data_window_evaluate_end_index,
    state.data_window_evaluate_start_index,
    updateState,
  ]);

  const {
    session: guidedSession,
    isLoading,
    error,
    setError,
    retryCount,
    initializeSession: initializeGuidedSession,
    runNextStep: runNextGuidedStep,
    handleRetry,
    discardAndRestart,
    resetGuidedTraining,
  } = useGuidedModelTraining<SimpleModelGuidedResult>({
    modelType: guidedModelType,
    buildRequestBody,
    onFinalResult: handleFinalResult,
    persistDraft: async () => {
      const nextValue = param === '' ? null : param;
      if (state[config.stateKeys.param] === nextValue) return;
      await updateState(
        { [config.stateKeys.param]: nextValue },
        { forceSync: true, throwOnSyncError: true },
      );
    },
    lockPath: location.pathname,
    setTrainingLock,
    getErrorMessage: (jobError) =>
      jobError instanceof Error ? jobError.message : '计算失败，请稍后重试。',
  });

  useEffect(() => {
    setResults(null);
    setError(null);
    resetGuidedTraining();
  }, [param, resetGuidedTraining, setError]);

  const handleCalculate = useCallback(async () => {
    if (!state.experiment_id) {
      setError('实验状态未初始化，无法训练模型。');
      return;
    }

    await runNextGuidedStep();
  }, [runNextGuidedStep, setError, state.experiment_id]);

  const markAsCompleted = useCallback(async () => {
    await updateState(
      { [config.stateKeys.completed]: true },
      { skipSync: true },
    );
  }, [config.stateKeys.completed, updateState]);

  return {
    param,
    setParam,
    results,
    guidedSession,
    isLoading,
    error,
    setError,
    isValidParam,
    handleCalculate,
    initializeGuidedSession,
    runNextGuidedStep,
    markAsCompleted,
    handleRetry,
    discardAndRestart,
    retryCount,
    currentProgress: null,
    progressEvents: [],
  };
}
