import type { components } from "@/generated/api-schema";
import {
  buildInitialPersistedState,
  buildInitialSessionState,
  buildInitialState,
} from "../store/experiment/initialState";
import {
  normalizeBaseModelSelection,
  normalizeEnsembleModelSelection,
} from "../utils/modelCatalog";
import {
  getCompletedProductionPlanError,
  normalizeProductionForecastEvidence,
  normalizeProductionForecastResults,
  normalizeProductionMpsTable,
  normalizeWritableProductionForecastSnapshot,
  normalizeWritableProductionForecastResults,
} from "../utils/productionPlanContract";
import { getPredictionIntervalContractVersion } from "../utils/predictionInterval";
import type {
  AdfStationarityRow,
  ExperimentState,
  PersistedExperimentState,
} from "../store/experiment/types";

type GeneratedExperimentApiState = components["schemas"]["ExperimentStateRecord"];
type ExperimentApiState = Partial<GeneratedExperimentApiState> & {
  [key: string]: unknown;
};

const SERVER_MANAGED_UPDATE_FIELDS = [
  "experiment_id",
  "retry_of_experiment_id",
  "student_id",
  "state_version",
  "status",
  "start_time",
  "last_activity_at",
  "completion_time",
  "quiz_about_model_completed",
  "quiz_about_plan_completed",
  "moving_average_completed",
  "moving_average_metrics_rmse",
  "moving_average_metrics_mae",
  "moving_average_metrics_r2",
  "exponential_smoothing_completed",
  "exponential_smoothing_metrics_rmse",
  "exponential_smoothing_metrics_mae",
  "exponential_smoothing_metrics_r2",
  "arima_completed",
  "arima_p",
  "arima_q",
  "arima_metrics_rmse",
  "arima_metrics_mae",
  "arima_metrics_r2",
  "lstm_completed",
  "lstm_metrics_rmse",
  "lstm_metrics_mae",
  "lstm_metrics_r2",
  "ensemble_weighted_completed",
  "ensemble_weighted_metrics_rmse",
  "ensemble_weighted_metrics_mae",
  "ensemble_weighted_metrics_r2",
  "ensemble_boosting_completed",
  "ensemble_boosting_metrics_rmse",
  "ensemble_boosting_metrics_mae",
  "ensemble_boosting_metrics_r2",
  "ensemble_stacking_completed",
  "ensemble_stacking_metrics_rmse",
  "ensemble_stacking_metrics_mae",
  "ensemble_stacking_metrics_r2",
] as const satisfies ReadonlyArray<keyof PersistedExperimentState>;

type GeneratedExperimentUpdatePayload =
  components["schemas"]["ExperimentUpdateRequest"];
type ExperimentUpdatePayload = Omit<
  GeneratedExperimentUpdatePayload,
  "production_forecast_results"
> & {
  // Rolling deployment compatibility: an older backend can still accept the
  // complete v1 core. Current v2 writes remain covered by the generated type.
  production_forecast_results?: PersistedExperimentState["production_forecast_results"];
};

const normalizeStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === "string");
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isAdfRow = (value: unknown): value is AdfStationarityRow => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const row = value as Record<string, unknown>;
  const criticalValues = row.critical_values;
  if (
    typeof criticalValues !== "object"
    || criticalValues === null
    || Array.isArray(criticalValues)
  ) {
    return false;
  }
  const critical = criticalValues as Record<string, unknown>;
  return Number.isSafeInteger(row.diff_order)
    && Number(row.diff_order) >= 0
    && Number(row.diff_order) <= 2
    && isFiniteNumber(row.statistic)
    && isFiniteNumber(row.p_value)
    && row.p_value >= 0
    && row.p_value <= 1
    && Number.isSafeInteger(row.used_lags)
    && Number(row.used_lags) >= 0
    && Number.isSafeInteger(row.n_obs)
    && Number(row.n_obs) >= 1
    && typeof row.stationary === "boolean"
    && isFiniteNumber(critical["1%"])
    && isFiniteNumber(critical["5%"])
    && isFiniteNumber(critical["10%"]);
};

const normalizeAdfRows = (value: unknown): AdfStationarityRow[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const rows = value.filter(isAdfRow);
  const diffOrders = rows.map((row) => row.diff_order);
  if (rows.length > 3 || new Set(diffOrders).size !== diffOrders.length) {
    return [];
  }
  return rows;
};

export const fromExperimentApi = (state: ExperimentApiState | null | undefined): ExperimentState => {
  const baseState = buildInitialState();
  const basePersistedState = buildInitialPersistedState();
  const baseSessionState = buildInitialSessionState();

  if (!state) {
    return baseState;
  }

  const historicalProductionForecastResults = normalizeProductionForecastResults(
    state.production_forecast_results,
  );
  const writableProductionForecastSnapshot = normalizeWritableProductionForecastSnapshot(
    state.production_forecast_results,
    state.production_forecast_evidence,
  );
  const productionForecastEvidence =
    writableProductionForecastSnapshot?.forecastEvidence ?? null;
  const productionMpsTable = normalizeProductionMpsTable(state.production_mps_table);
  const normalizedState = {
    ...basePersistedState,
    ...baseSessionState,
    ...state,
    selected_base_models: normalizeBaseModelSelection(state.selected_base_models),
    selected_ensemble_models: normalizeEnsembleModelSelection(state.selected_ensemble_models),
    arima_adf_stationarity: normalizeAdfRows(state.arima_adf_stationarity),
    lstm_features: normalizeStringArray(state.lstm_features),
    ensemble_weighted_base_models: normalizeBaseModelSelection(
      state.ensemble_weighted_base_models,
    ),
    ensemble_boosting_base_models: normalizeBaseModelSelection(
      state.ensemble_boosting_base_models,
    ),
    ensemble_stacking_base_models: normalizeBaseModelSelection(
      state.ensemble_stacking_base_models,
    ),
    production_forecast_results: historicalProductionForecastResults,
    production_forecast_evidence: productionForecastEvidence,
    production_mps_table: productionMpsTable,
  } as ExperimentState;
  // Judge completeness against the stored rows, not the render-safe ones.
  // `normalizeProductionMpsTable` drops the whole table when any row fails
  // today's shape check, which is right for rendering and wrong for judging:
  // a legacy row storing service_level as a percentage would otherwise demote
  // a finished experiment to "未完成" even though the server still serves it
  // as complete.
  const productionPlanCompleted = getCompletedProductionPlanError({
    ...normalizedState,
    production_mps_table: state.production_mps_table as ExperimentState["production_mps_table"],
  }, "historical-read") === null;

  // The forecast is kept even when the plan no longer validates. Minimal
  // historical v1 and mixed contracts are blocked where the write happens;
  // complete transition v1 and signed v2 are normalized separately.
  // Discarding the historical rows here only cost
  // the student the record of what was predicted — and silenced the
  // "历史预测记录的区间信息不可用" notice that `PlanParameters` renders for
  // exactly this case, because that notice keys off a non-empty array.
  return {
    ...normalizedState,
    production_plan_completed: productionPlanCompleted,
    production_forecast_results: historicalProductionForecastResults,
    production_forecast_evidence: productionForecastEvidence,
  };
};

export const toExperimentUpdatePayload = (
  updates: Partial<ExperimentState>,
  expectedVersion: number,
): ExperimentUpdatePayload => {
  const payload: Record<string, unknown> = { ...updates, expected_version: expectedVersion };

  if (updates.selected_base_models) payload.selected_base_models = normalizeBaseModelSelection(updates.selected_base_models);
  if (updates.selected_ensemble_models) payload.selected_ensemble_models = normalizeEnsembleModelSelection(updates.selected_ensemble_models);
  if (updates.ensemble_weighted_base_models) payload.ensemble_weighted_base_models = normalizeBaseModelSelection(updates.ensemble_weighted_base_models);
  if (updates.ensemble_boosting_base_models) payload.ensemble_boosting_base_models = normalizeBaseModelSelection(updates.ensemble_boosting_base_models);
  if (updates.ensemble_stacking_base_models) payload.ensemble_stacking_base_models = normalizeBaseModelSelection(updates.ensemble_stacking_base_models);
  if (
    updates.production_forecast_results !== undefined
    && updates.production_forecast_results !== null
  ) {
    const writableForecasts = normalizeWritableProductionForecastResults(
      updates.production_forecast_results,
    );
    if (!writableForecasts) {
      throw new Error("当前生产预测不符合可写契约，请重新生成预测后再保存");
    }
    const writableSnapshot = normalizeWritableProductionForecastSnapshot(
      writableForecasts,
      updates.production_forecast_evidence,
    );
    if (!writableSnapshot) {
      const contractVersion = getPredictionIntervalContractVersion(
        writableForecasts[0] as unknown as Record<string, unknown>,
      );
      if (contractVersion === "v2") {
        throw new Error("生产预测结果与签名凭证必须在同一次更新中保存");
      }
      throw new Error("旧版生产预测不能携带新版签名凭证");
    }
    payload.production_forecast_results = writableSnapshot.predictions;
    if (writableSnapshot.contractVersion === "v2") {
      payload.production_forecast_evidence = writableSnapshot.forecastEvidence;
    } else {
      // `payload` began as a spread of `updates`; remove the v2-only key even
      // when an internal caller represented v1 absence as null.
      delete payload.production_forecast_evidence;
    }
  } else if (updates.production_forecast_results === null) {
    // Clearing the forecast is also used by selection/model reset transitions.
    // The old backend's strict update schema has no evidence field at all,
    // while the new backend clears evidence automatically when forecasts
    // change. Keep this payload compatible with both versions.
    delete payload.production_forecast_evidence;
  } else if (updates.production_forecast_evidence !== undefined) {
    if (updates.production_forecast_evidence === null) {
      payload.production_forecast_evidence = null;
    } else {
      const forecastEvidence = normalizeProductionForecastEvidence(
        updates.production_forecast_evidence,
      );
      if (!forecastEvidence) {
        throw new Error("生产预测签名凭证格式无效");
      }
      payload.production_forecast_evidence = forecastEvidence;
    }
  }

  for (const field of SERVER_MANAGED_UPDATE_FIELDS) {
    delete payload[field];
  }

  return payload as ExperimentUpdatePayload;
};

export type { ExperimentApiState, ExperimentUpdatePayload };
