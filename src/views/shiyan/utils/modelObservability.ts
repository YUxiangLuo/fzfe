import { MAX_LSTM_ADDITIONAL_FEATURES } from '../pages/models/LSTM/featureContract';

export interface StudentObservabilityItem {
  label: string;
  value: string;
}

const MODEL_NAMES: Record<string, string> = {
  ma: '移动平均法',
  es: '指数平滑法',
  arima: 'ARIMA 模型',
  lstm: 'LSTM 模型',
  weighted_avg: '加权平均融合',
  boosting: 'Boosting 融合',
  stacking: 'Stacking 融合',
};

const BASE_MODEL_NAMES: Record<string, string> = {
  ma: '移动平均法',
  es: '指数平滑法',
  arima: 'ARIMA 模型',
  lstm: 'LSTM 模型',
};

const TRAINING_REGIME_LABELS: Record<string, string> = {
  teaching_demo: '教学演示模式',
  standard: '标准训练模式',
};

const UNCERTAINTY_SOURCE_LABELS: Record<string, string> = {
  model: '模型原生分布',
  empirical: '经验残差',
  fallback: '启发式回退估计',
};

const INTERVAL_KIND_LABELS: Record<string, string> = {
  model_prediction_interval: '模型给出的名义预测区间',
  empirical_residual_quantile: '经验残差分位范围',
  normal_approximation: '正态近似范围',
  fallback_normal_approximation: '启发式正态近似范围',
};

const COVERAGE_CLAIM_LABELS: Record<string, string> = {
  model_nominal: '模型名义覆盖水平',
  none: '不声明覆盖保证',
};

const SAFE_MODEL_IDS = new Set(Object.keys(BASE_MODEL_NAMES));
const SAFE_TEXT_MAX_LENGTH = 160;
const SENSITIVE_TEXT_PATTERN =
  /(?:[A-Za-z]:\\|\/(?:home|tmp|var|opt|usr)\/|\.pkl\b|\.joblib\b|traceback|stack trace|[0-9a-f]{8}-[0-9a-f-]{27,}|(?:sha|hash)[-_ ]?[0-9a-f]{12,})/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asRecord = (value: unknown): Record<string, unknown> | null =>
  isRecord(value) ? value : null;

const hasOwn = (source: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(source, key);

const finiteNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const safeText = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (
    normalized.length === 0
    || normalized.length > SAFE_TEXT_MAX_LENGTH
    || SENSITIVE_TEXT_PATTERN.test(normalized)
  ) {
    return null;
  }
  return normalized;
};

const safeFiniteArray = (value: unknown, maxLength = 8): number[] | null => {
  if (
    !Array.isArray(value)
    || value.length > maxLength
    || !value.every((item) => typeof item === 'number' && Number.isFinite(item))
  ) {
    return null;
  }
  return [...value] as number[];
};

const safeFieldName = (value: unknown): string | null => {
  const text = safeText(value);
  if (
    text === null
    || text.length > 80
    || /[\u0000-\u001f\u007f<>\\|`\[\]{}]/u.test(text)
  ) return null;
  return text;
};

const safeFieldNames = (value: unknown, maxLength = MAX_LSTM_ADDITIONAL_FEATURES): string[] | null => {
  if (!Array.isArray(value) || value.length > maxLength) return null;
  const fields = value.map(safeFieldName);
  if (fields.some((field) => field === null)) return null;
  return fields as string[];
};

const sanitizeFeatureTypes = (value: unknown): Record<string, 'numeric' | 'categorical'> | null => {
  const source = asRecord(value);
  // feature_keys contains optional inputs; feature_types also carries the
  // separate target field, so its bounded shape may contain one extra entry.
  if (!source || Object.keys(source).length > MAX_LSTM_ADDITIONAL_FEATURES + 1) return null;
  const entries = Object.entries(source).filter(
    (entry): entry is [string, 'numeric' | 'categorical'] => (
      safeFieldName(entry[0]) !== null
      && (entry[1] === 'numeric' || entry[1] === 'categorical')
    ),
  );
  if (entries.length !== Object.keys(source).length) return null;
  return Object.fromEntries(entries.map(([field, type]) => [safeFieldName(field)!, type]));
};

const safeModelNames = (value: unknown): string[] | null => {
  if (
    !Array.isArray(value)
    || value.length > 8
    || !value.every((item) => typeof item === 'string' && SAFE_MODEL_IDS.has(item))
  ) {
    return null;
  }
  return [...value] as string[];
};

const addSafeScalar = (
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  key: string,
) => {
  const value = source[key];
  if (
    value === null
    || typeof value === 'boolean'
    || (typeof value === 'number' && Number.isFinite(value))
  ) {
    target[key] = value;
    return;
  }
  const text = safeText(value);
  if (text !== null) target[key] = text;
};

const pickSafeScalars = (
  source: unknown,
  keys: readonly string[],
): Record<string, unknown> | null => {
  const record = asRecord(source);
  if (!record) return null;
  const result: Record<string, unknown> = {};
  keys.forEach((key) => addSafeScalar(result, record, key));
  return Object.keys(result).length > 0 ? result : null;
};

const sanitizeTrainingMetadata = (value: unknown): Record<string, unknown> | null => {
  let result = pickSafeScalars(value, [
    'regime',
    'look_back',
    'units',
    'parameter_count',
    'parameter_budget',
    'batch_size',
    'max_epochs',
    'epochs_ran',
    'windows',
    'validation_windows',
    'purge_windows',
    'selection_train_windows',
    'feature_count',
    'raw_feature_count',
    'random_seed',
    'seed_runs',
    'stability_note',
  ]);
  const source = asRecord(value);
  if (!source) return result;
  const featureKeys = safeFieldNames(source.feature_keys);
  if (featureKeys) {
    (result ??= {}).feature_keys = featureKeys;
  }
  const stability = pickSafeScalars(source.seed_stability, [
    'run_count',
    'validation_rmse_mean',
    'validation_rmse_std',
    'validation_rmse_min',
    'validation_rmse_max',
  ]);
  if (stability) {
    (result ??= {}).seed_stability = stability;
  }
  return result;
};

const sanitizeIntervalEvaluation = (value: unknown) =>
  pickSafeScalars(value, [
    'scope',
    'count',
    'observed_inclusion_rate',
    'mean_width',
    'mean_winkler_score',
    'interval_level',
    'interval_kind',
    'coverage_claim',
  ]);

const sanitizeUncertaintyEvidence = (value: unknown): Record<string, unknown> | null => {
  const source = asRecord(value);
  if (!source) return null;
  const result = pickSafeScalars(source, [
    'calibration_count_min',
    'calibration_count_max',
    'bias_diagnostic_count_min',
    'bias_diagnostic_count_max',
    'upper_error_p99_points',
  ]) ?? {};
  for (const key of [
    'sources',
    'interval_kinds',
    'coverage_claims',
    'calibration_sources',
    'bias_diagnostic_sources',
  ]) {
    const values = source[key];
    if (
      Array.isArray(values)
      && values.length <= 12
      && values.every((item) => safeText(item) !== null)
    ) {
      result[key] = values.map((item) => safeText(item));
    }
  }
  return Object.keys(result).length > 0 ? result : null;
};

const sanitizeArimaOrder = (value: unknown): Record<string, number> | null => {
  const source = asRecord(value);
  if (!source) return null;
  const result: Record<string, number> = {};
  for (const key of ['p', 'd', 'q']) {
    const order = source[key];
    if (typeof order !== 'number' || !Number.isInteger(order) || order < 0) return null;
    result[key] = order;
  }
  return result;
};

const sanitizeArimaModelSpec = (value: unknown): Record<string, boolean | string | null> | null => {
  const source = asRecord(value);
  if (!source || typeof source.with_intercept !== 'boolean') return null;
  const trend = source.trend;
  if (trend !== null && !['n', 'c', 't', 'ct'].includes(String(trend))) return null;
  return {
    with_intercept: source.with_intercept,
    trend: trend as string | null,
  };
};

const sanitizeMetaModel = (value: unknown): Record<string, unknown> | null => {
  const source = asRecord(value);
  if (!source) return null;
  const result = pickSafeScalars(source, [
    'kind',
    'strategy',
    'coefficient_sum',
    'residual_norm',
    'oof_fold_count',
    'oof_row_count',
    'recommended_min_oof_rows',
    'teaching_demo',
    'condition_number',
    'max_abs_member_correlation',
    'regularized',
    'regularization_strength',
  ]) ?? {};
  const names = safeModelNames(source.model_names);
  const coefficients = safeFiniteArray(source.coefficients);
  if (names) result.model_names = names;
  if (coefficients) result.coefficients = coefficients;
  return Object.keys(result).length > 0 ? result : null;
};

const sanitizeWeightDiagnostics = (value: unknown): Record<string, unknown> | null => {
  const source = asRecord(value);
  if (!source) return null;
  const result = pickSafeScalars(source, [
    'reliability',
    'equal_weight_rmse',
    'selected_weight_rmse',
    'epsilon',
  ]) ?? {};
  const bestMember = asRecord(source.best_member);
  if (
    bestMember
    && typeof bestMember.model_name === 'string'
    && SAFE_MODEL_IDS.has(bestMember.model_name)
    && finiteNumber(bestMember.rmse) !== null
  ) {
    result.best_member = {
      model_name: bestMember.model_name,
      rmse: bestMember.rmse,
    };
  }
  for (const key of ['residual_mse', 'raw_weights', 'final_weights']) {
    const values = asRecord(source[key]);
    if (!values) continue;
    const safeEntries = Object.entries(values).filter(
      ([name, item]) => SAFE_MODEL_IDS.has(name) && finiteNumber(item) !== null,
    );
    if (safeEntries.length > 0 && safeEntries.length <= 8) {
      result[key] = Object.fromEntries(safeEntries);
    }
  }
  return Object.keys(result).length > 0 ? result : null;
};

const sanitizeBaseline = (value: unknown) =>
  pickSafeScalars(value, [
    'kind',
    'label',
    'training_count',
    'training_mean',
    'last_value',
    'seasonal_period',
  ]);

export const isNoPostLineSearchShrinkagePolicy = (
  value: unknown,
): value is { enabled: false; factor: 1 } => {
  const source = asRecord(value);
  if (!source) return false;
  const keys = Object.keys(source);
  return keys.length === 2
    && hasOwn(source, 'enabled')
    && hasOwn(source, 'factor')
    && source.enabled === false
    && source.factor === 1;
};

const sanitizePostLineSearchShrinkage = (
  value: unknown,
): { enabled: false; factor: 1 } | null => (
  isNoPostLineSearchShrinkagePolicy(value)
    ? { enabled: false, factor: 1 }
    : null
);

/**
 * Builds a bounded intermediate observability shape. Unknown fields are
 * dropped by default, including paths, IDs, hashes, stack traces, artifacts
 * and raw prediction/residual arrays. Student-facing UI and reports must still
 * render the result through buildStudentObservabilitySummary.
 */
export const sanitizeModelObservability = (
  value: unknown,
): Record<string, unknown> => {
  const source = asRecord(value);
  if (!source) return {};
  const result: Record<string, unknown> = {};
  for (const key of ['method_name', 'forecast_strategy', 'training_regime', 'forecast_horizon']) {
    addSafeScalar(result, source, key);
  }
  const targetKey = safeFieldName(source.target_key);
  if (targetKey) result.target_key = targetKey;
  const featureKeys = safeFieldNames(source.feature_keys);
  if (featureKeys) result.feature_keys = featureKeys;
  if (source.normalization === 'minmax' || source.normalization === 'zscore') {
    result.normalization = source.normalization;
  }

  const trainingMetadata = sanitizeTrainingMetadata(source.training_metadata);
  const featureTypes = sanitizeFeatureTypes(source.feature_types);
  const intervalEvaluation = sanitizeIntervalEvaluation(source.outer_interval_evaluation);
  const uncertaintyEvidence = sanitizeUncertaintyEvidence(source.uncertainty_evidence);
  const bestOrder = sanitizeArimaOrder(source.best_order);
  const metaModel = sanitizeMetaModel(source.meta_model);
  const weightDiagnostics = sanitizeWeightDiagnostics(source.weight_diagnostics);
  const baseline = sanitizeBaseline(source.baseline);
  if (trainingMetadata) result.training_metadata = trainingMetadata;
  if (featureTypes) result.feature_types = featureTypes;
  if (intervalEvaluation) result.outer_interval_evaluation = intervalEvaluation;
  if (uncertaintyEvidence) result.uncertainty_evidence = uncertaintyEvidence;
  if (bestOrder) result.best_order = bestOrder;
  if (metaModel) result.meta_model = metaModel;
  if (weightDiagnostics) result.weight_diagnostics = weightDiagnostics;
  if (baseline) result.baseline = baseline;

  const modelNames = safeModelNames(source.model_names);
  const weights = safeFiniteArray(source.weights);
  const stageCoefficients = safeFiniteArray(source.stage_coefficients);
  if (modelNames) result.model_names = modelNames;
  if (weights) result.weights = weights;
  if (stageCoefficients) result.stage_coefficients = stageCoefficients;

  const rawSearchSummary = asRecord(source.search_summary);
  const searchSummary = pickSafeScalars(rawSearchSummary, [
    'selection_criterion',
    'effective_train_size',
    'max_p',
    'max_q',
    'aic',
    'aicc',
    'bic',
    'convergence_retried',
    'convergence_boundary_case',
    'algorithm',
    'coefficient_strategy',
    'minimum_relative_improvement',
    'max_rounds',
    'selection_outcome',
    'termination_reason',
    'refit_outcome',
  ]) ?? {};
  const topLevelShrinkage = sanitizePostLineSearchShrinkage(
    source.post_line_search_shrinkage,
  );
  const nestedShrinkage = sanitizePostLineSearchShrinkage(
    rawSearchSummary?.post_line_search_shrinkage,
  );
  const topLevelShrinkageProvided = hasOwn(source, 'post_line_search_shrinkage');
  const nestedShrinkageProvided = rawSearchSummary !== null
    && hasOwn(rawSearchSummary, 'post_line_search_shrinkage');
  const shrinkagePolicyIsUnambiguous = (
    (!topLevelShrinkageProvided || topLevelShrinkage !== null)
    && (!nestedShrinkageProvided || nestedShrinkage !== null)
  );
  if (shrinkagePolicyIsUnambiguous && nestedShrinkage) {
    searchSummary.post_line_search_shrinkage = nestedShrinkage;
  }
  const arimaModelSpec = sanitizeArimaModelSpec(rawSearchSummary?.model_spec);
  if (arimaModelSpec) searchSummary.model_spec = arimaModelSpec;
  if (Object.keys(searchSummary).length > 0) result.search_summary = searchSummary;

  const postLineSearchShrinkage = shrinkagePolicyIsUnambiguous
    ? topLevelShrinkage ?? nestedShrinkage
    : null;
  if (postLineSearchShrinkage) {
    result.post_line_search_shrinkage = postLineSearchShrinkage;
  }

  const diagnostics = pickSafeScalars(source.diagnostics, [
    'ljung_box_lag',
    'ljung_box_pvalue',
    'residual_white_noise',
    'warning',
  ]);
  if (diagnostics) result.diagnostics = diagnostics;
  return result;
};

export const sanitizeModelObservabilityMap = (
  value: unknown,
): Record<string, Record<string, unknown>> => {
  const source = asRecord(value);
  if (!source) return {};
  return Object.fromEntries(
    Object.entries(source)
      .filter(([modelType]) => Object.prototype.hasOwnProperty.call(MODEL_NAMES, modelType))
      .map(([modelType, metadata]) => [
        modelType,
        sanitizeModelObservability(metadata),
      ] as [string, Record<string, unknown>])
      .filter(([, metadata]) => Object.keys(metadata).length > 0),
  );
};

const formatNumber = (value: unknown, digits = 2): string | null => {
  const number = finiteNumber(value);
  return number === null ? null : number.toFixed(digits);
};

const addItem = (
  items: StudentObservabilityItem[],
  label: string,
  value: string | null,
) => {
  if (value) items.push({ label, value });
};

export const buildStudentObservabilitySummary = (
  value: unknown,
): StudentObservabilityItem[] => {
  const metadata = sanitizeModelObservability(value);
  const items: StudentObservabilityItem[] = [];
  const training = asRecord(metadata.training_metadata);
  const interval = asRecord(metadata.outer_interval_evaluation);
  const evidence = asRecord(metadata.uncertainty_evidence);
  const order = asRecord(metadata.best_order);
  const metaModel = asRecord(metadata.meta_model);
  const searchSummary = asRecord(metadata.search_summary);

  const trainingRegime = safeText(metadata.training_regime);
  addItem(
    items,
    '训练模式',
    trainingRegime ? TRAINING_REGIME_LABELS[trainingRegime] ?? '未识别的训练模式' : null,
  );
  const targetKey = safeFieldName(metadata.target_key);
  addItem(items, '预测目标字段', targetKey);
  const featureKeys = safeFieldNames(training?.feature_keys)
    ?? safeFieldNames(metadata.feature_keys);
  if (featureKeys) {
    addItem(
      items,
      '附加输入特征',
      featureKeys.length > 0 ? featureKeys.join('、') : '未选择（仅使用目标字段的历史窗口）',
    );
  }
  const featureTypes = sanitizeFeatureTypes(metadata.feature_types);
  if (featureTypes) {
    addItem(
      items,
      '输入字段类型',
      Object.entries(featureTypes)
        .map(([field, type]) => `${field}（${type === 'numeric' ? '数值' : '类别'}）`)
        .join('、'),
    );
  }
  const normalization = safeText(metadata.normalization);
  addItem(
    items,
    '数值缩放方式',
    normalization === 'minmax'
      ? '最小–最大缩放（0–1）'
      : normalization === 'zscore'
        ? 'Z 分数标准化'
        : null,
  );
  addItem(items, '直接多步输出跨度', finiteNumber(metadata.forecast_horizon) === null
    ? null
    : `${metadata.forecast_horizon} 期`);
  addItem(items, '回看窗口', finiteNumber(training?.look_back) === null
    ? null
    : `${training!.look_back} 期`);
  addItem(items, '隐藏单元', finiteNumber(training?.units) === null
    ? null
    : `${training!.units} 个`);
  const parameterCount = finiteNumber(training?.parameter_count);
  const parameterBudget = finiteNumber(training?.parameter_budget);
  if (parameterCount !== null) {
    addItem(
      items,
      '网络参数量',
      parameterBudget === null
        ? `${parameterCount} 个`
        : `${parameterCount} 个（数据预算上限 ${parameterBudget} 个）`,
    );
  }
  addItem(items, '批量大小', finiteNumber(training?.batch_size) === null
    ? null
    : `${training!.batch_size}`);
  const maxEpochs = finiteNumber(training?.max_epochs);
  const epochsRan = finiteNumber(training?.epochs_ran);
  if (maxEpochs !== null || epochsRan !== null) {
    addItem(
      items,
      '训练轮数',
      `${epochsRan === null ? '未提供实际轮数' : `实际 ${epochsRan} 轮`}${maxEpochs === null ? '' : `；上限 ${maxEpochs} 轮`}`,
    );
  }
  addItem(items, '监督窗口数', finiteNumber(training?.windows) === null
    ? null
    : `${training!.windows} 个`);
  const validationWindows = finiteNumber(training?.validation_windows);
  const purgeWindows = finiteNumber(training?.purge_windows);
  if (validationWindows !== null || purgeWindows !== null) {
    addItem(
      items,
      '时间验证窗口',
      `${validationWindows === null ? '验证窗口未提供' : `验证 ${validationWindows} 个`}${purgeWindows === null ? '' : `；隔离 ${purgeWindows} 个`}`,
    );
  }
  addItem(items, '随机种子', finiteNumber(training?.random_seed) === null
    ? null
    : String(training!.random_seed));
  addItem(items, '随机种子运行次数', finiteNumber(training?.seed_runs) === null
    ? null
    : `${training!.seed_runs} 次`);

  if (order) {
    addItem(items, 'ARIMA 阶数', `(${order.p}, ${order.d}, ${order.q})`);
  }
  const arimaModelSpec = sanitizeArimaModelSpec(searchSummary?.model_spec);
  if (arimaModelSpec) {
    const differencingOrder = finiteNumber(order?.d);
    const withIntercept = arimaModelSpec.with_intercept === true;
    addItem(
      items,
      'ARIMA 截距/差分常数项',
      !withIntercept
        ? '不包含'
        : differencingOrder === 0
          ? '包含原序列截距项'
          : differencingOrder === 1
            ? '包含差分方程常数项；对应原序列线性漂移'
            : '包含差分方程常数项；高阶差分时不能简单解释为线性漂移',
    );
    const trend = arimaModelSpec.trend;
    const trendLabels: Record<string, string> = {
      n: '不含趋势项',
      c: '常数项',
      t: '线性趋势项',
      ct: '常数项与线性趋势项',
    };
    addItem(
      items,
      'ARIMA 趋势设定',
      trend === null ? '未单独指定（由截距设置决定）' : trendLabels[String(trend)] ?? null,
    );
  }

  const names = safeModelNames(metadata.model_names)
    ?? safeModelNames(metaModel?.model_names);
  if (names) {
    addItem(
      items,
      '融合成员',
      names.map((name) => BASE_MODEL_NAMES[name]).join('、'),
    );
  }
  const weights = safeFiniteArray(metadata.weights);
  const stageCoefficients = safeFiniteArray(metadata.stage_coefficients);
  const metaCoefficients = safeFiniteArray(metaModel?.coefficients);
  if (weights) {
    addItem(items, '加权平均权重（按成员顺序）', weights.map((weight) => weight.toFixed(4)).join('、'));
  } else if (stageCoefficients) {
    addItem(
      items,
      'Boosting 阶段系数 γ（按模型链顺序）',
      stageCoefficients.map((coefficient) => coefficient.toFixed(4)).join('、'),
    );
  } else if (metaCoefficients) {
    addItem(
      items,
      'Stacking NNLS 系数 β（按成员顺序）',
      metaCoefficients.map((coefficient) => coefficient.toFixed(4)).join('、'),
    );
    const coefficientSum = finiteNumber(metaModel?.coefficient_sum);
    addItem(
      items,
      'Stacking 系数和',
      (coefficientSum ?? metaCoefficients.reduce((sum, coefficient) => sum + coefficient, 0)).toFixed(4),
    );
    addItem(items, 'Stacking 系数含义', '非负但不强制归一化；不是特征重要性或因果贡献');
  }

  const sourceValues = Array.isArray(evidence?.sources)
    ? evidence.sources.filter((item): item is string => typeof item === 'string')
    : [];
  if (sourceValues.length > 0) {
    addItem(
      items,
      '不确定性来源',
      sourceValues.map((source) => UNCERTAINTY_SOURCE_LABELS[source] ?? '未识别来源').join('、'),
    );
  }
  const intervalKinds = Array.isArray(evidence?.interval_kinds)
    ? evidence.interval_kinds.filter((item): item is string => typeof item === 'string')
    : [];
  if (intervalKinds.length > 0) {
    addItem(
      items,
      '预测范围类型',
      intervalKinds.map((kind) => INTERVAL_KIND_LABELS[kind] ?? '未识别范围').join('、'),
    );
  }
  const claims = Array.isArray(evidence?.coverage_claims)
    ? evidence.coverage_claims.filter((item): item is string => typeof item === 'string')
    : [];
  if (claims.length > 0) {
    addItem(
      items,
      '覆盖率声明',
      claims.map((claim) => COVERAGE_CLAIM_LABELS[claim] ?? '未识别声明').join('、'),
    );
  }

  // Boosting's stage-zero baseline: the student picked it one step earlier, so
  // the result page should say which one the saved model actually carries.
  const baseline = asRecord(metadata.baseline);
  const baselineLabel = safeText(baseline?.label);
  if (baselineLabel) {
    const seasonalPeriod = finiteNumber(baseline?.seasonal_period);
    addItem(
      items,
      '第 0 阶段基线',
      seasonalPeriod === null
        ? baselineLabel
        : `${baselineLabel}（周期 ${seasonalPeriod}）`,
    );
  }

  const postLineSearchShrinkage = asRecord(metadata.post_line_search_shrinkage)
    ?? asRecord(searchSummary?.post_line_search_shrinkage);
  if (
    postLineSearchShrinkage?.enabled === false
    && postLineSearchShrinkage.factor === 1
  ) {
    addItem(
      items,
      '线搜索后额外收缩',
      '未使用；每个阶段完整应用非负线搜索得到的系数 γ',
    );
  }

  // Weighted average shrinks inverse-MSE weights toward equal weighting. Both
  // the shrinkage factor and the equal-weight comparison explain why the
  // weights are less extreme than the raw errors suggest.
  const weightDiagnostics = asRecord(metadata.weight_diagnostics);
  const reliability = finiteNumber(weightDiagnostics?.reliability);
  if (reliability !== null) {
    addItem(items, '样本可靠度收缩系数', reliability.toFixed(4));
  }
  const equalWeightRmse = finiteNumber(weightDiagnostics?.equal_weight_rmse);
  const selectedWeightRmse = finiteNumber(weightDiagnostics?.selected_weight_rmse);
  if (equalWeightRmse !== null && selectedWeightRmse !== null) {
    addItem(
      items,
      '选择段 RMSE（所选权重 / 等权）',
      `${selectedWeightRmse.toFixed(4)} / ${equalWeightRmse.toFixed(4)}`,
    );
  }
  const bestMember = asRecord(weightDiagnostics?.best_member);
  const bestMemberName = typeof bestMember?.model_name === 'string'
    ? BASE_MODEL_NAMES[bestMember.model_name]
    : undefined;
  const bestMemberRmse = finiteNumber(bestMember?.rmse);
  if (bestMemberName && bestMemberRmse !== null) {
    addItem(items, '选择段最优单成员', `${bestMemberName}（RMSE ${bestMemberRmse.toFixed(4)}）`);
  }

  // Stacking: the OOF row count and the collinearity numbers are the reason the
  // meta-model may fall back to a regularized solve, and the reason a short
  // history makes its coefficients unreliable.
  const oofRows = finiteNumber(metaModel?.oof_row_count);
  const recommendedOofRows = finiteNumber(metaModel?.recommended_min_oof_rows);
  if (oofRows !== null) {
    addItem(
      items,
      '折外预测样本数',
      recommendedOofRows === null
        ? `${oofRows} 行`
        : `${oofRows} 行（建议至少 ${recommendedOofRows} 行）`,
    );
  }
  if (metaModel?.teaching_demo === true) {
    addItem(items, '元模型样本充分性', '样本少于建议值，系数仅作教学演示');
  }
  const conditionNumber = finiteNumber(metaModel?.condition_number);
  if (conditionNumber !== null) {
    addItem(items, '成员矩阵条件数', conditionNumber.toExponential(2));
  }
  const memberCorrelation = finiteNumber(metaModel?.max_abs_member_correlation);
  if (memberCorrelation !== null) {
    addItem(items, '成员预测最大相关系数', memberCorrelation.toFixed(4));
  }
  if (metaModel?.regularized === true) {
    addItem(items, '元模型求解方式', '成员高度共线，已加入岭式稳定项后再做非负最小二乘');
  }

  // ARIMA residual diagnostics: the guided flow runs this check as its own
  // step, so the conclusion belongs on the result page too.
  const diagnostics = asRecord(metadata.diagnostics);
  const ljungBoxPValue = finiteNumber(diagnostics?.ljung_box_pvalue);
  if (ljungBoxPValue !== null) {
    const lag = finiteNumber(diagnostics?.ljung_box_lag);
    addItem(
      items,
      'Ljung–Box p 值',
      lag === null
        ? ljungBoxPValue.toFixed(4)
        : `${ljungBoxPValue.toFixed(4)}（滞后 ${lag} 阶）`,
    );
  }
  if (typeof diagnostics?.residual_white_noise === 'boolean') {
    addItem(
      items,
      '残差自相关检查',
      diagnostics.residual_white_noise
        ? '未检出显著自相关'
        : '检出显著自相关，模型未完全提取时间结构',
    );
  }

  const inclusionRate = finiteNumber(interval?.observed_inclusion_rate);
  if (inclusionRate !== null) {
    addItem(items, '外层评估实际值落入区间比例', `${(inclusionRate * 100).toFixed(1)}%`);
  }
  addItem(items, '外层区间平均宽度', formatNumber(interval?.mean_width));
  addItem(items, '外层区间 Winkler 评分', formatNumber(interval?.mean_winkler_score));
  return items;
};

export const getObservabilityModelName = (modelType: string): string =>
  MODEL_NAMES[modelType] ?? '未识别模型';
