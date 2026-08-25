import { apiClient, MODEL_API_TIMEOUTS } from '@/utils/apiClient';
import type { components } from '@/generated/api-schema';

type GeneratedGuidedTrainingSession = components['schemas']['GuidedTrainingSession'];
type GeneratedGuidedTrainingRequest = components['schemas']['ModelTrainRequest'];
type GeneratedGuidedTrainingRequestBase = components['schemas']['ModelTrainRequestBase'];
type GuidedTrainingDraftValue<Value> =
  Value | null | (Value extends number ? '' : never);
export type GuidedTrainingRequestDraft = {
  [Key in keyof GeneratedGuidedTrainingRequestBase]?: GuidedTrainingDraftValue<
    GeneratedGuidedTrainingRequestBase[Key]
  >;
} & {
  experiment_id: number;
  [modelSpecificField: string]: unknown;
};
export type GuidedModelType = GeneratedGuidedTrainingSession['model_type'];
export type GuidedTrainingStatus = GeneratedGuidedTrainingSession['status'];
export type GuidedStepStatus = 'pending' | 'active' | 'completed' | 'failed';

export interface GuidedTrainingStep {
  id: string;
  label: string;
  description: string;
  actionLabel: string;
  status: GuidedStepStatus;
  output?: unknown;
}

export interface GuidedTrainingSession extends Omit<
  GeneratedGuidedTrainingSession,
  'steps' | 'result' | 'error_code' | 'experiment_state_version'
> {
  steps: GuidedTrainingStep[];
  result: {
    status: string;
    results: Record<string, unknown>;
    inferred_feature_types?: unknown;
    experiment_state_patch?: Record<string, unknown>;
  } | null;
  error_code?: GeneratedGuidedTrainingSession['error_code'];
  experiment_state_version?: GeneratedGuidedTrainingSession['experiment_state_version'];
}

const guidedBasePath = (modelType: GuidedModelType) =>
  `/models/${modelType}/guided-training/sessions`;

export const createGuidedTrainingSession = async (
  modelType: GuidedModelType,
  body: GuidedTrainingRequestDraft,
  signal?: AbortSignal,
) => {
  // UI state deliberately represents unselected optional values as null. The
  // generated wire contract represents absence by omission, so compact at the
  // transport boundary instead of broadening the API type throughout the app.
  const request = Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== null && value !== undefined),
  ) as GeneratedGuidedTrainingRequest;
  return apiClient.post<GuidedTrainingSession>(guidedBasePath(modelType), request, {
    // Resuming a completed session can validate/copy model artifacts, so this
    // endpoint is not guaranteed to be metadata-only.
    timeoutMs: MODEL_API_TIMEOUTS.EXECUTION,
    signal,
  });
};

export const discardGuidedTrainingSession = async (
  modelType: GuidedModelType,
  sessionId: string,
) => {
  await apiClient.delete(`${guidedBasePath(modelType)}/${sessionId}`, {
    timeoutMs: MODEL_API_TIMEOUTS.METADATA,
  });
};

export const fetchGuidedTrainingSession = async (
  modelType: GuidedModelType,
  sessionId: string,
) => {
  return apiClient.get<GuidedTrainingSession>(`${guidedBasePath(modelType)}/${sessionId}`, {
    timeoutMs: MODEL_API_TIMEOUTS.METADATA,
  });
};

export const runGuidedTrainingStep = async (
  modelType: GuidedModelType,
  sessionId: string,
  stepId: string,
) => {
  return apiClient.post<GuidedTrainingSession>(
    `${guidedBasePath(modelType)}/${sessionId}/steps/${stepId}/run`,
    {},
    {
      timeoutMs: MODEL_API_TIMEOUTS.EXECUTION,
    },
  );
};
