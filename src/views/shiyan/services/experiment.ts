import { apiClient } from "@/utils/apiClient";
import type { components } from "@/generated/api-schema";
import type { ExperimentState } from "../store/experiment/types";
import { buildInitialState } from "../store/experiment/initialState";
import { STEPS } from "../constants/steps";
import {
  fromExperimentApi,
  toExperimentUpdatePayload,
  type ExperimentApiState,
} from "./experimentAdapter";

type ExperimentCreateRequest = components["schemas"]["ExperimentCreateRequest"];
type ExperimentRetryRequest = components["schemas"]["ExperimentRetryRequest"];
type ExperimentEventRequest = components["schemas"]["ExperimentEventRequest"];

export const createExperimentState = async (): Promise<ExperimentState> => {
  const request = {} satisfies ExperimentCreateRequest;
  const created = await apiClient.post<ExperimentApiState>("/students/me/experiment-runs", request);
  return fromExperimentApi(created);
};

export const retryRejectedExperimentState = async (
  rejectedReportId: number,
): Promise<ExperimentState> => {
  const request = {
    rejected_report_id: rejectedReportId,
  } satisfies ExperimentRetryRequest;
  const created = await apiClient.post<ExperimentApiState>(
    "/students/me/experiment-runs/retry",
    request,
  );
  return fromExperimentApi(created);
};

export const getRetryConflictCurrentExperimentState = (
  error: unknown,
): ExperimentState | null => {
  if (!(error instanceof Error)) return null;

  const requestError = error as Error & {
    status?: number;
    payload?: unknown;
  };
  if (requestError.status !== 409) return null;
  if (!requestError.payload || typeof requestError.payload !== "object") return null;

  const payload = requestError.payload as Record<string, unknown>;
  if (payload.code !== "REJECTED_REPORT_NOT_LATEST") return null;
  if (!payload.current || typeof payload.current !== "object") return null;

  const current = payload.current as ExperimentApiState;
  const isIntegerInRange = (value: unknown, minimum: number, maximum?: number) => (
    typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= minimum
    && (maximum === undefined || value <= maximum)
  );
  const normalizeOptionalQuizFlag = (value: unknown): boolean | null => {
    if (value === undefined || value === null) return false;
    return typeof value === "boolean" ? value : null;
  };
  const quizAboutModelCompleted = normalizeOptionalQuizFlag(
    current.quiz_about_model_completed,
  );
  const quizAboutPlanCompleted = normalizeOptionalQuizFlag(
    current.quiz_about_plan_completed,
  );
  if (
    !isIntegerInRange(current.experiment_id, 1)
    || !isIntegerInRange(current.student_id, 1)
    || !isIntegerInRange(current.state_version, 0)
    // Current writes stop at step 7, while historical completed experiments
    // intentionally retain the legacy report step (8 and above).
    || !isIntegerInRange(current.current_step, 1)
    || !isIntegerInRange(current.highest_completed_step, 0, STEPS.PRODUCTION)
    || !["Not Started", "In Progress", "Completed"].includes(String(current.status))
    || quizAboutModelCompleted === null
    || quizAboutPlanCompleted === null
  ) {
    return null;
  }

  return fromExperimentApi({
    ...current,
    quiz_about_model_completed: quizAboutModelCompleted,
    quiz_about_plan_completed: quizAboutPlanCompleted,
  });
};

const isEmptyActiveExperimentError = (error: unknown): boolean => {
  return (
    error instanceof Error &&
    (error as Error & { status?: number }).status === 404
  );
};

export const getExperimentState = async (): Promise<ExperimentState> => {
  try {
    const existing = await apiClient.get<ExperimentApiState>("/students/me/experiment-runs/active");
    return fromExperimentApi(existing);
  } catch (error) {
    if (isEmptyActiveExperimentError(error)) {
      return buildInitialState();
    }
    throw error;
  }
};

export const updateExperimentState = async (
  experimentId: number,
  updates: Partial<ExperimentState>,
  expectedVersion: number,
): Promise<ExperimentState> => {
  if (!experimentId) {
    throw new Error("Experiment ID is required to update experiment status.");
  }
  const updated = await apiClient.patch<ExperimentApiState>(
    `/experiment-runs/${experimentId}`,
    toExperimentUpdatePayload(updates, expectedVersion),
  );
  return fromExperimentApi(updated);
};

export const recordStepEvent = async (
  experimentId: number,
  stepOrder: number,
  eventType: "STARTED" | "COMPLETED",
): Promise<{ message: string; event_id: number }> => {
  const request = {
    step_order: stepOrder,
    event_type: eventType,
  } satisfies ExperimentEventRequest;
  return await apiClient.post<{ message: string; event_id: number }>(
    `/experiment-runs/${experimentId}/events`,
    request,
  );
};
