export type EnsembleResultType = 'weighted' | 'boosting' | 'stacking';

const BASE_MODEL_IDS = new Set(['ma', 'es', 'arima', 'lstm']);
const BOOSTING_BASELINE_KINDS = new Set(['mean', 'naive', 'seasonal_naive', 'zero']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const requireMemberNames = (
  value: unknown,
  label: string,
  {
    allowEmpty = false,
    allowDuplicates = false,
  }: { allowEmpty?: boolean; allowDuplicates?: boolean } = {},
): string[] => {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
    throw new Error(`${label}必须是${allowEmpty ? '' : '非空'}数组。`);
  }
  const names = value.map((item) => {
    if (typeof item !== 'string' || !BASE_MODEL_IDS.has(item)) {
      throw new Error(`${label}包含未识别的基础模型。`);
    }
    return item;
  });
  if (!allowDuplicates && new Set(names).size !== names.length) {
    throw new Error(`${label}不能包含重复的基础模型。`);
  }
  return names;
};

const requireFiniteArray = (
  value: unknown,
  label: string,
  expectedLength: number,
): number[] => {
  if (!Array.isArray(value) || value.length !== expectedLength) {
    throw new Error(`${label}数量必须与模型成员数量一致。`);
  }
  return value.map((item) => {
    if (!isFiniteNumber(item)) {
      throw new Error(`${label}必须全部是有限数字。`);
    }
    return item;
  });
};

const assertMatchesSelection = (
  names: readonly string[],
  selectedBackendModels: readonly string[],
  label: string,
) => {
  const selected = new Set(selectedBackendModels);
  if (
    names.length !== selected.size
    || names.some((name) => !selected.has(name))
  ) {
    throw new Error(`${label}与本次选择的基础模型不一致，请重新训练。`);
  }
};

const assertFiniteMetrics = (results: Record<string, unknown>) => {
  if (!isRecord(results.metrics)) {
    throw new Error('融合模型评估指标格式无效。');
  }
  if (
    !isFiniteNumber(results.metrics.rmse)
    || !isFiniteNumber(results.metrics.mae)
    || !isFiniteNumber(results.metrics.r2)
    || results.metrics.rmse < 0
    || results.metrics.mae < 0
  ) {
    throw new Error('融合模型评估指标必须是有效的有限数字。');
  }
};

const assertWeightedResult = (
  results: Record<string, unknown>,
  selectedBackendModels: readonly string[],
) => {
  const names = requireMemberNames(results.model_names, '加权平均成员');
  assertMatchesSelection(names, selectedBackendModels, '加权平均成员');
  const weights = requireFiniteArray(results.weights, '加权平均权重', names.length);
  if (weights.some((weight) => weight < 0)) {
    throw new Error('加权平均权重不能为负数。');
  }
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (Math.abs(weightSum - 1) > 1e-6) {
    throw new Error('加权平均权重之和必须为 1。');
  }
};

const assertStackingResult = (
  results: Record<string, unknown>,
  selectedBackendModels: readonly string[],
) => {
  if (!isRecord(results.meta_model)) {
    throw new Error('Stacking 融合结果缺少元模型信息。');
  }
  const metaModel = results.meta_model;
  const names = requireMemberNames(metaModel.model_names, 'Stacking 成员');
  assertMatchesSelection(names, selectedBackendModels, 'Stacking 成员');
  const coefficients = requireFiniteArray(
    metaModel.coefficients,
    'Stacking 系数',
    names.length,
  );
  if (coefficients.some((coefficient) => coefficient < 0)) {
    throw new Error('Stacking 系数不能为负数。');
  }
  const coefficientSum = coefficients.reduce((sum, coefficient) => sum + coefficient, 0);
  if (
    metaModel.coefficient_sum !== undefined
    && (
      !isFiniteNumber(metaModel.coefficient_sum)
      || Math.abs(metaModel.coefficient_sum - coefficientSum) > 1e-6
    )
  ) {
    throw new Error('Stacking 系数和与系数数组不一致。');
  }
  if (
    metaModel.residual_norm !== undefined
    && (!isFiniteNumber(metaModel.residual_norm) || metaModel.residual_norm < 0)
  ) {
    throw new Error('Stacking 残差范数无效。');
  }
  for (const field of ['oof_fold_count', 'oof_row_count', 'recommended_min_oof_rows'] as const) {
    const value = metaModel[field];
    if (value !== undefined && (!Number.isInteger(value) || Number(value) < 0)) {
      throw new Error(`Stacking ${field} 必须是非负整数。`);
    }
  }
};

const assertBoostingResult = (
  results: Record<string, unknown>,
  selectedBackendModels: readonly string[],
) => {
  const chain = requireMemberNames(results.model_names, 'Boosting 阶段链', {
    allowEmpty: true,
    // A greedy residual chain may legitimately reuse one selected member.
    allowDuplicates: true,
  });
  const selected = new Set(selectedBackendModels);
  if (chain.some((name) => !selected.has(name))) {
    throw new Error('Boosting 阶段链包含本次未选择的基础模型。');
  }
  const coefficients = requireFiniteArray(
    results.stage_coefficients,
    'Boosting 阶段系数',
    chain.length,
  );
  if (coefficients.some((coefficient) => coefficient <= 0)) {
    throw new Error('Boosting 阶段系数必须是正有限数字。');
  }

  if (results.baseline !== undefined) {
    if (
      !isRecord(results.baseline)
      || typeof results.baseline.kind !== 'string'
      || !BOOSTING_BASELINE_KINDS.has(results.baseline.kind)
    ) {
      throw new Error('Boosting 第 0 阶段基线格式无效。');
    }
    if (
      results.baseline.seasonal_period !== undefined
      && results.baseline.seasonal_period !== null
      && (
        !Number.isInteger(results.baseline.seasonal_period)
        || Number(results.baseline.seasonal_period) <= 0
      )
    ) {
      throw new Error('Boosting 季节基线周期必须是正整数。');
    }
  }
};

export const assertValidEnsembleResult = (
  type: EnsembleResultType,
  value: unknown,
  selectedBackendModels: readonly string[],
): void => {
  if (!isRecord(value)) {
    throw new Error('融合模型返回结果格式无效。');
  }
  if (
    selectedBackendModels.length < 2
    || new Set(selectedBackendModels).size !== selectedBackendModels.length
    || selectedBackendModels.some((name) => !BASE_MODEL_IDS.has(name))
  ) {
    throw new Error('本次融合模型选择无效，请返回模型选择页重新选择。');
  }

  assertFiniteMetrics(value);
  if (type === 'weighted') {
    assertWeightedResult(value, selectedBackendModels);
  } else if (type === 'stacking') {
    assertStackingResult(value, selectedBackendModels);
  } else {
    assertBoostingResult(value, selectedBackendModels);
  }
};
