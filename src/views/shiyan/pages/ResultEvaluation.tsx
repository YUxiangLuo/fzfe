import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useExperiment, type ModelMetrics, type SelectedBestModel } from '../contexts/ExperimentContext.zustand';
import { toastEventBus } from '../utils/toastEventBus';
import { useStepStartRecorder } from '../hooks/useStepStartRecorder';
import { ROUTES } from '../constants/routes';
import { STEPS } from '../constants/steps';
import {
  calculateRmseSkill,
  evaluateOuterBaselines,
} from '../utils/evaluationBaselines';
import { apiClient } from '../../../utils/apiClient';
import { buildStudentObservabilitySummary } from '../utils/modelObservability';

const OBSERVABILITY_MODEL_KEYS: Record<SelectedBestModel, string> = {
  ma: 'ma',
  exp: 'es',
  arima: 'arima',
  lstm: 'lstm',
  ensemble_weighted: 'weighted_avg',
  ensemble_boosting: 'boosting',
  ensemble_stacking: 'stacking',
};

const ResultEvaluation: React.FC = () => {
  const navigate = useNavigate();
  const {
    state,
    ui,
    productSalesData,
    handleBestModelChange,
    recordStepEvent,
  } = useExperiment();
  const [selectedBestModel, setSelectedBestModel] = useState<SelectedBestModel | null>(null);
  const [modelObservability, setModelObservability] = useState<
    Record<string, Record<string, unknown>>
  >({});
  useStepStartRecorder(6, state.highest_completed_step, recordStepEvent);

  // Sync local selection with global state, especially after a page refresh
  useEffect(() => {
    setSelectedBestModel(state.selected_best_model);
  }, [state.selected_best_model]);

  useEffect(() => {
    if (!state.experiment_id) return;
    let active = true;
    void apiClient
      .get<{ models?: Record<string, Record<string, unknown>> }>(
        `/models/experiments/${state.experiment_id}/observability`,
      )
      .then((response) => {
        if (active) setModelObservability(response?.models ?? {});
      })
      .catch((error) => {
        console.warn('读取模型可观测元数据失败:', error);
      });
    return () => {
      active = false;
    };
  }, [state.experiment_id]);

  const handleNext = async () => {
    if (!selectedBestModel) return;

    const hasChanged = selectedBestModel !== state.selected_best_model;
    const needsProgressUpdate = hasChanged || state.current_step < STEPS.PRODUCTION;

    if (needsProgressUpdate) {
      try {
        await handleBestModelChange(selectedBestModel);
      } catch (error) {
        console.error('保存所选模型失败:', error);
        toastEventBus.error('保存所选模型失败，请稍后重试');
        return;
      }
    }

    navigate(ROUTES.QUIZ_MODEL);
  };

  const allModels: Array<{
    id: SelectedBestModel;
    name: string;
    completed: boolean;
    metrics: ModelMetrics;
  }> = [
    { id: 'ma', name: '移动平均法', completed: state.moving_average_completed, metrics: { rmse: state.moving_average_metrics_rmse, mae: state.moving_average_metrics_mae, r2: state.moving_average_metrics_r2 } },
    { id: 'exp', name: '指数平滑法', completed: state.exponential_smoothing_completed, metrics: { rmse: state.exponential_smoothing_metrics_rmse, mae: state.exponential_smoothing_metrics_mae, r2: state.exponential_smoothing_metrics_r2 } },
    { id: 'arima', name: 'ARIMA 模型', completed: state.arima_completed, metrics: { rmse: state.arima_metrics_rmse, mae: state.arima_metrics_mae, r2: state.arima_metrics_r2 } },
    { id: 'lstm', name: 'LSTM 模型', completed: state.lstm_completed, metrics: { rmse: state.lstm_metrics_rmse, mae: state.lstm_metrics_mae, r2: state.lstm_metrics_r2 } },
    { id: 'ensemble_weighted', name: '加权平均融合', completed: state.ensemble_weighted_completed, metrics: { rmse: state.ensemble_weighted_metrics_rmse, mae: state.ensemble_weighted_metrics_mae, r2: state.ensemble_weighted_metrics_r2 } },
    { id: 'ensemble_boosting', name: 'Boosting 融合', completed: state.ensemble_boosting_completed, metrics: { rmse: state.ensemble_boosting_metrics_rmse, mae: state.ensemble_boosting_metrics_mae, r2: state.ensemble_boosting_metrics_r2 } },
    { id: 'ensemble_stacking', name: 'Stacking 融合', completed: state.ensemble_stacking_completed, metrics: { rmse: state.ensemble_stacking_metrics_rmse, mae: state.ensemble_stacking_metrics_mae, r2: state.ensemble_stacking_metrics_r2 } },
  ];
  const baselineSummary = evaluateOuterBaselines(
    productSalesData?.monthlySales,
    state.data_window_train_start_index,
    state.data_window_train_end_index,
    state.data_window_evaluate_start_index,
    state.data_window_evaluate_end_index,
  );
  const completedRmseValues = allModels
    .filter((model) => model.completed && model.metrics.rmse !== null)
    .map((model) => model.metrics.rmse as number);
  const bestCompletedRmse = completedRmseValues.length > 0
    ? Math.min(...completedRmseValues)
    : null;
  const complexModelsBeatBaseline = baselineSummary
    && bestCompletedRmse !== null
    ? bestCompletedRmse < baselineSummary.best.rmse
    : null;
  const selectedObservability = selectedBestModel
    ? modelObservability[OBSERVABILITY_MODEL_KEYS[selectedBestModel]]
    : null;
  const selectedObservabilitySummary = buildStudentObservabilitySummary(
    selectedObservability,
  );

  return (
    <div className="bg-gray-50 p-6">
      <div
        role="note"
        className="mb-6 rounded-xl border border-blue-200 bg-blue-50 p-5 text-blue-950"
      >
        <h2 className="text-lg font-bold">当前数据是外层选择评估集</h2>
        <p className="mt-2 text-sm leading-relaxed">
          这些时间靠后的真实值没有参与各模型的内部拟合、调参或经验范围校准，但本页会用它们比较并选择最终模型。因此，所选模型在本页的分数是选择依据，不是模型选定后仍未使用的独立最终测试集结论。
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column - 2/3 width */}
        <div className="lg:col-span-2 space-y-6">
          {/* Optimization Criteria */}
          <div className="bg-white rounded-xl border-2 border-gray-300 p-8 min-h-[600px] flex flex-col">
            <h2 className="text-2xl font-bold text-gray-900 mb-8 text-center">外层选择评估准则</h2>

            <div className="space-y-8 text-base text-gray-700 leading-loose flex-1 flex flex-col justify-center">
              <p className="pl-8">
                <span className="font-semibold">1. 主要关注 RMSE 和 MAE：</span>
                RMSE（均方根误差）对较大误差更敏感；MAE（平均绝对误差）描述预测值与真实值之间的平均绝对偏差。两者都越低越好，但都不能单独证明未来稳定性。
              </p>

              <p className="pl-8">
                <span className="font-semibold">2. 比较模型的 RMSE 和 MAE 值：</span>
                在同一外层时间段上优先考虑 RMSE 和 MAE 较低的模型，同时与简单基线和模型复杂度一起判断。
              </p>

              <p className="pl-8">
                <span className="font-semibold">3. 使用 R² 作为辅助指标：</span>
                R² 仅作补充。评估期很短或真实值方差很小时，R² 可能为负或非常不稳定，不能用它“确保”模型拟合或泛化更好。
              </p>

              <p className="pl-8">
                <span className="font-semibold">4. 综合评估，选择后续使用的模型：</span>
                本页选择会使用当前外层指标，因此冠军分数可能带有选择乐观偏差。需要独立泛化结论时，应在模型和结构冻结后使用更靠后的独立最终测试集。
              </p>
            </div>
          </div>

          {/* Comparison Table */}
          {baselineSummary && (
            <div className="bg-white rounded-xl border-2 border-gray-300 p-6">
              <h2 className="text-xl font-bold text-gray-900 mb-2 text-center">
                同一外层区间的简单基线
              </h2>
              <p className="mb-4 text-center text-sm text-gray-600">
                复杂模型至少应与这些不调参的因果基线比较；同季延续基线只在时间戳能确认月度周期时提供。
              </p>
              <div
                className="overflow-x-auto"
                role="region"
                aria-label="同一外层区间的简单基线表"
                tabIndex={0}
              >
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b-2 border-gray-300">
                      <th className="py-3 px-4 text-left">基线</th>
                      <th className="py-3 px-4 text-center">RMSE</th>
                      <th className="py-3 px-4 text-center">MAE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {baselineSummary.baselines.map((baseline) => (
                      <tr key={baseline.kind} className="border-b border-gray-200 last:border-b-0">
                        <td className="py-3 px-4 font-medium">
                          {baseline.label}
                          {baseline.kind === baselineSummary.best.kind && (
                            <span className="ml-2 rounded bg-slate-100 px-2 py-1 text-xs text-slate-700">
                              最佳基线
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">{baseline.rmse.toFixed(2)}</td>
                        <td className="py-3 px-4 text-center">{baseline.mae.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div
                role="status"
                className={`mt-4 rounded-lg border p-4 text-sm leading-6 ${
                  complexModelsBeatBaseline === null
                    ? 'border-slate-200 bg-slate-50 text-slate-700'
                    : complexModelsBeatBaseline
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                {complexModelsBeatBaseline === null
                  ? `当前没有可用的已完成模型 RMSE，暂时无法与最佳简单基线（${baselineSummary.best.label}）比较。`
                  : complexModelsBeatBaseline
                  ? `当前至少一个已完成模型的 RMSE 低于最佳简单基线（${baselineSummary.best.label}，RMSE ${baselineSummary.best.rmse.toFixed(2)}）。`
                  : `当前已完成模型的 RMSE 都未低于最佳简单基线（${baselineSummary.best.label}，RMSE ${baselineSummary.best.rmse.toFixed(2)}）。更复杂不等于误差更低，应优先解释这一结果。`}
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border-2 border-gray-300 p-6">
            <h2 className="text-xl font-bold text-gray-900 mb-4 text-center">外层选择评估结果对比</h2>

            <div
              className="overflow-x-auto"
              role="region"
              aria-label="外层选择评估结果对比表"
              tabIndex={0}
            >
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b-2 border-gray-300">
                    <th className="py-3 px-4 text-left font-semibold text-gray-900">评价指标</th>
                    <th className="py-3 px-4 text-center font-semibold text-gray-900">移动平均</th>
                    <th className="py-3 px-4 text-center font-semibold text-gray-900">指数平滑</th>
                    <th className="py-3 px-4 text-center font-semibold text-gray-900">ARIMA 模型</th>
                    <th className="py-3 px-4 text-center font-semibold text-gray-900">LSTM 模型</th>
                    <th className="py-3 px-4 text-center font-semibold text-gray-900">加权平均融合</th>
                    <th className="py-3 px-4 text-center font-semibold text-gray-900">Boosting 融合</th>
                    <th className="py-3 px-4 text-center font-semibold text-gray-900">Stacking 融合</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-gray-200">
                    <td className="py-3 px-4 font-semibold text-gray-900">RMSE</td>
                    {allModels.map((model) => (
                      <td key={`rmse-${model.id}`} className="py-3 px-4 text-center text-gray-700">
                        {model.completed ? (model.metrics.rmse?.toFixed(2) ?? '—') : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-b border-gray-200">
                    <td className="py-3 px-4 font-semibold text-gray-900">MAE</td>
                    {allModels.map((model) => (
                      <td key={`mae-${model.id}`} className="py-3 px-4 text-center text-gray-700">
                        {model.completed ? (model.metrics.mae?.toFixed(2) ?? '—') : '—'}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-b border-gray-200">
                    <td className="py-3 px-4 font-semibold text-gray-900">
                      RMSE 相对改进率
                    </td>
                    {allModels.map((model) => {
                      const skill = baselineSummary
                        ? calculateRmseSkill(model.metrics, baselineSummary.best.rmse)
                        : null;
                      return (
                        <td
                          key={`skill-${model.id}`}
                          className={`py-3 px-4 text-center ${
                            skill !== null && skill > 0 ? 'text-emerald-700' : 'text-amber-800'
                          }`}
                        >
                          {model.completed && skill !== null
                            ? `${(skill * 100).toFixed(1)}%`
                            : '—'}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-gray-900">R²</td>
                    {allModels.map((model) => (
                      <td key={`r2-${model.id}`} className="py-3 px-4 text-center text-gray-700">
                        {model.completed ? (model.metrics.r2?.toFixed(4) ?? '—') : '—'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column - 1/3 width */}
        <div className="space-y-6">
          <div className="bg-white rounded-xl border-2 border-gray-300 p-6">
            <h2 className="text-xl font-bold text-gray-900 mb-6">
              请根据选择准则和评估结果，选择后续使用的模型：
            </h2>

            <div className="space-y-3">
              {allModels.map((model) => {
                const isSelected = selectedBestModel === model.id;
                const isDisabled = !model.completed;

                return (
                  <div key={model.id}>
                    <label
                      className={`flex items-center space-x-3 p-4 rounded-lg border-2 transition-all ${
                        isDisabled
                          ? 'border-gray-200 bg-gray-50 cursor-not-allowed opacity-50'
                          : isSelected
                          ? 'border-blue-500 bg-blue-50 cursor-pointer'
                          : 'border-gray-300 hover:border-blue-300 cursor-pointer'
                      }`}
                    >
                      <div className={`flex-shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center ${
                        isDisabled
                          ? 'border-gray-300 bg-gray-100'
                          : isSelected
                          ? 'border-blue-500 bg-blue-500'
                          : 'border-gray-400 bg-white'
                      }`}>
                        {isSelected && (
                          <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        )}
                      </div>
                      <input
                        type="radio"
                        name="bestModel"
                        value={model.id}
                        checked={isSelected}
                        onChange={() => !isDisabled && setSelectedBestModel(model.id)}
                        disabled={isDisabled}
                        className="sr-only"
                      />
                      <span className={`text-lg ${isDisabled ? 'text-gray-400' : 'text-gray-900'}`}>
                        {model.name}
                      </span>
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          {selectedObservability && (
            <div className="rounded-xl border-2 border-sky-200 bg-sky-50 p-5">
              <h3 className="font-bold text-slate-900">所选模型的训练与校准摘要</h3>
              <p className="mt-2 text-sm leading-6 text-slate-700">
                以下仅展示经过审核、与学习判断有关的信息；内部路径、运行标识和原始数组不会显示。
              </p>
              {selectedObservabilitySummary.length > 0 ? (
                <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                  {selectedObservabilitySummary.map((item) => (
                    <div key={item.label} className="rounded-lg bg-white p-3">
                      <dt className="text-xs text-slate-500">{item.label}</dt>
                      <dd className="mt-1 font-medium text-slate-900">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-3 text-sm text-slate-600">
                  当前记录没有可安全展示的训练与校准摘要。
                </p>
              )}
              <p className="mt-3 text-xs leading-5 text-slate-600">
                外层区间结果是描述性观察，不会把经验范围升级为覆盖率保证。
              </p>
            </div>
          )}

          {/* Next Button */}
          <div className="flex justify-center">
            <button
              onClick={handleNext}
              disabled={!selectedBestModel || ui.isSubmitting}
              className={`w-full py-4 rounded-lg text-lg font-semibold transition-all ${
                selectedBestModel && !ui.isSubmitting
                  ? 'bg-blue-500 hover:bg-blue-600 text-white shadow-md'
                  : 'bg-gray-300 text-gray-500 cursor-not-allowed'
              }`}
            >
              {ui.isSubmitting ? '处理中...' : '下一步'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ResultEvaluation;
