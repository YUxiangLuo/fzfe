import { apiClient, MODEL_API_TIMEOUTS } from '@/utils/apiClient';
import type { components } from '@/generated/api-schema';
import type {
  CurrentProductionPredictionPoint,
  LegacyProductionPredictionPoint,
  SelectedBestModel,
  WritableProductionPredictionPoint,
} from '../store/experiment/types';
import { BEST_MODEL_TO_BACKEND_MODEL_TYPE } from '../utils/modelCatalog';
import {
  getPredictionIntervalContractVersion,
  isPredictionIntervalKind,
} from '../utils/predictionInterval';
import { normalizeProductionForecastEvidence } from '../utils/productionPlanContract';

export type ProductionRequestStage = 'prepare' | 'predict';
export type ProductionRequestErrorKind =
  | 'invalid'
  | 'invalid-response'
  | 'missing'
  | 'conflict'
  | 'busy'
  | 'timeout'
  | 'unknown';
export type ProductionRecoveryAction = 'retry' | 'retrain';
type ApiRequestError = Error & {
  status?: number;
  payload?: unknown;
  code?: string;
};

export type ModelPredictionPoint = WritableProductionPredictionPoint;

type GeneratedPredictionResults = components['schemas']['ProductionPredictionResults'];
type ModelPredictionMetadata = Pick<
  GeneratedPredictionResults,
  'method_name' | 'forecast_strategy' | 'implementation_notes'
>;

export type ModelPredictionResponse =
  | {
    status: 'success';
    results: ModelPredictionMetadata & {
      predictions: LegacyProductionPredictionPoint[];
      forecast_evidence?: never;
    };
  }
  | {
    status: 'success';
    results: ModelPredictionMetadata & {
      predictions: CurrentProductionPredictionPoint[];
      forecast_evidence: string;
    };
  };

type ProductionPreparationResponse =
  components['schemas']['ProductionPreparationSessionResponsePayload'];
type ProductionPreparationStatus =
  ProductionPreparationResponse['results']['session_status'];
type ProductionPreparationRequest =
  components['schemas']['ModelPrepareProductionRequest'];
type ModelPredictRequest = components['schemas']['ModelPredictRequest'];

export interface ProductionPreparationProgress {
  completedSteps: number;
  totalSteps: number;
  nextStepLabel: string | null;
  status: ProductionPreparationStatus;
}

export interface PredictWithBestModelOptions {
  onPreparationProgress?: (progress: ProductionPreparationProgress) => void;
}

export class ProductionPredictionError extends Error {
  readonly status?: number;
  readonly stage: ProductionRequestStage;
  readonly kind: ProductionRequestErrorKind;
  readonly code?: string;
  readonly retrainModelType?: string;
  readonly recoveryAction: ProductionRecoveryAction;
  readonly originalError: unknown;

  constructor(
    message: string,
    options: {
      status?: number;
      stage: ProductionRequestStage;
      kind: ProductionRequestErrorKind;
      code?: string;
      retrainModelType?: string;
      recoveryAction: ProductionRecoveryAction;
      originalError: unknown;
    },
  ) {
    super(message);
    this.name = 'ProductionPredictionError';
    this.status = options.status;
    this.stage = options.stage;
    this.kind = options.kind;
    this.code = options.code;
    this.retrainModelType = options.retrainModelType;
    this.recoveryAction = options.recoveryAction;
    this.originalError = options.originalError;
  }
}

const getBackendModelType = (selectedBestModel: SelectedBestModel): string => {
  const modelType = BEST_MODEL_TO_BACKEND_MODEL_TYPE[selectedBestModel];
  if (!modelType) {
    throw new Error(`无效的模型类型: ${selectedBestModel}`);
  }
  return modelType;
};

const extractPayloadErrorMessage = (payload: unknown): string | null => {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const maybePayload = payload as Record<string, unknown>;
  if (typeof maybePayload.error === 'string' && maybePayload.error.trim().length > 0) {
    return maybePayload.error.trim();
  }
  if (typeof maybePayload.message === 'string' && maybePayload.message.trim().length > 0) {
    return maybePayload.message.trim();
  }
  return null;
};

const stripHttpPrefix = (message: string): string | null => {
  const trimmed = message.trim();
  if (!trimmed) {
    return null;
  }

  if (!trimmed.startsWith('HTTP ')) {
    return trimmed;
  }

  const detailSeparatorIndex = trimmed.indexOf(' - ');
  if (detailSeparatorIndex === -1) {
    return trimmed;
  }

  const detail = trimmed.slice(detailSeparatorIndex + 3).trim();
  return detail.length > 0 ? detail : null;
};

const extractErrorDetail = (error: ApiRequestError): string | null =>
  extractPayloadErrorMessage(error.payload) ?? stripHttpPrefix(error.message);

const extractPayloadCode = (payload: unknown): string | null => {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const code = (payload as Record<string, unknown>).code;
  return typeof code === 'string' ? code : null;
};

const extractPayloadRequiredAction = (payload: unknown): string | null => {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const requiredAction = (payload as Record<string, unknown>).required_action;
  return typeof requiredAction === 'string' ? requiredAction : null;
};

const extractPayloadRetrainModelType = (payload: unknown): string | null => {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const payloadRecord = payload as Record<string, unknown>;
  // A base-model dependency is more specific than the surrounding ensemble.
  for (const key of ['base_model', 'model_type'] as const) {
    const value = payloadRecord[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
};

const getProductionRecoveryAction = (
  error: ApiRequestError,
  code: string | undefined,
): ProductionRecoveryAction => {
  if (code === 'MODEL_ARTIFACT_INVALID' || extractPayloadRequiredAction(error.payload) === 'retrain') {
    return 'retrain';
  }
  return 'retry';
};

const getProductionErrorKind = (error: ApiRequestError): ProductionRequestErrorKind => {
  if (error.code === 'CLIENT_TIMEOUT') {
    return 'timeout';
  }

  switch (error.status) {
    case 400:
      return 'invalid';
    case 404:
      return 'missing';
    case 409:
      return 'conflict';
    case 429:
      return 'busy';
    case 504:
      return 'timeout';
    default:
      return 'unknown';
  }
};

const appendErrorDetail = (baseMessage: string, detail: string | null): string => {
  if (!detail || baseMessage.includes(detail)) {
    return baseMessage;
  }
  return `${baseMessage} 具体原因：${detail}`;
};

const buildProductionErrorMessage = (error: ApiRequestError): string => {
  const detail = extractErrorDetail(error);
  const code = error.code ?? extractPayloadCode(error.payload);
  const requiredAction = extractPayloadRequiredAction(error.payload);
  const shouldRetrain = requiredAction === 'retrain' || code === 'MODEL_ARTIFACT_INVALID';

  if (error.code === 'CLIENT_TIMEOUT') {
    return appendErrorDetail('生成需求预测超时，请稍后重试。', detail);
  }

  if (shouldRetrain) {
    if (code === 'MODEL_ARTIFACT_INVALID') {
      return appendErrorDetail(
        '已训练模型的产物已损坏或与当前环境不兼容。请返回对应模型的训练页面重新训练，再生成生产计划。',
        detail,
      );
    }
    return appendErrorDetail(
      '当前模型缺少可用于生产预测的有效训练版本。请返回对应模型的训练页面重新训练，再生成生产计划。',
      detail,
    );
  }

  switch (error.status) {
    case 400:
      return appendErrorDetail(
        '生产预测请求无效，当前实验状态可能已过期。请刷新页面后重试；如仍失败，请重新进入生产计划。',
        detail,
      );
    case 404:
      return appendErrorDetail(
        '找不到可用于生产预测的模型。请先重新尝试生产预测；如仍失败，请返回结果评估页重新确认最优模型。',
        detail,
      );
    case 409: {
      if (code === 'PRODUCTION_PREPARATION_STALE') {
        return '生产模型版本已更新，请再次点击“重试”重新生成需求预测。';
      }
      if (code === 'PRODUCTION_PREPARATION_REQUIRED') {
        return '生产预测模型尚未准备好，请再次点击“重试”重新生成需求预测。';
      }
      return '当前模型已有训练或预测任务在执行，请稍后再次点击“重试”。';
    }
    case 429:
      return '模型服务当前繁忙，请稍后再次点击“重试”。';
    case 504:
      return appendErrorDetail('生成需求预测超时，请稍后重试。', detail);
    default:
      return detail
        ?? '生成需求预测失败，请稍后重试。';
  }
};

const normalizeProductionRequestError = (
  stage: ProductionRequestStage,
  error: unknown,
): ProductionPredictionError => {
  const requestError = error instanceof Error
    ? (error as ApiRequestError)
    : (new Error('未知错误') as ApiRequestError);
  const code = requestError.code ?? extractPayloadCode(requestError.payload) ?? undefined;

  return new ProductionPredictionError(
    buildProductionErrorMessage(requestError),
    {
      status: requestError.status,
      stage,
      kind: getProductionErrorKind(requestError),
      code,
      retrainModelType: extractPayloadRetrainModelType(requestError.payload) ?? undefined,
      recoveryAction: getProductionRecoveryAction(requestError, code),
      originalError: error,
    },
  );
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

type PredictionResponseIntervalShape =
  | 'v1-core'
  | 'v1-interval4'
  | 'v2'
  | 'invalid';

const LEGACY_RESPONSE_INTERVAL_FIELDS = [
  'interval_lower',
  'interval_upper',
  'interval_level',
  'interval_kind',
] as const;

/**
 * The old backend has two real response shapes: some runners return no
 * interval fields, while newer runners on that same backend return the old
 * four-field tuple without v2's coverage_claim. The latter is validated here
 * and downgraded to v1 before it reaches any persistence boundary.
 */
const getPredictionResponseIntervalShape = (
  point: Record<string, unknown>,
): PredictionResponseIntervalShape => {
  const currentVersion = getPredictionIntervalContractVersion(point);
  if (currentVersion === 'v1') return 'v1-core';
  if (currentVersion === 'v2') return 'v2';

  const presentLegacyFields = LEGACY_RESPONSE_INTERVAL_FIELDS.filter((field) =>
    Object.prototype.hasOwnProperty.call(point, field),
  );
  if (
    presentLegacyFields.length !== LEGACY_RESPONSE_INTERVAL_FIELDS.length
    || Object.prototype.hasOwnProperty.call(point, 'coverage_claim')
  ) {
    return 'invalid';
  }

  return isFiniteNumber(point.interval_lower)
    && isFiniteNumber(point.interval_upper)
    && point.interval_lower <= point.interval_upper
    && isFiniteNumber(point.interval_level)
    && Math.abs(point.interval_level - 0.95) <= 1e-9
    && isPredictionIntervalKind(point.interval_kind)
    ? 'v1-interval4'
    : 'invalid';
};

const invalidProductionResponse = (
  stage: ProductionRequestStage,
  message: string,
  response: unknown,
): ProductionPredictionError => new ProductionPredictionError(message, {
  stage,
  kind: 'invalid-response',
  code: 'PRODUCTION_RESPONSE_INVALID',
  recoveryAction: 'retry',
  originalError: response,
});

const parseProductionPreparationResponse = (
  response: unknown,
  forecastSteps: number,
): ProductionPreparationResponse => {
  if (!isRecord(response) || response.status !== 'success' || !isRecord(response.results)) {
    throw invalidProductionResponse('prepare', '生产模型准备结果格式无效，请重试。', response);
  }

  const sessionId = response.results.session_id;
  const sessionStatus = response.results.session_status;
  const completedStepIds = response.results.completed_step_ids;
  const totalSteps = response.results.total_steps;
  const nextStep = response.results.next_step;
  if (
    typeof sessionId !== 'string'
    || sessionId.trim().length === 0
    || !['ready', 'running', 'failed', 'completed', 'superseded'].includes(String(sessionStatus))
    || !Array.isArray(completedStepIds)
    || !completedStepIds.every((stepId) => typeof stepId === 'string' && stepId.length > 0)
    || new Set(completedStepIds).size !== completedStepIds.length
    || !Number.isInteger(totalSteps)
    || (totalSteps as number) < completedStepIds.length
    || (nextStep !== null && (
      !isRecord(nextStep)
      || typeof nextStep.id !== 'string'
      || nextStep.id.length === 0
      || typeof nextStep.label !== 'string'
      || nextStep.label.length === 0
    ))
    || (response.results.error_message !== null && typeof response.results.error_message !== 'string')
  ) {
    throw invalidProductionResponse('prepare', '生产模型准备会话结果不完整，请重试。', response);
  }

  const token = response.results.preparation_token;
  const preparedForecastSteps = response.results.prepared_forecast_steps;
  if (sessionStatus === 'completed' && (
    typeof token !== 'string'
    || token.trim().length === 0
    || !Number.isInteger(preparedForecastSteps)
    || (preparedForecastSteps as number) < forecastSteps
  )) {
    throw invalidProductionResponse('prepare', '生产模型准备结果缺少有效凭证或预测期数不足，请重试。', response);
  }
  if (sessionStatus !== 'completed' && nextStep === null) {
    throw invalidProductionResponse('prepare', '生产模型准备会话缺少下一步骤，请重试。', response);
  }

  return {
    status: 'success',
    results: {
      session_id: sessionId,
      session_status: sessionStatus as ProductionPreparationStatus,
      completed_step_ids: [...completedStepIds] as string[],
      total_steps: totalSteps as number,
      next_step: nextStep === null
        ? null
        : { id: nextStep.id as string, label: nextStep.label as string },
      error_message: response.results.error_message as string | null,
      ...(typeof token === 'string' ? { preparation_token: token } : {}),
      ...(Number.isInteger(preparedForecastSteps)
        ? { prepared_forecast_steps: preparedForecastSteps as number }
        : {}),
    },
  };
};

const parseModelPredictionResponse = (
  response: unknown,
  forecastSteps: number,
): ModelPredictionResponse => {
  if (!isRecord(response) || response.status !== 'success' || !isRecord(response.results)) {
    throw invalidProductionResponse('predict', '需求预测结果格式无效，请重试。', response);
  }

  const rawPredictions = response.results.predictions;
  if (!Array.isArray(rawPredictions) || rawPredictions.length !== forecastSteps) {
    throw invalidProductionResponse(
      'predict',
      `需求预测结果期数不匹配：期望 ${forecastSteps} 期。`,
      response,
    );
  }

  const intervalShapes = new Set<Exclude<PredictionResponseIntervalShape, 'invalid'>>();
  const predictions = rawPredictions.map((point, index) => {
    if (
      !isRecord(point)
      || !isFiniteNumber(point.prediction)
      || !isFiniteNumber(point.std_dev)
      || point.std_dev < 0
      || !isFiniteNumber(point.upper_error_p99)
      || point.upper_error_p99 < 0
    ) {
      throw invalidProductionResponse(
        'predict',
        `需求预测第 ${index + 1} 期数据无效，请重试。`,
        response,
      );
    }
    if (!['model', 'empirical', 'fallback'].includes(String(point.uncertainty_source))) {
      throw invalidProductionResponse(
        'predict',
        `需求预测第 ${index + 1} 期缺少有效的不确定性来源，请重试。`,
        response,
      );
    }
    if (point.uncertainty_reason !== undefined && typeof point.uncertainty_reason !== 'string') {
      throw invalidProductionResponse(
        'predict',
        `需求预测第 ${index + 1} 期不确定性说明无效，请重试。`,
        response,
      );
    }
    if (point.calibration_source !== undefined && (
      typeof point.calibration_source !== 'string' || point.calibration_source.length === 0
    )) {
      throw invalidProductionResponse(
        'predict',
        `需求预测第 ${index + 1} 期校准来源无效，请重试。`,
        response,
      );
    }
    if (point.bias_diagnostic_source !== undefined && point.bias_diagnostic_source !== null && (
      typeof point.bias_diagnostic_source !== 'string' || point.bias_diagnostic_source.length === 0
    )) {
      throw invalidProductionResponse(
        'predict',
        `需求预测第 ${index + 1} 期偏差诊断来源无效，请重试。`,
        response,
      );
    }
    const hasValidCalibrationDiagnostics = (
      point.calibration_mean_error === null
      && point.calibration_count === null
    ) || (
      isFiniteNumber(point.calibration_mean_error)
      && Number.isInteger(point.calibration_count)
      && (point.calibration_count as number) > 0
    );
    if (!hasValidCalibrationDiagnostics) {
      throw invalidProductionResponse(
        'predict',
        `需求预测第 ${index + 1} 期偏差诊断无效，请重试。`,
        response,
      );
    }
    const intervalShape = getPredictionResponseIntervalShape(point);
    if (intervalShape === 'invalid') {
      throw invalidProductionResponse(
        'predict',
        `需求预测第 ${index + 1} 期区间元数据不完整或无效，请重试。`,
        response,
      );
    }
    intervalShapes.add(intervalShape);
    const predictionCore = {
      prediction: point.prediction,
      std_dev: point.std_dev,
      upper_error_p99: point.upper_error_p99,
      uncertainty_source: point.uncertainty_source as ModelPredictionPoint['uncertainty_source'],
      calibration_mean_error: point.calibration_mean_error as number | null,
      calibration_count: point.calibration_count as number | null,
      ...(typeof point.uncertainty_reason === 'string'
        ? { uncertainty_reason: point.uncertainty_reason }
        : {}),
      ...(typeof point.calibration_source === 'string'
        ? { calibration_source: point.calibration_source }
        : {}),
      ...(typeof point.bias_diagnostic_source === 'string'
        ? { bias_diagnostic_source: point.bias_diagnostic_source }
        : point.bias_diagnostic_source === null
          ? { bias_diagnostic_source: null }
          : {}),
    };
    if (intervalShape !== 'v2') {
      return predictionCore as LegacyProductionPredictionPoint;
    }
    return {
      ...predictionCore,
      interval_lower: point.interval_lower as number,
      interval_upper: point.interval_upper as number,
      interval_level: point.interval_level as 0.95,
      interval_kind: point.interval_kind as ModelPredictionPoint['interval_kind'],
      coverage_claim: point.coverage_claim as ModelPredictionPoint['coverage_claim'],
    } as CurrentProductionPredictionPoint;
  });
  if (intervalShapes.size !== 1) {
    throw invalidProductionResponse(
      'predict',
      '同一批需求预测不能混用新旧协议版本，请重试。',
      response,
    );
  }

  const methodName = response.results.method_name;
  const forecastStrategy = response.results.forecast_strategy;
  const implementationNotes = response.results.implementation_notes;
  if (
    (methodName !== undefined && typeof methodName !== 'string')
    || (forecastStrategy !== undefined && typeof forecastStrategy !== 'string')
    || (
      implementationNotes !== undefined
      && (!Array.isArray(implementationNotes) || !implementationNotes.every((note) => typeof note === 'string'))
    )
  ) {
    throw invalidProductionResponse('predict', '需求预测结果元数据格式无效，请重试。', response);
  }
  const metadata = {
    ...(methodName !== undefined ? { method_name: methodName } : {}),
    ...(forecastStrategy !== undefined ? { forecast_strategy: forecastStrategy } : {}),
    ...(implementationNotes !== undefined ? { implementation_notes: implementationNotes } : {}),
  };
  const intervalShape = [...intervalShapes][0]!;
  if (intervalShape !== 'v2') {
    if (Object.prototype.hasOwnProperty.call(response.results, 'forecast_evidence')) {
      throw invalidProductionResponse(
        'predict',
        '旧版需求预测不能混入新版签名凭证，请重试。',
        response,
      );
    }
    return {
      status: 'success',
      results: {
        predictions: predictions as LegacyProductionPredictionPoint[],
        ...metadata,
      },
    };
  }

  const forecastEvidence = normalizeProductionForecastEvidence(
    response.results.forecast_evidence,
  );
  if (!forecastEvidence) {
    throw invalidProductionResponse('predict', '需求预测结果缺少有效签名凭证，请重试。', response);
  }
  return {
    status: 'success',
    results: {
      predictions: predictions as CurrentProductionPredictionPoint[],
      forecast_evidence: forecastEvidence,
      ...metadata,
    },
  };
};

const runProductionRequest = async <T>(
  stage: ProductionRequestStage,
  requestFactory: () => Promise<T>,
): Promise<T> => {
  try {
    return await requestFactory();
  } catch (error) {
    throw normalizeProductionRequestError(stage, error);
  }
};

export const predictWithBestModel = async (
  selectedBestModel: SelectedBestModel,
  experimentId: number,
  forecastSteps: number,
  options: PredictWithBestModelOptions = {},
): Promise<ModelPredictionResponse> => {
  const modelType = getBackendModelType(selectedBestModel);
  const preparationRequest = {
    experiment_id: experimentId,
    forecast_steps: forecastSteps,
  } satisfies ProductionPreparationRequest;
  const rawPreparation = await runProductionRequest('prepare', async () =>
    await apiClient.post<unknown>(
      `/models/${modelType}/production-preparation/sessions`,
      preparationRequest,
      { timeoutMs: MODEL_API_TIMEOUTS.EXECUTION },
    )
  );
  let preparation = parseProductionPreparationResponse(rawPreparation, forecastSteps);
  const preparationSessionId = preparation.results.session_id;
  const reportProgress = () => options.onPreparationProgress?.({
    completedSteps: preparation.results.completed_step_ids.length,
    totalSteps: preparation.results.total_steps,
    nextStepLabel: preparation.results.next_step?.label ?? null,
    status: preparation.results.session_status,
  });
  reportProgress();

  for (let attempt = 0; preparation.results.session_status !== 'completed'; attempt += 1) {
    if (attempt >= 32 || preparation.results.session_status === 'superseded') {
      throw invalidProductionResponse('prepare', '生产模型准备会话无法继续，请重新开始。', preparation);
    }
    const nextStep = preparation.results.next_step;
    if (!nextStep) {
      throw invalidProductionResponse('prepare', '生产模型准备会话缺少下一步骤，请重试。', preparation);
    }
    const completedBefore = preparation.results.completed_step_ids.length;
    const rawStep = await runProductionRequest('prepare', async () =>
      await apiClient.post<unknown>(
        `/models/${modelType}/production-preparation/sessions/${preparation.results.session_id}/steps/${nextStep.id}/run`,
        undefined,
        { timeoutMs: MODEL_API_TIMEOUTS.EXECUTION },
      )
    );
    preparation = parseProductionPreparationResponse(rawStep, forecastSteps);
    if (preparation.results.session_id !== preparationSessionId) {
      throw invalidProductionResponse('prepare', '生产模型准备会话标识发生变化，请重试。', rawStep);
    }
    if (
      preparation.results.session_status !== 'completed'
      && preparation.results.completed_step_ids.length <= completedBefore
    ) {
      throw invalidProductionResponse('prepare', '生产模型准备步骤未产生进度，请重试。', rawStep);
    }
    reportProgress();
  }

  const preparationToken = preparation.results.preparation_token;
  if (!preparationToken) {
    throw invalidProductionResponse('prepare', '生产模型准备结果缺少有效凭证，请重试。', preparation);
  }
  const predictionRequest = {
    experiment_id: experimentId,
    forecast_steps: forecastSteps,
    preparation_token: preparationToken,
  } satisfies ModelPredictRequest;
  const rawPrediction = await runProductionRequest('predict', async () =>
    await apiClient.post<unknown>(
      `/models/${modelType}/predict`,
      predictionRequest,
      { timeoutMs: MODEL_API_TIMEOUTS.PREDICTION },
    )
  );
  return parseModelPredictionResponse(rawPrediction, forecastSteps);
};
