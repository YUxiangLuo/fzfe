import type { MPSTableRow, PeriodData, Period2Data, ProductionPlanState } from './productionPlanTypes';
import {
  buildInitialProductionPlanState,
  convertToGlobalMPSTable,
  CLEARED_PRODUCTION_PERSISTED_FIELDS,
  incomingSnapshotIsCompletedPlanForModel,
} from './productionPlanState';
import { calculateFullMpsTable } from './productionPlanCalculation';
// Keep existing component imports compatible while separating the pure model.
export type { MPSTableRow, PeriodData, Period2Data, ProductionPlanState } from './productionPlanTypes';
export type { ProductionPlanInitializationOptions } from './productionPlanState';
export { buildInitialProductionPlanState } from './productionPlanState';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  type CapacityMode,
  type CapacityScenario,
} from './utils/productionCapacityHelper';
import {
  getServiceLevelOption,
  type ServiceLevel,
} from './config/mpsConstants';
import type {
  ExperimentState,
  SelectedBestModel,
} from '../../contexts/ExperimentContext.zustand';
import type { ProductionPredictionPoint } from '../../store/experiment/types';
import {
  getCompletedProductionPlanError,
  normalizeProductionMpsTable,
  normalizeWritableProductionForecastSnapshot,
  normalizeWritableProductionForecastResults,
} from '../../utils/productionPlanContract';
import { getPredictionIntervalContractVersion } from '../../utils/predictionInterval';

export type { ProductionPredictionPoint } from '../../store/experiment/types';

type PersistExperimentState = (
  updates: Partial<ExperimentState>,
  options?: {
    forceSync?: boolean;
    skipSync?: boolean;
    throwOnSyncError?: boolean;
    includeUnchangedFields?: ReadonlyArray<keyof ExperimentState>;
  },
) => Promise<void>;

// Context值接口
interface ProductionPlanContextValue {
  state: ProductionPlanState;

  // 步骤控制
  goToStep: (step: number) => void;
  completeCurrentStep: () => void;

  // 参数设置
  updateParameters: (params: {
    forecastPeriods?: number;
    initialInventory?: number;
  }) => void;

  // 服务水平决定客户公式中的 Z 值；完成第1步后锁定。
  selectServiceLevel: (serviceLevel: ServiceLevel) => void;

  // 产能设置
  updateCapacity: (params: {
    mode?: CapacityMode;
    scenario?: CapacityScenario;
    calculatedValue?: number | null;
    customValue?: number | null;
    capacity?: number | null;
  }) => void;

  // 第1期数据填充（一次性填充完整数据，用于显示参考）
  fillPeriod1Data: (data: PeriodData) => void;

  // 第2期单字段填充
  fillPeriod2Field: (field: keyof Period2Data, value: number | null) => void;

  // 第2期数据批量更新
  updatePeriod2Data: (data: Partial<Period2Data>) => void;

  // 保存预测结果（从预测接口获取的完整数据）
  savePredictions: (
    predictions: ProductionPredictionPoint[],
    forecastEvidence?: string | null,
  ) => void;

  // 新预测快照会使此前的教学计算失效，保留快照并从第1步重新开始。
  restartTeachingWithPredictions: (
    predictions: ProductionPredictionPoint[],
    forecastEvidence?: string | null,
  ) => void;

  // 生成完整MPS表
  generateFullMPS: (predictions: ProductionPredictionPoint[]) => MPSTableRow[];

  // 完整计划表教学内容控制
  hideCompletePlanTeaching: () => void;

  // 保存MPS数据到全局状态
  saveMPSDataToGlobal: (
    updateStateFunc: PersistExperimentState,
    mpsTableOverride?: MPSTableRow[],
    predictionsOverride?: ProductionPredictionPoint[],
    forecastEvidenceOverride?: string | null,
  ) => Promise<void>;

  // 重置
  resetAll: () => void;
}

const ProductionPlanContext = createContext<ProductionPlanContextValue | undefined>(undefined);

interface ProductionPlanProviderProps {
  children: ReactNode;
  initialModel?: SelectedBestModel;
  avgDemand?: number;
  persistedState?: Partial<ExperimentState>;
}

const ProductionPlanProviderInstance: React.FC<ProductionPlanProviderProps> = ({
  children,
  initialModel,
  avgDemand,
  persistedState,
}) => {
  const initialPropsRef = useRef({
    initialModel,
    avgDemand,
  });

  const [state, setState] = useState<ProductionPlanState>(() =>
    buildInitialProductionPlanState({ initialModel, avgDemand, persistedState })
  );

  // 🔄 使用ref保存最新的state，避免闭包问题
  const stateRef = useRef(state);
  const isMountedRef = useRef(true);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    initialPropsRef.current = { initialModel, avgDemand };
  }, [initialModel, avgDemand]);

  const goToStep = (step: number) => {
    if (step >= 1 && step <= 5) {
      setState((prev) => ({ ...prev, currentStep: step }));
    }
  };

  const completeCurrentStep = () => {
    setState((prev) => {
      const newCompletedSteps = prev.completedSteps.includes(prev.currentStep)
        ? prev.completedSteps
        : [...prev.completedSteps, prev.currentStep];

      return {
        ...prev,
        completedSteps: newCompletedSteps,
        currentStep: Math.min(prev.currentStep + 1, 5),
      };
    });
  };

  const updateParameters = (params: {
    forecastPeriods?: number;
    initialInventory?: number;
  }) => {
    setState((prev) => ({
      ...prev,
      ...params,
    }));
  };

  const selectServiceLevel = (serviceLevel: ServiceLevel) => {
    setState((prev) => {
      if (prev.completedSteps.includes(1)) return prev;
      const option = getServiceLevelOption(serviceLevel);
      if (!option) return prev;
      return {
        ...prev,
        targetServiceLevel: option.value,
        safetyStockZScore: option.zScore,
        productionCapacity: null,
        customCapacity: null,
      };
    });
  };

  // 更新产能配置
  const updateCapacity = (params: {
    mode?: CapacityMode;
    scenario?: CapacityScenario;
    calculatedValue?: number | null;
    customValue?: number | null;
    capacity?: number | null;
  }) => {
    setState((prev) => {
      if (prev.completedSteps.includes(1)) return prev;
      const nextMode = params.mode ?? prev.capacityMode;
      const nextScenario = params.scenario ?? prev.capacityScenario;

      const resolvedValue =
        params.calculatedValue ??
        params.capacity ??
        params.customValue ??
        prev.productionCapacity ??
        null;

      const shouldUseCustom = nextMode === 'custom';
      const nextCustom = shouldUseCustom
        ? params.customValue ??
          params.capacity ??
          params.calculatedValue ??
          prev.customCapacity ??
          resolvedValue
        : null;

      let productionCapacity: number | null = resolvedValue;
      let customCapacity: number | null = null;
      if (shouldUseCustom) {
        customCapacity = nextCustom ?? resolvedValue;
        productionCapacity = customCapacity;
      }

      return {
        ...prev,
        capacityMode: nextMode,
        capacityScenario: nextScenario,
        productionCapacity,
        customCapacity,
      };
    });
  };

  const fillPeriod1Data = (data: PeriodData) => {
    setState((prev) => ({
      ...prev,
      period1Data: data,
    }));
  };

  const fillPeriod2Field = <K extends keyof Period2Data>(
    field: K,
    value: Period2Data[K],
  ) => {
    setState((prev) => ({
      ...prev,
      period2Data: {
        ...prev.period2Data,
        [field]: value,
      },
    }));
  };

  const updatePeriod2Data = (data: Partial<Period2Data>) => {
    setState((prev) => ({
      ...prev,
      period2Data: {
        ...prev.period2Data,
        ...data,
      },
    }));
  };

  // 保存预测结果（从预测接口获取的完整数据）
  const savePredictions = (
    predictions: ProductionPredictionPoint[],
    forecastEvidence?: string | null,
  ) => {
    const writablePredictions = normalizeWritableProductionForecastResults(predictions);
    if (!writablePredictions) {
      throw new Error('预测结果不符合当前可写契约');
    }
    const writableSnapshot = normalizeWritableProductionForecastSnapshot(
      writablePredictions,
      forecastEvidence,
    );
    if (!writableSnapshot) {
      const contractVersion = getPredictionIntervalContractVersion(
        writablePredictions[0] as unknown as Record<string, unknown>,
      );
      throw new Error(contractVersion === 'v2'
        ? '预测结果缺少有效签名凭证'
        : '旧版预测结果不能携带新版签名凭证');
    }
    setState((prev) => ({
      ...prev,
      predictions: writableSnapshot.predictions,
      forecastEvidence: writableSnapshot.forecastEvidence,
    }));
  };

  const restartTeachingWithPredictions = (
    predictions: ProductionPredictionPoint[],
    forecastEvidence?: string | null,
  ) => {
    const writablePredictions = normalizeWritableProductionForecastResults(predictions);
    if (!writablePredictions) {
      throw new Error('预测结果不符合当前可写契约');
    }
    const writableSnapshot = normalizeWritableProductionForecastSnapshot(
      writablePredictions,
      forecastEvidence,
    );
    if (!writableSnapshot) {
      const contractVersion = getPredictionIntervalContractVersion(
        writablePredictions[0] as unknown as Record<string, unknown>,
      );
      throw new Error(contractVersion === 'v2'
        ? '预测结果缺少有效签名凭证'
        : '旧版预测结果不能携带新版签名凭证');
    }

    setState((prev) => ({
      ...buildInitialProductionPlanState({
        initialModel: prev.selectedBestModel,
        avgDemand: prev.avgDemand,
      }),
      forecastPeriods: writableSnapshot.predictions.length,
      predictions: writableSnapshot.predictions,
      forecastEvidence: writableSnapshot.forecastEvidence,
    }));
  };

  const generateFullMPS = (predictions: ProductionPredictionPoint[]) => {
    const generatedTable = calculateFullMpsTable(state, predictions, message => console.warn(message));

    setState((prev) => ({
      ...prev,
      fullMPSTable: generatedTable,
      isFullPlanGenerated: true,
    }));

    return generatedTable;
  };

  const hideCompletePlanTeaching = () => {
    setState((prev) => ({
      ...prev,
      isCompletePlanTeachingHidden: true,
    }));
  };

  // 💾 保存MPS数据到全局状态
  const saveMPSDataToGlobal = async (
    updateStateFunc: PersistExperimentState,
    mpsTableOverride?: MPSTableRow[],
    predictionsOverride?: ProductionPredictionPoint[],
    forecastEvidenceOverride?: string | null,
  ) => {
    setState((prev) => ({
      ...prev,
      isSaving: true,
      savingError: null,
    }));

    try {
      // 使用ref获取最新的state数据，避免闭包问题
      const currentState = stateRef.current;

      const mpsTableToSave = mpsTableOverride || currentState.fullMPSTable;
      if (mpsTableToSave.length === 0) {
        throw new Error('MPS表为空，无法保存');
      }

      // 转换MPS表格数据类型
      const normalizedMpsTable = normalizeProductionMpsTable(mpsTableToSave);
      if (normalizedMpsTable.length !== mpsTableToSave.length) {
        throw new Error('MPS表包含未完成或无效的数据');
      }
      const globalMPSTable = convertToGlobalMPSTable(normalizedMpsTable);
      const predictionsToSave = predictionsOverride ?? currentState.predictions;
      const writablePredictions = normalizeWritableProductionForecastResults(
        predictionsToSave,
      );
      if (!writablePredictions) {
        throw new Error('当前预测来自只读历史格式，请重新生成预测后再保存');
      }
      const forecastEvidence = forecastEvidenceOverride !== undefined
        ? forecastEvidenceOverride
        : currentState.forecastEvidence;
      const writableSnapshot = normalizeWritableProductionForecastSnapshot(
        writablePredictions,
        forecastEvidence,
      );
      if (!writableSnapshot) {
        const contractVersion = getPredictionIntervalContractVersion(
          writablePredictions[0] as unknown as Record<string, unknown>,
        );
        throw new Error(contractVersion === 'v2'
          ? '当前预测缺少签名凭证，请重新生成预测后再保存'
          : '旧版预测不能携带新版签名凭证，请重新生成预测后再保存');
      }
      if (currentState.productionCapacity == null) {
        throw new Error('请先选择月产能模式');
      }
      if (currentState.targetServiceLevel == null || currentState.safetyStockZScore == null) {
        throw new Error('请先选择目标服务水平');
      }

      const productionPlanUpdate = {
        production_plan_completed: true,
        production_forecast_periods: currentState.forecastPeriods,
        production_initial_inventory: currentState.initialInventory,
        production_target_service_level: currentState.targetServiceLevel,
        production_safety_stock_z_score: currentState.safetyStockZScore,
        production_forecast_results: writableSnapshot.predictions,
        ...(writableSnapshot.contractVersion === 'v2'
          ? { production_forecast_evidence: writableSnapshot.forecastEvidence }
          : {}),
        production_mps_table: globalMPSTable,
        production_capacity_mode: currentState.capacityMode,
        production_capacity_scenario: currentState.capacityScenario,
        production_capacity: currentState.productionCapacity,
        production_custom_capacity: currentState.customCapacity,
      } satisfies Partial<ExperimentState>;
      const validationError = getCompletedProductionPlanError({
        ...productionPlanUpdate,
      });
      if (validationError) {
        throw new Error(validationError);
      }

      await updateStateFunc(
        productionPlanUpdate,
        {
          forceSync: true,
          throwOnSyncError: true,
          includeUnchangedFields: [
            'production_forecast_results',
            ...(writableSnapshot.contractVersion === 'v2'
              ? ['production_forecast_evidence' as const]
              : []),
          ],
        },
      );

      if (isMountedRef.current) {
        setState((prev) => ({
          ...prev,
          isSaving: false,
          savingError: null,
          hasSavedToGlobal: true,
        }));
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : '未知错误';
      console.error('保存生产计划数据失败:', err);

      if (isMountedRef.current) {
        setState((prev) => ({
          ...prev,
          isSaving: false,
          savingError: `保存失败: ${errorMessage}。请重试保存，成功后再进入测验。`,
          hasSavedToGlobal: false,
        }));
      }

      // 重新抛出错误，让调用者知道保存失败
      throw err;
    }
  };

  const resetAll = () => {
    const { initialModel: model, avgDemand: avg } = initialPropsRef.current;
    setState(buildInitialProductionPlanState({ initialModel: model, avgDemand: avg }));
  };

  return (
    <ProductionPlanContext.Provider
      value={{
        state,
        goToStep,
        completeCurrentStep,
        updateParameters,
        selectServiceLevel,
        updateCapacity,
        fillPeriod1Data,
        fillPeriod2Field,
        updatePeriod2Data,
        savePredictions,
        restartTeachingWithPredictions,
        generateFullMPS,
        hideCompletePlanTeaching,
        saveMPSDataToGlobal,
        resetAll,
      }}
    >
      {children}
    </ProductionPlanContext.Provider>
  );
};

// Remount when experiment_id or selected best model changes so step-local
// state cannot leak across lineages.
export const ProductionPlanProvider: React.FC<ProductionPlanProviderProps> = (props) => {
  const authoritativeModel = props.initialModel ?? props.persistedState?.selected_best_model ?? 'lstm';
  const experimentId = props.persistedState?.experiment_id ?? 'uninitialized';
  const lineageKey = `${experimentId}:${authoritativeModel}`;
  const previousLineageRef = useRef({ experimentId, authoritativeModel });
  const previousLineage = previousLineageRef.current;
  const sameExperimentModelChanged = previousLineage.experimentId === experimentId
    && previousLineage.authoritativeModel !== authoritativeModel;
  useEffect(() => {
    previousLineageRef.current = { experimentId, authoritativeModel };
  }, [experimentId, authoritativeModel]);

  // Incomplete leftovers from the previous model must not seed the new lineage.
  // A completed snapshot already labeled with the new model is that model's
  // plan (for example another tab's hydrate) and must be kept.
  const persistedState = sameExperimentModelChanged
    && props.persistedState
    && !incomingSnapshotIsCompletedPlanForModel(props.persistedState, authoritativeModel)
    ? {
        ...props.persistedState,
        ...CLEARED_PRODUCTION_PERSISTED_FIELDS,
      }
    : props.persistedState;

  return (
    <ProductionPlanProviderInstance
      key={lineageKey}
      {...props}
      persistedState={persistedState}
    />
  );
};

export const useProductionPlan = () => {
  const context = useContext(ProductionPlanContext);
  if (context === undefined) {
    throw new Error('useProductionPlan must be used within a ProductionPlanProvider');
  }
  return context;
};
