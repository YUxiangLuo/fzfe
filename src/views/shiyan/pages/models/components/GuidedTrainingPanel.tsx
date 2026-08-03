import React, { useMemo } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Circle,
  Loader2,
  Play,
  RotateCcw,
} from 'lucide-react';
import Button from '../../../shared/components/common/Button';
import type { GuidedTrainingSession, GuidedTrainingStep } from '../../../services/guidedTraining';
import {
  formatGuidedTrainingCopy,
  formatTrainingErrorMessage,
} from './modelTrainingCopy';
import { CALIBRATION_SOURCE_LABELS } from '../../../utils/uncertaintyVocabulary';

const outputKeyLabels: Record<string, string> = {
  actual: '实际值',
  action: '本轮动作',
  algorithm: '算法',
  aic: 'AIC',
  aicc: 'AICc',
  alpha: '平滑系数',
  batch_size: '批大小',
  boost_train_size: '残差训练样本',
  boost_val_size: '残差选择样本',
  best_order: '选定阶数',
  bic: 'BIC',
  candidates: '候选模型误差',
  candidate_selection: '收敛候选选择',
  candidate_count: '候选数量',
  selected_rank: '采用的候选排名',
  skipped_candidates: '跳过的候选',
  fallback_used: '是否改用后续候选',
  rank: '候选排名',
  converged: '是否收敛',
  convergence_retried: '是否提高迭代上限重试',
  convergence_boundary_case: '是否为确定性拟合边界',
  coefficient: '阶段系数',
  coefficient_strategy: '阶段系数求解',
  coefficients: '模型系数',
  criterion: '搜索准则',
  d: '差分阶数',
  data_points: '数据点数',
  desired_validation_size: '期望验证样本',
  diagnostics: '残差诊断',
  early_stopped: '是否早停',
  effective_train_size: '差分后样本数',
  epochs: '训练轮数',
  epochs_ran: '实际轮数',
  epsilon: '数值稳定项 ε',
  evaluate_months: '评估月份',
  evaluate_size: '评估样本数',
  evaluated_points: '评估点数',
  feature_keys: '特征字段',
  feature_types: '字段类型',
  fitted_points: '拟合点数',
  forecast_horizon: '预测跨度',
  forecast_steps: '预测步数',
  history_end_index: '历史结束点',
  history_start_index: '历史起始点',
  input_shape: '输入形状',
  improvement: '改善幅度',
  initial_level: '估计初始水平',
  interval_kind: '区间类型',
  interval_level: '区间水平',
  kind: '元模型类型',
  level0_size: '成员模型初始训练前缀样本',
  level1_size: '元模型训练段样本',
  oof_fold_count: '扩展窗口折外预测折数',
  oof_row_count: '扩展窗口折外预测样本数',
  level: '估计初始水平 l₀',
  learning_rate: '学习率',
  ljung_box_lag: 'Ljung–Box 检验滞后阶数',
  ljung_box_pvalue: 'Ljung–Box p 值',
  look_back: '回看窗口',
  lower: '下界',
  mae: 'MAE',
  ma: '移动平均（MA）',
  mape: 'MAPE',
  max_p: '最大 p',
  max_q: '最大 q',
  max_epochs: '最大训练轮数',
  max_rounds: '最大轮数',
  mean: '训练均值候选',
  naive: '上一期延续候选',
  seasonal_naive: '同季延续候选',
  mean_residual: '统一评估区间平均残差（实际值 − 预测值）',
  meta_model: '元模型',
  method: '计算方法',
  minimum_relative_improvement: '最小相对改善门槛',
  model_chain: '模型链',
  model_count: '成员模型数',
  model: '基础模型',
  model_name: '模型',
  model_names: '基础模型顺序',
  model_spec: '模型规格',
  models: '基础模型',
  es: '一次指数平滑（ES）',
  arima: 'ARIMA',
  lstm: 'LSTM',
  metrics: '误差指标',
  normalization: '数值缩放方式',
  objective: '优化目标',
  order: '模型阶数',
  p: '自回归阶数 p',
  parameter_budget: '参数预算',
  parameter_count: '模型参数量',
  patience: '早停耐心值',
  previous_rmse: '加入本阶段前 RMSE',
  predicted: '预测值',
  predicted_points: '预测点数',
  preview: '结果预览',
  prefix_size: '内部训练前缀样本',
  purpose: '划分用途',
  r2: 'R²',
  residual_points: '残差点数',
  residual_mse: '残差 MSE',
  residual_white_noise: '残差是否未检出显著自相关',
  relative_improvement: '相对改善',
  reliability: '样本可靠度系数 ρ',
  residual_norm: '元模型训练残差范数',
  rmse: 'RMSE',
  round: '轮次',
  raw_weights: '收缩前候选权重',
  reused_artifacts: '复用产物',
  selection_criterion: '选择依据',
  selected_order: '选定阶数',
  selection_coefficients: '选择阶段系数',
  selection_model_chain: '选择阶段选出的模型链',
  split_plan: '时间拆分方案',
  stop_reason: '停止原因',
  saved_model: '模型产物',
  std_dev_residuals: '残差波动',
  stage_count: '阶段数',
  stage: '阶段',
  stages: '逐轮选择记录',
  stage_coefficients: '完整训练重估系数',
  stage_eval: '各阶段统一评估结果',
  strategy: '求解策略',
  training_strategy: '元模型训练策略',
  target_key: '目标字段',
  target_shape: '标签形状',
  training_regime: '训练模式',
  train_size: '训练样本数',
  teaching_small_sample: '是否为小样本教学划分',
  uncertainty_summary: '不确定性方法',
  calibration_source: '不确定性校准数据',
  calibration_size: '选择后校准样本数',
  calibration_available: '是否形成选择后校准段',
  calibration_strategy: '校准划分策略',
  calibration_start_offset: '校准段起始偏移',
  selection_start_offset: '选择段起始偏移',
  baseline: '第 0 阶段基线',
  best_member: '选择段最佳成员',
  bias_diagnostic_source: '偏差诊断数据',
  calibration_count: '校准残差样本数',
  calibration_mean_error: '校准平均残差（实际值 − 预测值）',
  coefficient_sum: '系数总和',
  condition_number: '预测矩阵条件数',
  desired_calibration_size: '期望校准样本数',
  end_exclusive: '结束位置（不含）',
  equal_weight_rmse: '等权组合选择段 RMSE',
  final_weights: '收缩后最终权重',
  fold: '折序号',
  holdout_end_exclusive: '折外预测结束位置（不含）',
  holdout_start: '折外预测起始位置',
  horizons: '逐预测步不确定性明细',
  interval_lower_offset: '经验范围下侧偏移',
  interval_upper_offset: '经验范围上侧偏移',
  label: '名称',
  matched_final_structure: '是否与最终模型链一致',
  max_abs_member_correlation: '成员预测最大绝对相关系数',
  oof_folds: '扩展窗口折明细',
  oof_strategy: '折外预测策略',
  prefix: '成员训练前缀',
  calibration: '选择后校准段',
  ranges: '时间区间位置',
  recommended_min_oof_rows: '建议的最少折外预测样本数',
  regularized: '是否启用岭式稳定项',
  regularization_strength: '岭式稳定项强度',
  selected: '选定基线类型',
  selected_label: '选定基线',
  selected_rmse: '选定基线的选择段 RMSE',
  selected_weight_rmse: '收缩权重组合的选择段 RMSE',
  selection: '内部选择段',
  selection_size: '内部选择样本数',
  seasonal_period: '季节周期',
  start: '起始位置',
  stop: '结束位置（不含）',
  std_dev: '残差标准差',
  teaching_demo: '是否为教学演示模式',
  train_end_exclusive: '训练结束位置（不含）',
  train_start: '训练起始位置',
  training_count: '基线拟合样本数',
  training_mean: '训练均值',
  last_value: '训练末期值',
  seasonal_tail: '最近一个季节周期的数据',
  upper_error_p99: '99% 上侧误差',
  coverage_claim: '覆盖率声明',
  fallback: '是否使用回退估计',
  fallback_horizons: '使用回退的预测步',
  reason: '原因',
  source: '不确定性来源',
  units: 'LSTM 隐藏单元',
  used_validation: '是否使用时间验证',
  uses_validation: '是否使用时间验证',
  validation_windows: '验证窗口数',
  validation_size: '实际验证样本',
  upper: '上界',
  weight_train_size: '权重训练样本',
  weight_val_size: '权重选择样本',
  weight_diagnostics: '权重诊断',
  weights: '融合权重',
  winner: '胜出模型',
  winner_rmse: '胜出 RMSE',
  window: '窗口长度',
  window_count: '监督窗口数',
  window_values: '窗口数据',
  purge_windows: '隔离窗口数',
  q: '移动平均阶数 q',
  refit_coefficients: '完整训练重估系数',
  refit_model_chain: '完整训练保留模型链',
  seasonal_order: '季节阶数',
  trend: '趋势或漂移设定',
  warning: '诊断提示',
  with_intercept: '是否含截距或漂移',
  reused_artifact: '是否复用已完成模型产物',
  requested_chain: '请求保留的模型链',
  retained_chain: '实际保留的模型链',
};

const formatKey = (key: string) => outputKeyLabels[key] ?? '';

const outputValueLabels: Record<string, string> = {
  // Provenance identifiers are shared with PredictionResultsTable.
  ...CALIBRATION_SOURCE_LABELS,
  aicc: 'AICc',
  standard: '标准训练模式',
  teaching_demo: '教学演示模式',
  selected: '已选中',
  early_stop: '改善不足，提前停止',
  round_budget: '达到最大轮数',
  validation_residuals_by_horizon: '时间验证逐预测步残差',
  rolling_origin_horizon_residuals: '训练段扩展窗口逐预测步残差',
  member_growth_residual_calibrated: '成员增长形状 + 内部残差尺度',
  ets_ann_analytic: 'ETS(A,N,N) 解析预测方差',
  difference_sqrt_h: '一阶差分尺度 × √h 回退',
  rolling_origin_horizon_residual_quantiles: '训练段扩展窗口逐预测步残差分位数',
  ets_ann_empirical_residual_quantiles: 'ETS(A,N,N) 增长形状 + 一步残差分位数',
  ets_ann_fallback_normal: 'ETS(A,N,N) 标准差增长 + 正态近似回退',
  validation_residual_quantiles_by_horizon: '时间验证逐预测步残差分位数',
  member_growth_residual_quantiles: '成员增长形状 + 组合残差分位数',
  normal_approximation: '基于标准差的正态近似范围',
  fallback_normal_approximation: '样本不足时的正态近似回退范围',
  empirical_residual_quantile: '“实际值 − 预测值”经验残差分位范围',
  model_prediction_interval: '模型原生预测区间',
  production_full_refit_in_sample: '生产窗口完整重拟合残差',
  residual_boosting: '残差提升',
  baseline_retained_no_improvement: '无残差候选达标，保留第 0 阶段基线',
  baseline_retained_after_refit_trim: '完整训练重拟合后模型链被裁剪，保留第 0 阶段基线',
  residual_chain_selected: '内部选择阶段已选出残差模型链',
  residual_chain_retained: '完整训练后保留残差模型链',
  nonnegative_squared_error_line_search: '非负平方损失线搜索',
  validation_residual_rmse: '选择段残差 RMSE',
  nnls: '非负最小二乘（NNLS）',
  nonnegative_least_squares: '非负最小二乘',
  ridge_regularized_nonnegative_least_squares: '带岭式稳定项的非负最小二乘',
  expanding_window_rolling_origin: '扩展窗口滚动起点',
  expanding_window_rolling_origin_oof: '扩展窗口滚动起点折外预测',
  best_chronological_zero_stage_baseline: '按时间顺序选择第 0 阶段基线',
  post_selection_holdout: '选择后时间留出',
  fallback_no_post_selection_holdout: '样本不足，未形成选择后时间留出',
  trim_refit_chain: '当前阶段重拟合系数非正，裁剪当前及后续模型链',
  refit_stage: '当前阶段重拟合完成',
  nonpositive_full_refit_coefficient: '完整训练重拟合的阶段系数不大于零',
  weighted: '加权平均权重选择',
  weighted_avg: '加权平均融合',
  boosting: 'Boosting 残差选择',
  stacking: 'Stacking 元模型训练',
  standalone_base: '复用已完成基础模型产物',
  temporary_training: '当前流程临时重训',
  model: '模型预测分布',
  empirical: '经验残差估计',
  fallback: '回退估计',
  numeric: '数值字段',
  categorical: '类别字段',
  minmax: '最小–最大缩放（0–1）',
  zscore: 'Z-score 标准化',
  mean: '训练均值基线',
  naive: '上一期延续基线',
  seasonal_naive: '同季延续基线',
  zero: '零值基线',
  none: '不声明名义覆盖率',
  first_difference_rms_floor: '相邻差分几乎为固定值，使用差分均方根尺度',
  first_difference_scale: '使用相邻差分的样本标准差',
  insufficient_residuals: '可用残差样本不足',
  nonfinite_scale: '波动尺度不是有效有限值',
  missing_horizon_calibration: '当前预测步缺少可用校准残差',
  did_not_converge_after_retry: '提高迭代上限后仍未收敛',
  'effective sample is too short for a degrees-of-freedom adjusted Ljung-Box test': '有效样本过少，无法执行自由度修正后的 Ljung–Box 检验',
  'residual variance is degenerate, so Ljung-Box is undefined': '残差方差退化，Ljung–Box 检验无定义',
  'residual autocorrelation remains at the 5% level': '在 5% 显著性水平下仍检测到残差自相关',
  ma: '移动平均（MA）',
  es: '一次指数平滑（ES）',
  arima: 'ARIMA',
  lstm: 'LSTM',
};

interface GuidedTrainingPanelProps {
  session: GuidedTrainingSession | null;
  isLoading: boolean;
  error: string | null;
  onInitialize: () => void;
  onRunNextStep: () => void;
  onRetry: () => void;
  title: string;
}

const hiddenOutputKeys = new Set([
  'calibration_residuals',
  'evaluate_indices',
  'horizons',
  'profile',
  'reference_series',
  'runs',
  'seed_stability',
  'training_metadata',
  'uncertainty_profile',
]);

const freeTextOutputKeys = new Set([
  'feature_keys',
  'target_key',
]);

const proportionOutputKeys = new Set([
  'interval_level',
  'minimum_relative_improvement',
  'relative_improvement',
  'reliability',
]);

const isApprovedOutputKey = (key: string): boolean =>
  Object.prototype.hasOwnProperty.call(outputKeyLabels, key)
  && !hiddenOutputKeys.has(key);

const safeStudentFieldName = (value: string): string => {
  const normalized = value.trim();
  if (
    normalized.length === 0
    || normalized.length > 80
    || !/^[\p{L}\p{N}_（）()·\-\s]+$/u.test(normalized)
    || /(?:request|run|trace|artifact|model[_ -]?file|token|secret|password|(?:^|[_ -])id(?:$|[_ -]))/i.test(normalized)
  ) {
    return '';
  }
  return normalized;
};

const formatValue = (value: unknown, key?: string): string => {
  if (key && !isApprovedOutputKey(key)) {
    return '';
  }
  if (key === 'saved_model') {
    return typeof value === 'string' && value.length > 0 ? '模型产物已保存' : '';
  }
  if (value === null) {
    return '无';
  }
  if (value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    if (key && proportionOutputKeys.has(key)) {
      const percentage = (value * 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
      return `${percentage}%`;
    }
    return Number.isInteger(value) ? String(value) : value.toFixed(4);
  }
  if (typeof value === 'string') {
    const localized = outputValueLabels[value];
    if (localized) return localized;
    if (key && freeTextOutputKeys.has(key)) return safeStudentFieldName(value);
    if (key === 'evaluate_months' && /^\d{4}-\d{2}$/.test(value)) return value;
    return '';
  }
  if (typeof value === 'boolean') {
    return value ? '是' : '否';
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return '无';
    }
    return value.map((item) => formatValue(item, key)).filter(Boolean).join('、');
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (key === 'feature_types') {
      return Object.entries(record)
        .map(([fieldName, item]) => {
          const safeFieldName = safeStudentFieldName(fieldName);
          const formattedValue = formatValue(item, 'feature_types');
          return safeFieldName && formattedValue
            ? `${safeFieldName}：${formattedValue}`
            : '';
        })
        .filter(Boolean)
        .join('；');
    }
    return Object.entries(record)
      .filter(([nestedKey]) => isApprovedOutputKey(nestedKey))
      .map(([nestedKey, item]) => {
        const formattedValue = formatValue(item, nestedKey);
        return formattedValue ? `${formatKey(nestedKey)}：${formattedValue}` : '';
      })
      .filter(Boolean)
      .join('；');
  }
  return '';
};

const outputRows = (output: unknown) => {
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return [];
  }

  return Object.entries(output as Record<string, unknown>)
    .filter(([key]) => isApprovedOutputKey(key))
    .map(([key, value]) => ({ key, label: formatKey(key), value: formatValue(value, key) }))
    .filter((row) => row.value.length > 0);
};

const isTransientTrainingError = (error: string | null) => {
  if (!error) return false;
  return error.includes('已有训练或预测任务在执行')
    || error.includes('模型服务当前繁忙')
    || error.includes('模型服务连接短暂中断');
};

const StepMarker: React.FC<{ step: GuidedTrainingStep; isLoading: boolean }> = ({ step, isLoading }) => {
  const markerClass = step.status === 'completed'
    ? 'bg-green-100 text-green-700'
    : step.status === 'active'
      ? 'bg-blue-600 text-white ring-4 ring-blue-100'
      : step.status === 'failed'
        ? 'bg-red-100 text-red-700'
        : 'bg-gray-100 text-gray-400';

  return (
    <div className={`mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full ${markerClass}`}>
      {isLoading && step.status === 'active' ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : step.status === 'completed' ? (
        <CheckCircle2 className="h-4 w-4" />
      ) : step.status === 'failed' ? (
        <AlertCircle className="h-4 w-4" />
      ) : (
        <Circle className="h-4 w-4" />
      )}
    </div>
  );
};

const GuidedTrainingPanel: React.FC<GuidedTrainingPanelProps> = ({
  session,
  isLoading,
  error,
  onInitialize,
  onRunNextStep,
  onRetry,
  title,
}) => {
  const activeStep = useMemo(
    () => session?.steps.find((step) => step.id === session.next_step_id)
      ?? session?.steps.find((step) => step.status === 'active')
      ?? null,
    [session],
  );
  const transientError = isTransientTrainingError(error);

  if (!session && !error) {
    return (
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-6">
        <h3 className="text-xl font-bold text-gray-900">{title}</h3>
        <p className="mt-2 text-sm leading-6 text-gray-700">
          系统会把模型训练拆成若干阶段依次执行；每个阶段只提交一次，完成后保留关键输入、输出和判断依据。
        </p>
        <Button onClick={onInitialize} disabled={isLoading} className="mt-4">
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          开始分阶段训练
        </Button>
        {isLoading && (
          <p className="mt-3 text-sm font-medium text-blue-700" role="status" aria-live="polite">
            正在同步训练进度，请稍候…
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h3 className="text-xl font-bold text-gray-900">{title}</h3>
            {activeStep && (
              <p className="mt-2 text-sm leading-6 text-gray-700">
                当前阶段：<span className="font-semibold text-blue-700">
                  {formatGuidedTrainingCopy(activeStep.label, '模型训练阶段', 100)}
                </span>。
                {formatGuidedTrainingCopy(
                  activeStep.description,
                  '系统正在执行当前模型训练阶段。',
                )}
              </p>
            )}
          </div>
          {session?.status !== 'completed' && (
            <Button onClick={onRunNextStep} disabled={isLoading || session?.status === 'running' || !!error || !session?.next_step_id}>
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4" />}
              {activeStep
                ? formatGuidedTrainingCopy(activeStep.actionLabel, '执行下一阶段', 100)
                : '执行下一阶段'}
            </Button>
          )}
        </div>

        {error && (
          <div
            className={`mt-4 flex items-start gap-3 rounded-lg border p-4 text-sm ${
              transientError
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {transientError ? '当前训练仍在处理中' : '当前阶段执行失败'}
              </p>
              <p className="mt-1 leading-6">{formatTrainingErrorMessage(error)}</p>
              <Button onClick={onRetry} variant="outline" size="sm" className="mt-3">
                <RotateCcw className="h-4 w-4" />
                {transientError ? '重新同步' : '重试当前阶段'}
              </Button>
            </div>
          </div>
        )}
      </div>

      {session && (
        <ol className="space-y-3">
          {session.steps.map((step) => {
            const rows = outputRows(step.output);
            const safeLabel = formatGuidedTrainingCopy(step.label, '模型训练阶段', 100);
            const safeDescription = formatGuidedTrainingCopy(
              step.description,
              '系统正在执行当前模型训练阶段。',
            );
            return (
              <li key={step.id} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
                <div className="flex gap-3">
                  <StepMarker step={step} isLoading={isLoading} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-gray-900">{safeLabel}</p>
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">
                        {step.status === 'completed'
                          ? '已完成'
                          : step.status === 'active'
                            ? '当前阶段'
                            : step.status === 'failed'
                              ? '失败'
                              : '未开始'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm leading-6 text-gray-600">{safeDescription}</p>
                    {rows.length > 0 && (
                      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                        {rows.map((row) => (
                          <div key={row.key} className="rounded-md bg-gray-50 px-3 py-2">
                            <dt className="text-xs font-semibold text-gray-500">{row.label}</dt>
                            <dd className="mt-1 whitespace-pre-wrap break-words text-gray-800">{row.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};

export default GuidedTrainingPanel;
