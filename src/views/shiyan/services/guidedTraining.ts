import { apiClient, MODEL_API_TIMEOUTS } from '@/utils/apiClient';

export type GuidedModelType = 'ma' | 'es' | 'arima' | 'lstm' | 'weighted_avg' | 'stacking' | 'boosting';
export type GuidedTrainingStatus = 'ready' | 'running' | 'failed' | 'completed' | 'superseded';
export type GuidedStepStatus = 'pending' | 'active' | 'completed' | 'failed';

export interface GuidedTrainingStep {
  id: string;
  label: string;
  description: string;
  actionLabel: string;
  status: GuidedStepStatus;
  output?: unknown;
}

export interface GuidedTrainingSession {
  session_id: string;
  experiment_id: number;
  model_type: GuidedModelType;
  status: GuidedTrainingStatus;
  current_step_id: string | null;
  next_step_id: string | null;
  steps: GuidedTrainingStep[];
  step_outputs: Record<string, unknown>;
  result: {
    status: string;
    results: Record<string, any>;
    inferred_feature_types?: unknown;
    experiment_state_patch?: Record<string, unknown>;
  } | null;
  error_message: string | null;
  error_code?: 'GUIDED_SESSION_SUPERSEDED' | null;
  experiment_state_version?: number | null;
}

const guidedBasePath = (modelType: GuidedModelType) =>
  `/models/${modelType}/guided-training/sessions`;

export const createGuidedTrainingSession = async (
  modelType: GuidedModelType,
  body: Record<string, any>,
  signal?: AbortSignal,
) => {
  return apiClient.post<GuidedTrainingSession>(guidedBasePath(modelType), body, {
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
