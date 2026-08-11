/**
 * Single source of truth for the Chinese labels of the backend's uncertainty
 * provenance vocabulary.
 *
 * These identifiers are produced by the backend's Python model layer and
 * TypeScript result-normalization layer, and reach the client through three
 * different fields — `calibration_source`, `bias_diagnostic_source`
 * and `calibration_invalidation_reason` — which is why the table is shared
 * rather than split per field. `GuidedTrainingPanel` and `PredictionResultsTable`
 * used to keep byte-identical copies of ten of these entries; the copies drifted
 * apart the moment anyone edited only one of them.
 *
 * `assertUncertaintyVocabularyMatchesBackend` (tests/e2e/helpers) reconciles
 * these keys against the backend source in both directions on every E2E run.
 */
export const CALIBRATION_SOURCE_LABELS: Record<string, string> = {
  internal_validation: '内部时间验证段',
  internal_time_validation: '内部时间验证窗口',
  post_selection_calibration: '选择后时间留出校准段',
  unavailable_post_selection_calibration: '样本不足，未形成选择后校准段',
  unavailable_after_full_refit_chain_change: '完整重拟合链变化，未采用校准残差',
  unavailable_missing_pre_refit_calibration: '旧训练进度缺少重拟合前校准证据，未采用残差',
  unavailable_after_production_refit_chain_change: '生产重拟合链变化，未沿用旧校准残差',
  training_rolling_origin: '训练段扩展窗口滚动起点回测',
  training_one_step_residuals: '训练期一步预测残差',
  training_history: '训练历史回退尺度',
  arima_forecast_distribution: 'ARIMA 模型原生预测分布',
  outer_selection_assessment: '统一评估区间',
  outer_evaluation_rmse_floor: '外层评估 RMSE 规划下限',
};
