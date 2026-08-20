import React, { useState, useEffect, useRef, useCallback } from 'react';
import { CheckCircle, Loader2, AlertCircle } from 'lucide-react';
import { useProductionPlan } from '../ProductionPlanContextV2';
import { requireExactPredictionHorizon } from '../utils/predictionHorizon';
import type { ProductionPredictionPoint } from '../ProductionPlanContextV2';
import { useExperiment } from '../../../contexts/ExperimentContext.zustand';
import { validatePredictions } from '../utils/predictionValidator';
import { ProductionPredictionError, predictWithBestModel } from '../../../services/modelLifecycle';
import { useToast } from '../../../shared/hooks/useToast';
import { Toast } from '../../../shared/components/common/Toast';
import ProductionForecastAssumptionNote from '../components/ProductionForecastAssumptionNote';
import ProductionValidationWarnings from '../components/ProductionValidationWarnings';
import ProductionPredictionErrorAlert from '../components/ProductionPredictionErrorAlert';
import ProductionBiasDiagnostic from '../components/ProductionBiasDiagnostic';
import {
  hasReusableProductionForecastSnapshot,
  isProductionForecastRefreshRequiredError,
} from '../../../utils/productionPlanContract';

/**
 * 完整计划表（结果视图）
 *
 * 按照客户文档重构，教学结构：
 * - 目的与重要性
 * - (1) 第二个月的成功案例
 * - (2) 逐月生成完整生产计划表的逻辑
 * - (3) 生成完整生产计划表的步骤
 * - (4) 观察与分析完整生产计划表
 * - (5) 总结
 */
const CompletePlanView: React.FC = () => {
  const {
    state,
    generateFullMPS,
    hideCompletePlanTeaching,
    restartTeachingWithPredictions,
    saveMPSDataToGlobal,
  } = useProductionPlan();
  const { state: experimentState, updateState } = useExperiment();
  const { toast, showToast, hideToast } = useToast();

  const [isGenerating, setIsGenerating] = useState(false);
  const [hasAttempted, setHasAttempted] = useState(false);
  const [canRetryManually, setCanRetryManually] = useState(false);
  const [predictionError, setPredictionError] = useState<ProductionPredictionError | null>(null);
  const [validationWarnings, setValidationWarnings] = useState<string[]>([]);
  const isGeneratingRef = useRef(false);
  const isMountedRef = useRef(true);
  const autoGenerateGuardRef = useRef(false);
  const scheduledAutoGenerateRef = useRef<number | null>(null);
  const forceForecastRefreshRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleGenerate = useCallback(async () => {
    if (isGeneratingRef.current) {
      return;
    }

    isGeneratingRef.current = true;
    hideToast();
    setCanRetryManually(false);
    setPredictionError(null);
    setIsGenerating(true);

    try {
      let predictionsToUse: ProductionPredictionPoint[] | null = null;
      let forecastEvidenceToUse: string | null = null;

      // 可复用快照只有两种互斥形状：完整 v1 core 且无 evidence，或完整
      // v2 interval 且有 evidence。最小历史 v1、partial 和 mixed 都失败。
      if (
        state.predictions
        && !forceForecastRefreshRef.current
        && hasReusableProductionForecastSnapshot(
          state.predictions,
          state.forecastEvidence,
        )
      ) {
        try {
          const validation = validatePredictions(state.predictions);
          setValidationWarnings(validation.allWarnings);
          predictionsToUse = requireExactPredictionHorizon(
            validation.validatedData,
            state.forecastPeriods,
          );
          forecastEvidenceToUse = state.forecastEvidence;
        } catch (cachedPredictionError) {
          console.warn('已缓存的预测数据无效，将重新请求模型预测:', cachedPredictionError);
        }
      }

      if (!predictionsToUse) {
        if (!experimentState.experiment_id) {
          throw new Error('实验状态未初始化，无法进行需求预测');
        }

        const response = await predictWithBestModel(
          state.selectedBestModel,
          experimentState.experiment_id,
          state.forecastPeriods,
        );

        // A lineage-key remount unmounts this view, but the backend request can
        // still finish. Never let an obsolete response reach the global store.
        if (!isMountedRef.current) {
          return;
        }

        const validation = validatePredictions(response.results.predictions);
        setValidationWarnings(validation.allWarnings);
        predictionsToUse = requireExactPredictionHorizon(
          validation.validatedData,
          state.forecastPeriods,
        );
        forecastEvidenceToUse = response.results.forecast_evidence ?? null;

        // A newly fetched snapshot has a different production lineage from the
        // rows the student calculated in steps 1-5. Persist the fresh snapshot
        // while clearing every forecast-derived production choice, then remount
        // the teaching flow at step 1 instead of saving a mixed plan.
        await updateState({
          production_plan_completed: false,
          production_forecast_periods: predictionsToUse.length,
          production_initial_inventory: null,
          production_target_service_level: null,
          production_safety_stock_z_score: null,
          production_forecast_results: predictionsToUse,
          production_forecast_evidence: forecastEvidenceToUse,
          production_mps_table: [],
          production_capacity_mode: null,
          production_capacity_scenario: null,
          production_capacity: null,
          production_custom_capacity: null,
          quiz_about_plan_completed: false,
        }, {
          forceSync: true,
          throwOnSyncError: true,
          includeUnchangedFields: [
            'production_forecast_results',
            ...(forecastEvidenceToUse ? ['production_forecast_evidence' as const] : []),
          ],
        });
        if (!isMountedRef.current) {
          return;
        }
        restartTeachingWithPredictions(predictionsToUse, forecastEvidenceToUse);
        forceForecastRefreshRef.current = false;
        showToast('需求预测已更新。原教学计算已清除，请从第1步重新完成生产计划。', 'info');
        return;
      }

      const generatedTable = generateFullMPS(predictionsToUse);
      await saveMPSDataToGlobal(
        updateState,
        generatedTable,
        predictionsToUse,
        forecastEvidenceToUse,
      );
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setCanRetryManually(true);

      if (err instanceof ProductionPredictionError) {
        setPredictionError(err);
        return;
      }
      if (isProductionForecastRefreshRequiredError(err)) {
        forceForecastRefreshRef.current = true;
        showToast('当前缓存的生产预测已失效，请重新生成需求预测后再保存。', 'error');
        return;
      }

      console.error('生成完整计划失败:', err);
      
      // 更详细的错误提示
      let errorMessage = '生成失败，请重试';
      if (err instanceof Error) {
        if (err.message.includes('预测数据不足')) {
          errorMessage = `预测数据不足：需要 ${state.forecastPeriods} 期数据，请确认模型训练已完成`;
        } else if (err.message.includes('期1数据不完整') || err.message.includes('期2数据不完整')) {
          errorMessage = '请先完成前5个学习步骤的教学内容';
        } else if (err.message.includes('实验状态未初始化')) {
          errorMessage = '实验状态异常，请刷新页面或重新开始实验';
        } else {
          errorMessage = '生成完整生产计划失败，请稍后重试';
        }
      }
      showToast(errorMessage, 'error');
    } finally {
      isGeneratingRef.current = false;
      if (isMountedRef.current) {
        setIsGenerating(false);
      }
    }
  }, [
    experimentState.experiment_id,
    generateFullMPS,
    hideToast,
    restartTeachingWithPredictions,
    saveMPSDataToGlobal,
    showToast,
    state.forecastEvidence,
    state.forecastPeriods,
    state.isFullPlanGenerated,
    state.predictions,
    state.selectedBestModel,
    updateState,
  ]);

  // 自动生成完整计划（仅在首次进入且未生成时自动执行一次）
  useEffect(() => {
    const shouldAutoGenerate = !state.isFullPlanGenerated && !hasAttempted;

    if (!shouldAutoGenerate) {
      if (scheduledAutoGenerateRef.current !== null) {
        window.clearTimeout(scheduledAutoGenerateRef.current);
        scheduledAutoGenerateRef.current = null;
      }
      autoGenerateGuardRef.current = false;
      return;
    }

    if (autoGenerateGuardRef.current) {
      return;
    }

    autoGenerateGuardRef.current = true;
    scheduledAutoGenerateRef.current = window.setTimeout(() => {
      scheduledAutoGenerateRef.current = null;
      setHasAttempted(true);
      void handleGenerate();
    }, 0);

    return () => {
      if (scheduledAutoGenerateRef.current !== null) {
        window.clearTimeout(scheduledAutoGenerateRef.current);
        scheduledAutoGenerateRef.current = null;
        autoGenerateGuardRef.current = false;
      }
    };
  }, [handleGenerate, hasAttempted, state.isFullPlanGenerated]);

  const calculateSummary = () => {
    if (!state.isFullPlanGenerated || state.fullMPSTable.length === 0) {
      return null;
    }

    // fullMPSTable 现在已包含完整的期1-N数据，直接使用即可
    const table = state.fullMPSTable;
    const totalPeriods = table.length;
    const avgServiceLevel = table.reduce((sum, row) => sum + (row.service_level ?? 0), 0) / totalPeriods;
    const totalStockout = table.reduce((sum, row) => sum + (row.stockout ?? 0), 0);
    const totalDemand = table.reduce((sum, row) => sum + (row.demand_forecast ?? 0), 0);
    const totalProduction = table.reduce((sum, row) => sum + (row.production_output ?? 0), 0);
    const avgInventory = table.reduce((sum, row) => sum + (row.ending_inventory ?? 0), 0) / totalPeriods;
    const periodsWithStockout = table.filter(row => (row.stockout ?? 0) > 0).length;

    return {
      totalPeriods,
      avgServiceLevel,
      totalStockout,
      totalDemand,
      totalProduction,
      avgInventory,
      periodsWithStockout,
    };
  };

  const summary = calculateSummary();

  return (
    <div className="space-y-6">
      {/* 标题 */}
      <div className="flex items-center space-x-3">
        <div className="w-12 h-12 bg-gradient-to-br from-green-500 to-teal-600 rounded-full flex items-center justify-center">
          <CheckCircle className="w-6 h-6 text-white" />
        </div>
        <div>
          <h3 className="text-xl font-bold text-gray-900">完整计划表与分析</h3>
          <p className="text-sm font-medium text-green-800">完整计划视图</p>
        </div>
      </div>

      {/* 目的与重要性 */}
      <div className="bg-white border-2 border-blue-200 rounded-lg p-5">
        <h4 className="font-semibold text-gray-800 mb-3">目的与重要性</h4>
        <div className="space-y-3 text-sm text-gray-700">
          <div className="bg-blue-50 border-l-4 border-blue-400 rounded p-3">
            <div className="font-semibold text-blue-900 mb-1">🎯 目的</div>
            <p className="text-blue-800">
              将前面几步中的所有步骤整合到一个完整的生产计划表中，展示整体生产计划的全貌。
            </p>
          </div>
          <div className="bg-green-50 border-l-4 border-green-400 rounded p-3">
            <div className="font-semibold text-green-900 mb-1">⭐ 重要性</div>
            <p className="text-green-800">
              尽管实际操作中生产计划需要<strong>逐月滚动更新</strong>，完整计划表仍可用于从全局视角检查各期假设，并为资源和库存调整提供参考。表内结果基于预测需求，不是未来真实结果。
            </p>
          </div>
        </div>
      </div>

      {/* 承上启下 */}
      <div className="bg-gradient-to-r from-blue-50 to-green-50 border-l-4 border-green-500 rounded-lg p-5">
        <p className="text-sm text-gray-700 leading-relaxed">
          经过前面<strong>五个步骤</strong>，我们已完成第二个月的计划计算，并从<strong>预测需求、产出、库存、模拟缺货、计划内模拟服务水平和预测量</strong>推导各项计划值。现在将按相同口径生成完整计划表。
        </p>
      </div>

      <ProductionForecastAssumptionNote predictions={state.predictions ?? []} />
      <ProductionValidationWarnings warnings={validationWarnings} />
      <ProductionBiasDiagnostic
        predictions={state.predictions ?? []}
        zScore={state.safetyStockZScore}
      />

      {/* 生成状态 */}
      {isGenerating && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-5">
          <div className="flex items-center space-x-3">
            <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
            <div>
              <div className="font-semibold text-blue-900">正在生成完整生产计划...</div>
              <div className="text-sm text-blue-700 mt-1">调用预测模型，计算{state.forecastPeriods}期的MPS表...</div>
            </div>
          </div>
        </div>
      )}

      {hasAttempted && predictionError && !isGenerating && (
        <ProductionPredictionErrorAlert
          error={predictionError}
          selectedBestModel={state.selectedBestModel}
          isRetrying={isGenerating}
          onRetry={handleGenerate}
        />
      )}

      {hasAttempted && canRetryManually && !predictionError && !isGenerating && (
        <div className="bg-white border border-gray-200 rounded-lg p-5">
          <div className="flex flex-row items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-gray-900">手动重试生成</div>
              <div className="text-sm text-gray-600 mt-1">
                如果刚才生成未成功，可以点击下方按钮重新生成完整生产计划。
              </div>
            </div>
            <button
              type="button"
              onClick={handleGenerate}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
            >
              重新生成完整计划
            </button>
          </div>
        </div>
      )}

      {/* 保存状态提示 */}
      {state.isSaving && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 animate-pulse">
          <div className="flex items-center space-x-3">
            <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
            <div className="text-sm text-blue-900">
              正在保存生产计划数据到全局状态...
            </div>
          </div>
        </div>
      )}

      {/* 保存错误提示 */}
      {state.savingError && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4">
          <div className="flex items-start space-x-3">
            <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0" />
            <div className="flex-1">
              <div className="text-sm font-semibold text-amber-900">数据保存遇到问题</div>
              <div className="text-sm text-amber-800 mt-1">
                生产计划暂未保存成功，请稍后重试。
              </div>
              <div className="text-xs text-amber-700 mt-2">
                💡 您仍可以查看和分析生产计划表。请重试保存，成功后再进入测验。
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 成功生成 */}
      {state.isFullPlanGenerated && summary && (
        <div className="space-y-6">
          {/* 成功提示 */}
          <div className="bg-gradient-to-r from-green-50 to-teal-50 border-2 border-green-400 rounded-lg p-5">
            <div className="flex items-center space-x-3 mb-3">
              <CheckCircle className="w-8 h-8 text-green-600" />
              <div>
                <div className="text-lg font-bold text-green-900">完整生产计划已生成！</div>
                <div className="text-sm text-green-700">您已完成 MPS（主生产计划）制定流程练习</div>
              </div>
            </div>
            {/* 保存状态指示 */}
            {!state.isSaving && !state.savingError && state.hasSavedToGlobal && (
              <div className="mt-2 text-sm text-green-700 flex items-center space-x-2">
                <CheckCircle className="w-4 h-4" />
                <span>数据已安全保存</span>
              </div>
            )}
          </div>

          {/* (1) 第二个月的计算示例 */}
          <div className="bg-white border-2 border-blue-200 rounded-lg p-5">
            <h4 className="font-semibold text-gray-800 mb-3">(1) 第二个月的计算示例</h4>
            <p className="text-sm text-gray-700 mb-3">
              第二个月使用前几步的公式完成了一次计划情景计算。该示例说明各字段如何衔接，实际业务仍需按新数据滚动更新。
            </p>
            <div className="bg-green-50 border border-green-300 rounded-lg p-4">
              <div className="text-sm text-green-800 space-y-2">
                <p><strong>✓ 第二个月我们学会了：</strong></p>
                <ul className="ml-4 space-y-1">
                  <li>• 如何根据需求预测计算计划产出、库存和模拟缺货量</li>
                  <li>• 如何计算计划内模拟服务水平并识别供需缺口</li>
                  <li>• 如何计算预测量（需求预测 + 安全库存）</li>
                  <li>• 如何根据预测量、上月计划库存和模拟缺货计算投入量</li>
                </ul>
              </div>
            </div>
          </div>

          {/* (2) 逐月生成完整生产计划表的逻辑 */}
          <div className="bg-white border-2 border-purple-200 rounded-lg p-5">
            <h4 className="font-semibold text-gray-800 mb-3">(2) 逐月生成完整生产计划表的逻辑</h4>
            <p className="text-sm text-gray-700 mb-3">
              尽管我们实际操作时是<strong>逐月生成和调整</strong>生产计划，但为了便于学习和观察，在这一刻，您将能够看到整个生产计划表的完整展示。这张表格不仅包含了第二个月的结果，还包括了未来各个月份的生产计划数据。<strong>每个月的生产计划都是基于前一个月的计算结果，逐步推导而来的。</strong>
            </p>
            <div className="bg-purple-50 border border-purple-300 rounded-lg p-4">
              <div className="text-sm text-purple-800">
                <p className="font-semibold mb-2">📊 逐月推导逻辑：</p>
                <div className="space-y-1">
                  <p>• <strong>第1期</strong>：标准化基准（期初库存=0，产出=预测需求，模拟缺货=0）</p>
                  <p>• <strong>第2期</strong>：根据第1期期末计划库存和模拟缺货，计算第2期投入量</p>
                  <p>• <strong>第3期及之后</strong>：依次推导，每期都基于上期的结果</p>
                </div>
              </div>
            </div>
          </div>

          {/* (3) 生成完整生产计划表的步骤 */}
          <div className="bg-white border-2 border-indigo-200 rounded-lg p-5">
            <h4 className="font-semibold text-gray-800 mb-3">(3) 生成完整生产计划表的步骤</h4>
            <p className="text-sm text-gray-700 mb-3">
              点击下方“查看最终MPS表”后，您将看到一张完整的生产计划表，其中展示了整个预测时段内的各项关键数据。这张表格将包括：
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-indigo-50 border border-indigo-200 rounded p-3">
                <div className="font-semibold text-indigo-900 text-sm mb-1">• 投入量</div>
                <p className="text-xs text-indigo-800">每个月计划投入生产的资源数量</p>
              </div>
              <div className="bg-green-50 border border-green-200 rounded p-3">
                <div className="font-semibold text-green-900 text-sm mb-1">• 产出量</div>
                <p className="text-xs text-green-800">根据投入量推导出的每个月的产出量</p>
              </div>
              <div className="bg-purple-50 border border-purple-200 rounded p-3">
                <div className="font-semibold text-purple-900 text-sm mb-1">• 库存量</div>
                <p className="text-xs text-purple-800">期初库存加上计划产出量减去预测需求量后的模拟剩余数量</p>
              </div>
              <div className="bg-red-50 border border-red-200 rounded p-3">
                <div className="font-semibold text-red-900 text-sm mb-1">• 模拟缺货量</div>
                <p className="text-xs text-red-800">当前计划可供量低于预测需求时的模拟缺口</p>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded p-3">
                <div className="font-semibold text-blue-900 text-sm mb-1">• 计划内模拟服务水平</div>
                <p className="text-xs text-blue-800">衡量当前预测情景下计划需求覆盖程度的指标</p>
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded p-3">
                <div className="font-semibold text-amber-900 text-sm mb-1">• 预测量</div>
                <p className="text-xs text-amber-800">每个月基于需求预测和安全库存的生产计划目标</p>
              </div>
            </div>
          </div>

          {/* (4) 观察与分析完整生产计划表 */}
          <div className="bg-white border-2 border-green-200 rounded-lg p-5">
            <h4 className="font-semibold text-gray-800 mb-3">(4) 观察与分析完整生产计划表</h4>
            <p className="text-sm text-gray-700 mb-3">
              看到这张完整的生产计划表后，希望您能够通过观察每个月的数据变化，进一步理解生产计划制定的逻辑与关联。您可以看到：
            </p>
            <div className="space-y-3">
              <div className="bg-blue-50 border-l-4 border-blue-400 rounded p-3">
                <div className="font-semibold text-blue-900 text-sm mb-1">• 需求变化如何影响投入量</div>
                <p className="text-xs text-blue-800">随着需求的变化，投入量将如何相应调整</p>
              </div>
              <div className="bg-purple-50 border-l-4 border-purple-400 rounded p-3">
                <div className="font-semibold text-purple-900 text-sm mb-1">• 模拟服务水平的变化</div>
                <p className="text-xs text-purple-800">通过不同月份的计划内模拟值识别供需缺口</p>
              </div>
              <div className="bg-green-50 border-l-4 border-green-400 rounded p-3">
                <div className="font-semibold text-green-900 text-sm mb-1">• 库存与模拟缺货的权衡</div>
                <p className="text-xs text-green-800">观察各期计划库存和模拟缺口，比较不同资源配置情景</p>
              </div>
            </div>
          </div>

          {/* (5) 总结 */}
          <div className="bg-white border-2 border-teal-200 rounded-lg p-5">
            <h4 className="font-semibold text-gray-800 mb-3">(5) 总结</h4>
            <div className="space-y-3 text-sm text-gray-700">
              <p>
                这张完整计划表汇总了本次练习结果，可作为理解滚动计划的参考。现实中的生产计划需要随真实需求、库存和产能<strong>逐月更新并重新评估</strong>。
              </p>
              <div className="bg-teal-50 border border-teal-300 rounded-lg p-4">
                <p className="font-semibold text-teal-900 mb-2">✨ 本次练习覆盖了：</p>
                <ul className="space-y-1 text-teal-800">
                  <li>• 从<strong>需求预测</strong>到<strong>投入量计算</strong>的全过程</li>
                  <li>• 如何理解和运用生产计划的各个关键变量</li>
                  <li>• 如何生成<strong>完整的生产计划表</strong></li>
                  <li>• 如何从全局视角<strong>检查和比较</strong>生产计划</li>
                </ul>
              </div>
              <p className="text-teal-800 bg-teal-50 border-l-4 border-teal-400 rounded p-3">
                💡 您已完成从需求预测到投入量计算，再到完整生产计划表生成的全过程练习。
              </p>
            </div>
          </div>

          {/* 关键洞察 */}
          <div className="bg-amber-50 border-l-4 border-amber-500 rounded-lg p-4">
            <h4 className="font-semibold text-amber-900 mb-2">💡 从计划中获得的洞察</h4>
            <ul className="text-sm text-amber-800 space-y-1">
              {state.targetServiceLevel != null && summary.avgServiceLevel >= state.targetServiceLevel ? (
                <li>✅ <strong>计划内模拟值达到目标</strong>：平均计划内模拟服务水平为 {(summary.avgServiceLevel * 100).toFixed(1)}%，达到所选规划目标 {(state.targetServiceLevel * 100).toFixed(0)}%</li>
              ) : state.targetServiceLevel != null && summary.avgServiceLevel >= Math.max(0, state.targetServiceLevel - 0.05) ? (
                <li>⚠️ <strong>计划内模拟值接近目标</strong>：平均计划内模拟服务水平为 {(summary.avgServiceLevel * 100).toFixed(1)}%，离所选规划目标 {(state.targetServiceLevel * 100).toFixed(0)}% 仍有差距，可复核产能</li>
              ) : (
                <li>❌ <strong>计划内模拟服务水平低于规划目标</strong>：可比较更高产能或其他投入策略</li>
              )}
              {summary.periodsWithStockout > 0 ? (
                <li>• <strong>{summary.periodsWithStockout} 期存在模拟缺口</strong>：这些时期的预测需求超过计划可供量</li>
              ) : (
                <li>• <strong>计划内无模拟缺口</strong>：在当前预测情景下，计划可供量覆盖了预测需求</li>
              )}
              <li>• <strong>库存管理</strong>：平均计划库存为 {Math.round(summary.avgInventory)}，仍需权衡库存成本与供需风险</li>
            </ul>
          </div>

          {/* 完成提示 */}
          <div className="bg-gradient-to-r from-green-50 to-emerald-50 border-2 border-green-400 rounded-lg p-5">
            <h4 className="font-semibold text-green-900 mb-3">🎓 恭喜！您已完成生产计划学习</h4>
            <div className="text-sm text-green-800 space-y-3">
              <p>
                接下来，请点击下方"查看最终MPS表"按钮，<strong>全屏查看完整的生产计划表</strong>，并通过观察和分析这张表格，进一步巩固所学的知识。
              </p>
              <p className="font-semibold">
                教学内容将隐藏，MPS表格将全屏显示所有{summary.totalPeriods}期的详细信息。
              </p>
            </div>
          </div>

          {/* 进入完整视图 */}
          <div className="flex justify-center pt-4">
            <button
              type="button"
              onClick={() => {
                hideCompletePlanTeaching();
              }}
              className="flex items-center space-x-2 px-6 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors shadow-lg"
            >
              <CheckCircle className="w-5 h-5" />
              <span>查看最终MPS表</span>
            </button>
          </div>
        </div>
      )}

      {/* 表格说明 */}
      {state.isFullPlanGenerated && (
        <div className="mt-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <p className="text-sm text-blue-900">
            💡 <strong>提示：</strong>
            完整的MPS表格显示在下方。表格包含所有{state.forecastPeriods}期的详细数据，
            包括需求预测、安全库存、投入量、产出量、计划库存、模拟缺货和计划内模拟服务水平。
            您可以滚动查看所有数据列。
          </p>
        </div>
      )}

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={hideToast}
        />
      )}
    </div>
  );
};

export default CompletePlanView;
