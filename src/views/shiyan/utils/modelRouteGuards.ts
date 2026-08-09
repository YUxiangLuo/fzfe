import type { ExperimentState } from "../store/experiment/types";
import {
  normalizeBaseModelSelection,
  normalizeEnsembleModelSelection,
} from "./modelCatalog";

type ModelRouteProgressState = Pick<
  ExperimentState,
  | "selected_base_models"
  | "selected_ensemble_models"
  | "moving_average_completed"
  | "exponential_smoothing_completed"
  | "arima_completed"
  | "lstm_completed"
>;

const BASE_MODEL_COMPLETION_KEYS = {
  moving_average: "moving_average_completed",
  exponential_smoothing: "exponential_smoothing_completed",
  arima: "arima_completed",
  lstm: "lstm_completed",
} as const satisfies Record<string, keyof ModelRouteProgressState>;

const BASE_MODEL_ROUTE_PREFIXES = {
  "/model/moving-average": "moving_average",
  "/model/exponential-smoothing": "exponential_smoothing",
  "/model/arima": "arima",
  "/model/lstm": "lstm",
} as const;

const ENSEMBLE_MODEL_ROUTE_PREFIXES = {
  "/model/weighted-ensemble": "weighted_ensemble",
  "/model/boosting-ensemble": "boosting_ensemble",
  "/model/stacking-ensemble": "stacking_ensemble",
} as const;

const STATIC_MODEL_ROUTES = new Set([
  "/model",
  "/model/",
  "/model/scenario",
  "/model/role-intro",
  "/model/window",
  "/model/model-intro",
  "/model/model-select",
  "/model/ensemble-intro",
  "/model/ensemble-select",
]);

const matchesRoutePrefix = (pathname: string, prefix: string): boolean => (
  pathname === prefix || pathname.startsWith(`${prefix}/`)
);

const isKnownModelRoute = (pathname: string): boolean => (
  STATIC_MODEL_ROUTES.has(pathname)
  || [...Object.keys(BASE_MODEL_ROUTE_PREFIXES), ...Object.keys(ENSEMBLE_MODEL_ROUTE_PREFIXES)]
    .some((prefix) => matchesRoutePrefix(pathname, prefix))
);

export const hasCompletedAllSelectedBaseModels = (
  state: ModelRouteProgressState,
): boolean => {
  const selectedModels = normalizeBaseModelSelection(state.selected_base_models);
  if (selectedModels.length < 2) {
    return false;
  }

  return selectedModels.every((modelId) => (
    Boolean(state[BASE_MODEL_COMPLETION_KEYS[modelId]])
  ));
};

/**
 * Protect the ordered learning path inside step 5. The outer route guard only
 * knows whether step 5 itself is unlocked; these checks prevent deep links
 * from bypassing model selection and prerequisite training.
 */
export const getModelSubrouteRedirectPath = (
  pathname: string,
  state: ModelRouteProgressState,
): string | null => {
  if (pathname.startsWith("/model/") && !isKnownModelRoute(pathname)) {
    return "/model/scenario";
  }

  const selectedBaseModels = normalizeBaseModelSelection(state.selected_base_models);
  const selectedEnsembleModels = normalizeEnsembleModelSelection(
    state.selected_ensemble_models,
  );
  const baseSelectionFallback = selectedBaseModels.length >= 2
    ? "/model/model-select"
    : "/model/model-intro";

  if (
    matchesRoutePrefix(pathname, "/model/model-select")
    && selectedBaseModels.length < 2
  ) {
    return "/model/model-intro";
  }

  const requestedBaseModel = Object.entries(BASE_MODEL_ROUTE_PREFIXES)
    .find(([prefix]) => matchesRoutePrefix(pathname, prefix))?.[1];
  if (requestedBaseModel && !selectedBaseModels.includes(requestedBaseModel)) {
    return baseSelectionFallback;
  }

  const requestedEnsembleModel = Object.entries(ENSEMBLE_MODEL_ROUTE_PREFIXES)
    .find(([prefix]) => matchesRoutePrefix(pathname, prefix))?.[1];
  const isEnsembleArea = requestedEnsembleModel !== undefined
    || matchesRoutePrefix(pathname, "/model/ensemble-intro")
    || matchesRoutePrefix(pathname, "/model/ensemble-select");

  if (!isEnsembleArea) {
    return null;
  }

  if (!hasCompletedAllSelectedBaseModels(state)) {
    return baseSelectionFallback;
  }

  if (
    matchesRoutePrefix(pathname, "/model/ensemble-select")
    && selectedEnsembleModels.length === 0
  ) {
    return "/model/ensemble-intro";
  }

  if (
    requestedEnsembleModel
    && !selectedEnsembleModels.includes(requestedEnsembleModel)
  ) {
    return selectedEnsembleModels.length > 0
      ? "/model/ensemble-select"
      : "/model/ensemble-intro";
  }

  return null;
};
