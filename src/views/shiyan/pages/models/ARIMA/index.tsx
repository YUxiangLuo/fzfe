import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router';
import ModelStepLayout from '../components/ModelStepLayout';
import Intro from './Intro';
import Stationarity, { type StationarityProps } from './Stationarity';
import AutoregressionInfo from './AutoregressionInfo';
import StationarityTable, { type StationarityTableProps } from './StationarityTable';
import Differencing, { type DifferencingProps } from './Differencing';
import DifferencingInfo from './DifferencingInfo';
import DifferencingValidation, { type DifferencingValidationProps } from './DifferencingValidation';
import InformationCriteriaInfo from './InformationCriteriaInfo';
import AutoParams from './AutoParams';
import ModelComparison from './ModelComparison';
import { useExperiment, type AdfStationarityRow } from '../../../contexts/ExperimentContext.zustand';
import { apiClient } from '../../../../../utils/apiClient';
import { MODEL_RETRY_LIMITS } from '../constants';
import { useAutoCalculation } from '../hooks/useAutoCalculation';
import { useModelJob } from '../hooks/useModelJob';
import { useGuidedModelTraining } from '../hooks/useGuidedModelTraining';
import RetryExceededFallback from '../components/RetryExceededFallback';
import { GuidedTrainingPrimaryAction } from '../components/GuidedTrainingPrimaryAction';
import {
  alignPredictionRows,
  parseArimaOrder,
  parseArimaSearchMetadata,
  parseModelMetrics,
} from '../resultAlignment';
import { getDifferencingGuidance } from './adfGuidance';

const MODEL_NAME = 'ARIMA 模型';
const BASE_PATH = '/model/arima';

const STEPS = [
  { id: 'intro', name: '方法步骤', path: `${BASE_PATH}/intro`, component: Intro },
  { id: 'stationarity', name: '平稳性检验', path: `${BASE_PATH}/stationarity`, component: Stationarity },
  { id: 'differencing', name: '差分阶数选择', path: `${BASE_PATH}/differencing`, component: Differencing },
  { id: 'autoparams', name: 'p、q 搜索、分阶段训练与结果', path: `${BASE_PATH}/autoparams`, component: AutoParams },
];

// Hidden pages - not part of the main steps
const AUTOREGRESSION_INFO_PATH = `${BASE_PATH}/autoregression-info`;
const STATIONARITY_TABLE_PATH = `${BASE_PATH}/stationarity-table`;
const DIFFERENCING_INFO_PATH = `${BASE_PATH}/differencing-info`;
const DIFFERENCING_VALIDATION_PATH = `${BASE_PATH}/differencing-validation`;
const INFORMATION_CRITERIA_INFO_PATH = `${BASE_PATH}/information-criteria-info`;
const MODEL_COMPARISON_PATH = `${BASE_PATH}/comparison`;

// Step indices for navigation
const STATIONARITY_STEP_INDEX = 1;
const DIFFERENCING_STEP_INDEX = 2;
const AUTOPARAMS_STEP_INDEX = 3;

const ARIMAStepper: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, updateState, productSalesData, setTrainingLock } = useExperiment();

  const [adfResults, setAdfResults] = useState<AdfStationarityRow[]>(state.arima_adf_stationarity ?? []);
  const [selectedD, setSelectedD] = useState<number | ''>(state.arima_d ?? '');
  const [results, setResults] = useState<any>(null);
  const [autoParamsView, setAutoParamsView] = useState<'params' | 'results'>('params');
  const adfJob = useModelJob();
  const {
    isLoading: isAdfLoading,
    error: adfError,
    retryCount: adfRetryCount,
    runJob: runAdfJob,
    setError: setAdfError,
    resetRetryCount: resetAdfRetryCount,
  } = adfJob;

  const isAutoregressionInfoPage = useMemo(() => location.pathname === AUTOREGRESSION_INFO_PATH, [location.pathname]);
  const isStationarityTablePage = useMemo(() => location.pathname === STATIONARITY_TABLE_PATH, [location.pathname]);
  const isDifferencingInfoPage = useMemo(() => location.pathname === DIFFERENCING_INFO_PATH, [location.pathname]);
  const isDifferencingValidationPage = useMemo(() => location.pathname === DIFFERENCING_VALIDATION_PATH, [location.pathname]);
  const isInformationCriteriaInfoPage = useMemo(() => location.pathname === INFORMATION_CRITERIA_INFO_PATH, [location.pathname]);
  const isModelComparisonPage = useMemo(() => location.pathname === MODEL_COMPARISON_PATH, [location.pathname]);

  const differencingGuidance = useMemo(
    () => getDifferencingGuidance(selectedD, adfResults),
    [selectedD, adfResults],
  );
  const isValidDifferencing = differencingGuidance.canContinue;

  const currentStepIndex = useMemo(() => {
    if (isAutoregressionInfoPage) {
      return STATIONARITY_STEP_INDEX;
    }
    if (isStationarityTablePage) {
      return STATIONARITY_STEP_INDEX;
    }
    if (isDifferencingInfoPage) {
      return DIFFERENCING_STEP_INDEX;
    }
    if (isDifferencingValidationPage) {
      return DIFFERENCING_STEP_INDEX;
    }
    if (isModelComparisonPage) {
      return AUTOPARAMS_STEP_INDEX;
    }
    if (isInformationCriteriaInfoPage) {
      return AUTOPARAMS_STEP_INDEX;
    }
    const currentPath = location.pathname;
    const index = STEPS.findIndex(step => step.path === currentPath);
    return index === -1 ? 0 : index;
  }, [location.pathname, isAutoregressionInfoPage, isStationarityTablePage, isDifferencingInfoPage, isDifferencingValidationPage, isModelComparisonPage, isInformationCriteriaInfoPage]);

  const currentStep = useMemo(() => {
    if (isAutoregressionInfoPage) {
      return { id: 'autoregression-info', name: '自回归方程', path: AUTOREGRESSION_INFO_PATH, component: AutoregressionInfo };
    }
    if (isStationarityTablePage) {
      return { id: 'stationarity-table', name: 'ADF 单位根检验表', path: STATIONARITY_TABLE_PATH, component: StationarityTable };
    }
    if (isDifferencingInfoPage) {
      return { id: 'differencing-info', name: '差分阶数选择的意义', path: DIFFERENCING_INFO_PATH, component: DifferencingInfo };
    }
    if (isDifferencingValidationPage) {
      return { id: 'differencing-validation', name: '差分阶数检验', path: DIFFERENCING_VALIDATION_PATH, component: DifferencingValidation };
    }
    if (isModelComparisonPage) {
      return { id: 'model-comparison', name: '模型指标对比', path: MODEL_COMPARISON_PATH, component: ModelComparison };
    }
    if (isInformationCriteriaInfoPage) {
      return { id: 'information-criteria-info', name: '了解信息准则', path: INFORMATION_CRITERIA_INFO_PATH, component: InformationCriteriaInfo };
    }
    return STEPS[currentStepIndex];
  }, [currentStepIndex, isAutoregressionInfoPage, isStationarityTablePage, isDifferencingInfoPage, isDifferencingValidationPage, isModelComparisonPage, isInformationCriteriaInfoPage]);

  const handleRunAdf = useCallback(async () => {
    // 重新请求adf之前清除所有错误/清除adf结果
    setAdfError(null);
    setAdfResults([]);
    const {
      data_window_train_start_index: startIndex,
      data_window_train_end_index: endIndex,
    } = state;

    if (startIndex === null || endIndex === null || !productSalesData) {
      setAdfError("训练数据窗口未设置。");
      return;
    }

    const trainingSeries = productSalesData.monthlySales.slice(startIndex, endIndex + 1);
    await runAdfJob<{ result: AdfStationarityRow[] }>({
      request: (signal) => apiClient.post<{ result: AdfStationarityRow[] }>(
        "/tools/adf",
        {
          series: trainingSeries.map(r => ({ month: r.month, sales: r.sales })),
        },
        { signal }
      ),
      onSuccess: async (response) => {
        if (!response.result || response.result.length === 0) {
          throw new Error("ADF 检验未返回有效结果。");
        }

        const validResults = response.result.filter(r => r.stationary !== null);
        await updateState(
          { arima_adf_stationarity: validResults },
          { forceSync: true, throwOnSyncError: true },
        );
        setAdfResults(validResults);
      },
      getErrorMessage: (jobError) =>
        jobError instanceof Error ? jobError.message : 'ADF 检验失败，请重试。',
    });
  }, [productSalesData, runAdfJob, setAdfError, state, updateState]);

  const handleAdfRetry = useCallback(() => {
    if (isAdfLoading || adfRetryCount >= MODEL_RETRY_LIMITS.maxFailures) {
      return;
    }

    void handleRunAdf();
  }, [adfRetryCount, handleRunAdf, isAdfLoading]);

  const buildTrainingRequestBody = useCallback(() => {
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
      arimaD: selectedD,
    };
  }, [
    state.experiment_id,
    state.selected_industry,
    state.selected_company,
    state.selected_product,
    state.data_window_train_start_index,
    state.data_window_train_end_index,
    state.data_window_evaluate_start_index,
    state.data_window_evaluate_end_index,
    selectedD,
  ]);

  const handleTrainingFinalResult = useCallback(async (response: any) => {
    if (!response || typeof response !== 'object') {
      throw new Error('ARIMA 计算结果格式无效');
    }
    if (response.status !== "success") {
      throw new Error(response.message || "计算失败，请重试。");
    }

    if (!response.results || typeof response.results !== 'object' || Array.isArray(response.results)) {
      throw new Error('ARIMA 计算结果格式无效');
    }
    const apiResults = response.results as Record<string, unknown>;
    const metrics = parseModelMetrics(apiResults.metrics);
    const order = parseArimaOrder(apiResults.best_order);
    const searchMetadata = parseArimaSearchMetadata(
      apiResults.search_summary,
      apiResults.metrics,
    );
    const fallbackMonths = productSalesData?.monthlySales
      .slice(state.data_window_evaluate_start_index!, state.data_window_evaluate_end_index! + 1)
      .map(item => item.month) || [];

    const nextResults = {
      predictions: alignPredictionRows({
        actualValues: apiResults.eval_y_true,
        predictedValues: apiResults.eval_predictions,
        predictionPoints: apiResults.prediction_points,
        backendMonths: apiResults.evaluate_months,
        fallbackMonths,
      }),
      metrics,
      order,
      ...searchMetadata,
    };

    const recoveredModelState = {
      arima_completed: true,
      arima_p: order.p,
      arima_d: selectedD === '' ? null : selectedD,
      arima_q: order.q,
      arima_metrics_rmse: metrics.rmse,
      arima_metrics_mae: metrics.mae,
      arima_metrics_r2: metrics.r2,
      ...(response.experiment_state_patch ?? {}),
    };
    await updateState(recoveredModelState as any, { skipSync: true });
    setResults(nextResults);
  }, [
    productSalesData,
    state.data_window_evaluate_end_index,
    state.data_window_evaluate_start_index,
    selectedD,
    updateState
  ]);

  const {
    session: guidedTrainingSession,
    isLoading: isTrainingLoading,
    error: trainingError,
    setError: setTrainingError,
    retryCount: trainingRetryCount,
    initializeSession: initializeGuidedTrainingSession,
    runNextStep: runNextGuidedTrainingStep,
    handleRetry: handleTrainingRetry,
    discardAndRestart: discardAndRestartTraining,
    resetGuidedTraining,
  } = useGuidedModelTraining<any>({
    modelType: 'arima',
    buildRequestBody: buildTrainingRequestBody,
    onFinalResult: handleTrainingFinalResult,
    lockPath: location.pathname,
    setTrainingLock,
    getErrorMessage: (jobError) =>
      jobError instanceof Error ? jobError.message : '遇到错误，请重试。',
  });

  useAutoCalculation({
    calculationStepId: 'stationarity-table',
    currentStepId: currentStep?.id,
    handleCalculate: handleRunAdf,
    canCalculate: adfResults.length === 0,
    results: adfResults.length > 0 ? adfResults : null,
    isLoading: isAdfLoading,
    error: adfError,
  });
  useEffect(() => {
    if (currentStep?.id === 'autoparams' && selectedD !== '' && !results && !trainingError) {
      void initializeGuidedTrainingSession();
    }
  }, [currentStep?.id, initializeGuidedTrainingSession, results, selectedD, trainingError]);

  useEffect(() => {
    if (!isStationarityTablePage) {
      setAdfError(null);
      resetAdfRetryCount();
    }
  }, [isStationarityTablePage, resetAdfRetryCount, setAdfError]);

  useEffect(() => {
    setResults(null);
    setTrainingError(null);
    resetGuidedTraining();
  }, [resetGuidedTraining, selectedD, setTrainingError]);

  const handleNext = async () => {
    if (currentStep?.id === 'stationarity') {
      navigate(STATIONARITY_TABLE_PATH);
      return;
    }

    if (currentStep?.id === 'stationarity-table') {
      const nextStep = STEPS[DIFFERENCING_STEP_INDEX];
      if (nextStep) {
        navigate(nextStep.path);
      }
      return;
    }

    if (currentStep?.id === 'differencing') {
      if (selectedD === '') return;
      navigate(DIFFERENCING_VALIDATION_PATH);
      return;
    }

    if (currentStep?.id === 'differencing-validation') {
      if (!isValidDifferencing) {
        setTrainingError(differencingGuidance.message);
        return;
      }
      try {
        await updateState(
          { arima_d: selectedD === '' ? null : selectedD },
          { forceSync: true, throwOnSyncError: true },
        );
      } catch {
        return;
      }
      const nextStep = STEPS[AUTOPARAMS_STEP_INDEX];
      if (nextStep) {
        navigate(nextStep.path);
      }
      return;
    }

    if (currentStep?.id === 'autoparams') {
      if (!results) {
        setTrainingError('请先完成分阶段训练，生成自动参数结果后再进入下一步。');
        return;
      }

      if (autoParamsView === 'params') {
        setAutoParamsView('results');
        return;
      } else {
        try {
          await updateState(
            { arima_completed: true },
            { skipSync: true },
          );
        } catch {
          return;
        }
        navigate(MODEL_COMPARISON_PATH);
        return;
      }
    }

    if (currentStep?.id === 'model-comparison') {
      navigate('/model/model-select');
      return;
    }

    const nextStep = STEPS[currentStepIndex + 1];
    if (nextStep) {
      navigate(nextStep.path);
    }
  };

  const handlePrevious = () => {
    if (isAutoregressionInfoPage) {
      // From autoregression info, go back to stationarity
      const prevStep = STEPS[STATIONARITY_STEP_INDEX];
      if (prevStep) {
        navigate(prevStep.path);
      }
      return;
    }

    if (isStationarityTablePage) {
      // From stationarity table, go back to stationarity
      const prevStep = STEPS[STATIONARITY_STEP_INDEX];
      if (prevStep) {
        navigate(prevStep.path);
      }
      return;
    }

    if (isDifferencingInfoPage) {
      // From differencing info, go back to differencing
      const prevStep = STEPS[DIFFERENCING_STEP_INDEX];
      if (prevStep) {
        navigate(prevStep.path);
      }
      return;
    }

    if (isDifferencingValidationPage) {
      // From differencing validation, go back to differencing
      const prevStep = STEPS[DIFFERENCING_STEP_INDEX];
      if (prevStep) {
        navigate(prevStep.path);
      }
      return;
    }

    if (isModelComparisonPage) {
      // From model comparison, go back to autoparams (results view)
      setAutoParamsView('results');
      const prevStep = STEPS[AUTOPARAMS_STEP_INDEX];
      if (prevStep) {
        navigate(prevStep.path);
      }
      return;
    }

    if (isInformationCriteriaInfoPage) {
      // From information criteria info, go back to autoparams (params view)
      setAutoParamsView('params');
      const prevStep = STEPS[AUTOPARAMS_STEP_INDEX];
      if (prevStep) {
        navigate(prevStep.path);
      }
      return;
    }

    if (currentStep?.id === 'autoparams' && autoParamsView === 'results') {
      // From results view, go back to params view
      setAutoParamsView('params');
      return;
    }

    const prevStep = STEPS[currentStepIndex - 1];
    if (prevStep) {
      navigate(prevStep.path);
    } else {
      navigate('/model/model-select');
    }
  };


  // 科普性页面
  const handleShowAutoregression = () => {
    navigate(AUTOREGRESSION_INFO_PATH);
  };
  // 科普性页面
  const handleShowDifferencingInfo = () => {
    navigate(DIFFERENCING_INFO_PATH);
  };

  const handleShowInformationCriteriaInfo = () => {
    navigate(INFORMATION_CRITERIA_INFO_PATH);
  };

  if (!currentStep) {
    return null;
  }

  const CurrentComponent = currentStep.component as React.FC<any>;

  const componentProps: { [key: string]: StationarityProps | StationarityTableProps | DifferencingProps | DifferencingValidationProps | {} } = {
    stationarity: { onShowAutoregression: handleShowAutoregression },
    'stationarity-table': { adfResults, isLoading: isAdfLoading, error: adfError, onRetry: handleAdfRetry },
    differencing: { selectedD, setSelectedD, adfResults, error: trainingError, onShowDifferencingInfo: handleShowDifferencingInfo },
    'differencing-validation': { selectedD, adfResults },
    autoparams: {
      view: autoParamsView,
      data: results,
      guidedSession: guidedTrainingSession,
      isLoading: isTrainingLoading,
      error: trainingError,
      onShowInformationCriteriaInfo: handleShowInformationCriteriaInfo,
    },
  };

  const propsForCurrentStep = componentProps[currentStep.id] ?? {};

  const getCurrentStepId = () => {
    if (isAutoregressionInfoPage) return 'stationarity'; // Autoregression info is part of stationarity
    if (isStationarityTablePage) return 'stationarity'; // Stationarity table is part of stationarity
    if (isDifferencingInfoPage) return 'differencing'; // Differencing info is part of differencing
    if (isDifferencingValidationPage) return 'differencing'; // Differencing validation is part of differencing
    if (isInformationCriteriaInfoPage) return 'autoparams'; // Information criteria info is part of autoparams
    if (isModelComparisonPage) return 'autoparams'; // Model comparison is part of autoparams
    return currentStep.id;
  };

  const renderContent = () => {
    if (currentStep.id === 'stationarity-table' && adfError && adfRetryCount >= MODEL_RETRY_LIMITS.maxFailures) {
      return <RetryExceededFallback navigate={navigate} />;
    }
    if (currentStep.id === 'autoparams' && trainingError && trainingRetryCount >= MODEL_RETRY_LIMITS.maxFailures) {
      return <RetryExceededFallback navigate={navigate} onRestart={discardAndRestartTraining} />;
    }
    return <CurrentComponent key={currentStep.id} {...propsForCurrentStep} />;
  };

  const isLoading = isAdfLoading || isTrainingLoading;
  const currentError = currentStep.id === 'stationarity-table'
    ? adfError
    : trainingError;
  const currentRetryCount = currentStep.id === 'stationarity-table'
    ? adfRetryCount
    : trainingRetryCount;

  return (
    <ModelStepLayout
      title={MODEL_NAME}
      steps={STEPS}
      currentStepId={getCurrentStepId()}
      onNext={handleNext}
      onPrevious={handlePrevious}
      isPreviousDisabled={currentRetryCount >= MODEL_RETRY_LIMITS.maxFailures || isLoading}
      isNextDisabled={
        isLoading ||
        !!currentError ||
        isAutoregressionInfoPage ||
        isDifferencingInfoPage ||
        isInformationCriteriaInfoPage ||
        (currentStep.id === 'differencing' && selectedD === '') ||
        (isDifferencingValidationPage && !isValidDifferencing) ||
        (currentStep.id === 'autoparams' && !results)
      }
      nextButtonText={isModelComparisonPage ? '完成' : '下一步'}
      footerPrimaryAction={currentStep.id === 'autoparams' ? (
        <GuidedTrainingPrimaryAction
          session={guidedTrainingSession}
          isLoading={isTrainingLoading}
          error={trainingError}
          onInitialize={initializeGuidedTrainingSession}
          onRunNextStep={runNextGuidedTrainingStep}
          onRetry={handleTrainingRetry}
          onRestart={discardAndRestartTraining}
          isRetryExhausted={trainingRetryCount >= MODEL_RETRY_LIMITS.maxFailures}
        />
      ) : undefined}
    >
      {renderContent()}
    </ModelStepLayout>
  );
};

const ARIMAModelRoutes: React.FC = () => {
  return (
    <Routes>
      <Route path="*" element={<ARIMAStepper />} />
    </Routes>
  );
};

export default ARIMAModelRoutes;
