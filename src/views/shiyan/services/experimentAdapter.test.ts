/// <reference types="bun-types" />

import { describe, expect, it } from "bun:test";
import { buildInitialState } from "../store/experiment/initialState";
import {
  fromExperimentApi,
  toExperimentUpdatePayload,
  type ExperimentApiState,
} from "./experimentAdapter";

describe("experimentAdapter", () => {
  it("normalizes API payloads into a safe experiment state", () => {
    const apiState = {
      experiment_id: 7,
      retry_of_experiment_id: 3,
      selected_industry: "electronics",
      selected_base_models: ["lstm", "moving_average", "lstm", "invalid"],
      selected_ensemble_models: ["stacking_ensemble", "ensemble_weighted", "invalid"],
      lstm_features: ["sales", 123, null],
      ensemble_weighted_base_models: ["lstm", "ma", false],
      ensemble_boosting_base_models: ["arima", "exp"],
      ensemble_stacking_base_models: "invalid",
      arima_adf_stationarity: [
        {
          diff_order: 1,
          statistic: -3.84,
          p_value: 0.018,
          used_lags: 2,
          n_obs: 11,
          stationary: true,
          critical_values: { "1%": -3.75, "5%": -2.99, "10%": -2.64 },
        },
        { diff_order: 2 },
      ],
      production_forecast_results: [{
        prediction: 10,
        std_dev: 2,
        upper_error_p99: 5,
        uncertainty_source: "empirical",
        calibration_mean_error: 1.25,
        calibration_count: 8,
        interval_lower: 6,
        interval_upper: 14,
        interval_level: 0.95,
        interval_kind: "empirical_residual_quantile",
        coverage_claim: "none",
      }],
      production_forecast_evidence: "opaque-signed-forecast-evidence",
      production_plan_completed: true,
      production_forecast_periods: 1,
      production_mps_table: [{ period: 1 }, null],
    } as unknown as ExperimentApiState;

    const state = fromExperimentApi(apiState);

    expect(state.experiment_id).toBe(7);
    expect(state.retry_of_experiment_id).toBe(3);
    expect(state.selected_industry).toBe("electronics");
    expect(state.selected_base_models).toEqual(["moving_average", "lstm"]);
    expect(state.selected_ensemble_models).toEqual(["weighted_ensemble", "stacking_ensemble"]);
    expect(state.lstm_features).toEqual(["sales"]);
    expect(state.ensemble_weighted_base_models).toEqual(["moving_average", "lstm"]);
    expect(state.ensemble_boosting_base_models).toEqual(["exponential_smoothing", "arima"]);
    expect(state.ensemble_stacking_base_models).toEqual([]);
    expect(state.arima_adf_stationarity).toHaveLength(1);
    expect(state.arima_adf_stationarity[0]?.diff_order).toBe(1);
    expect(state.arima_adf_stationarity[0]?.used_lags).toBe(2);
    expect(state.arima_adf_stationarity[0]?.n_obs).toBe(11);
    expect(state.production_forecast_results).toEqual([{
      prediction: 10,
      std_dev: 2,
      upper_error_p99: 5,
      uncertainty_source: "empirical",
      calibration_mean_error: 1.25,
      calibration_count: 8,
      interval_lower: 6,
      interval_upper: 14,
      interval_level: 0.95,
      interval_kind: "empirical_residual_quantile",
      coverage_claim: "none",
    }]);
    expect(state.production_forecast_evidence).toBe("opaque-signed-forecast-evidence");
    expect(state.production_mps_table).toEqual([]);
    expect(state.production_plan_completed).toBeFalse();
  });

  it("falls back to initial state for missing or null API payloads", () => {
    const initialState = buildInitialState();

    expect(fromExperimentApi(null)).toEqual(initialState);
    expect(fromExperimentApi(undefined)).toEqual(initialState);
  });

  it("discards persisted forecasts that do not satisfy the production interval contract", () => {
    const state = fromExperimentApi({
      production_forecast_results: [{
        prediction: 10,
        std_dev: 2,
        upper_error_p99: 5,
        uncertainty_source: "empirical",
        calibration_mean_error: 1.25,
        calibration_count: 8,
        interval_lower: 6,
        interval_upper: 14,
        interval_level: 0.95,
        interval_kind: "empirical_residual_quantile",
        coverage_claim: "model_nominal",
      }],
    } as unknown as ExperimentApiState);

    expect(state.production_forecast_results).toBeNull();
    expect(state.production_forecast_evidence).toBeNull();
  });

  it("serializes current forecasts only when their opaque evidence is in the same update", () => {
    const forecast = {
      prediction: 100,
      std_dev: 4,
      upper_error_p99: 10,
      uncertainty_source: "empirical" as const,
      calibration_mean_error: 1,
      calibration_count: 8,
      interval_lower: 90,
      interval_upper: 110,
      interval_level: 0.95 as const,
      interval_kind: "empirical_residual_quantile" as const,
      coverage_claim: "none" as const,
    };

    const payload = toExperimentUpdatePayload({
      production_forecast_results: [forecast],
      production_forecast_evidence: "opaque-evidence-exact-bytes",
    }, 4);

    expect(payload.production_forecast_results).toEqual([forecast]);
    expect(payload.production_forecast_evidence).toBe("opaque-evidence-exact-bytes");
    expect(() => toExperimentUpdatePayload({
      production_forecast_results: [forecast],
    }, 4)).toThrow("同一次更新");
  });

  it("serializes a complete v1 core while omitting the unsupported evidence key", () => {
    const legacyForecast = {
      prediction: 100,
      std_dev: 4,
      upper_error_p99: 10,
      uncertainty_source: "empirical" as const,
      calibration_mean_error: 1,
      calibration_count: 8,
    };

    const payload = toExperimentUpdatePayload({
      production_forecast_results: [legacyForecast],
      production_forecast_evidence: null,
    }, 4);

    expect(payload.production_forecast_results).toEqual([legacyForecast]);
    expect(payload).not.toHaveProperty("production_forecast_evidence");
    expect(() => toExperimentUpdatePayload({
      production_forecast_results: [legacyForecast],
      production_forecast_evidence: "mixed-v2-token",
    }, 4)).toThrow("旧版生产预测不能携带");
  });

  it("clears forecasts without sending the v2-only evidence key to an old backend", () => {
    const payload = toExperimentUpdatePayload({
      production_forecast_results: null,
      production_forecast_evidence: null,
    }, 4);

    expect(payload.production_forecast_results).toBeNull();
    expect(payload).not.toHaveProperty("production_forecast_evidence");
  });

  it("hydrates a completed historical plan whose v1 forecasts contain only prediction and std_dev", () => {
    const state = fromExperimentApi({
      status: "Completed",
      production_plan_completed: true,
      production_forecast_periods: 2,
      production_initial_inventory: 0,
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_forecast_results: [
        { prediction: 100, std_dev: 10, legacy_note: "preserved" },
        { prediction: 110, std_dev: 10 },
      ],
      production_mps_table: [
        {
          period: 1,
          period_label: "期 1",
          demand_forecast: 100,
          safety_stock: 0,
          forecast_quantity: 100,
          planned_production: 100,
          beginning_inventory: 0,
          production_output: 100,
          ending_inventory: 0,
          stockout: 0,
          service_level: 1,
        },
        {
          period: 2,
          period_label: "期 2",
          demand_forecast: 110,
          safety_stock: 17,
          forecast_quantity: 127,
          planned_production: 127,
          beginning_inventory: 0,
          production_output: 100,
          ending_inventory: 0,
          stockout: 10,
          service_level: 1 - (10 / 110),
        },
      ],
      production_capacity_mode: "scenario",
      production_capacity_scenario: "normal",
      production_capacity: 120,
      production_custom_capacity: null,
    } as unknown as ExperimentApiState);

    expect(state.production_plan_completed).toBeTrue();
    expect(state.production_forecast_results).toEqual([
      { prediction: 100, std_dev: 10, legacy_note: "preserved" },
      { prediction: 110, std_dev: 10 },
    ]);
    expect(state.production_forecast_evidence).toBeNull();
    expect(state.production_mps_table).toHaveLength(2);
  });

  it("never serializes minimal historical v1 forecasts into an update", () => {
    expect(() => toExperimentUpdatePayload({
      production_forecast_results: [
        { prediction: 100, std_dev: 10 },
      ],
    }, 7)).toThrow("不符合可写契约");
  });


  // A legacy record was computed before the current MPS formula and row shape
  // existed. The server still serves it as complete (its v1 branch checks only
  // the row count), so demoting it here would tell the student their finished
  // experiment is unfinished — and, before the forecast was kept, would also
  // erase what they had predicted.
  const legacyCompletedPlan = (
    mpsTable: Record<string, unknown>[],
  ) => ({
    status: "Completed",
    production_plan_completed: true,
    production_forecast_periods: 2,
    production_initial_inventory: 0,
    production_target_service_level: 0.95,
    production_safety_stock_z_score: 1.65,
    production_forecast_results: [
      { prediction: 100, std_dev: 10 },
      { prediction: 110, std_dev: 10 },
    ],
    production_mps_table: mpsTable,
    production_capacity_mode: "scenario",
    production_capacity_scenario: "normal",
    production_capacity: 120,
    production_custom_capacity: null,
  }) as unknown as ExperimentApiState;

  const mpsRow = (period: number, overrides: Record<string, unknown> = {}) => ({
    period,
    period_label: `期 ${period}`,
    demand_forecast: period === 1 ? 100 : 110,
    safety_stock: period === 1 ? 0 : 17,
    forecast_quantity: period === 1 ? 100 : 127,
    planned_production: period === 1 ? 100 : 127,
    beginning_inventory: 0,
    production_output: 100,
    ending_inventory: 0,
    stockout: period === 1 ? 0 : 10,
    service_level: period === 1 ? 1 : 1 - 10 / 110,
    ...overrides,
  });

  it("keeps a completed v1 plan complete when its MPS predates the current formula", () => {
    const state = fromExperimentApi(legacyCompletedPlan([
      // An older rule charged safety stock in period 1 as well.
      mpsRow(1, { safety_stock: 17, planned_production: 117 }),
      mpsRow(2),
    ]));

    expect(state.production_plan_completed).toBeTrue();
    expect(state.production_forecast_results).toHaveLength(2);
    expect(state.production_mps_table).toHaveLength(2);
  });

  it("keeps a completed v1 plan complete when its MPS rows predate the row contract", () => {
    const state = fromExperimentApi(legacyCompletedPlan([
      // service_level stored as a percentage, period numbering from zero.
      mpsRow(0, { period_label: "期 0", service_level: 100 }),
      mpsRow(2, { service_level: 90.9 }),
    ]));

    expect(state.production_plan_completed).toBeTrue();
    expect(state.production_forecast_results).toHaveLength(2);
    // Rendering is a separate question: rows that would display as a 10000%
    // service level are still withheld from the table.
    expect(state.production_mps_table).toHaveLength(0);
  });

  it("still demotes a plan whose row count disagrees with the period count", () => {
    const state = fromExperimentApi(legacyCompletedPlan([mpsRow(1)]));

    expect(state.production_plan_completed).toBeFalse();
    expect(state.production_forecast_results).toHaveLength(2);
  });


  // Taken verbatim from experiment 800005 of the pre-upgrade
  // sql/teacher1_presentation_data.sql. In that data the MPS demand series and
  // the forecast series are independent — 1418 vs 1295 in period 1 — so the
  // current `demand = round(forecast[i].prediction)` replay can never hold
  // retroactively. All 149 completed v1 records in that file fail it, which is
  // why the replay is skipped for historical reads.
  it("hydrates a real pre-upgrade v1 record whose MPS demand never matched its forecast", () => {
    const state = fromExperimentApi({
      status: "Completed",
      production_plan_completed: true,
      production_forecast_periods: 6,
      production_initial_inventory: 0,
      production_target_service_level: 0.99,
      production_safety_stock_z_score: 2.33,
      production_capacity_mode: "scenario",
      production_capacity_scenario: "normal",
      production_capacity: 1285,
      production_custom_capacity: null,
      production_forecast_results: [
        { prediction: 1295, std_dev: 65 },
        { prediction: 1366, std_dev: 78 },
        { prediction: 1437, std_dev: 91 },
        { prediction: 1508, std_dev: 104 },
        { prediction: 1579, std_dev: 117 },
        { prediction: 1650, std_dev: 60 },
      ],
      production_mps_table: [
        { period: 1, period_label: "期 1", demand_forecast: 1418, safety_stock: 0, planned_production: 1418, beginning_inventory: 0, production_output: 1418, ending_inventory: 0, stockout: 0, service_level: 1 },
        { period: 2, period_label: "期 2", demand_forecast: 1471, safety_stock: 209, planned_production: 1680, beginning_inventory: 0, production_output: 1285, ending_inventory: 0, stockout: 186, service_level: 0.8736 },
        { period: 3, period_label: "期 3", demand_forecast: 1524, safety_stock: 226, planned_production: 1936, beginning_inventory: 0, production_output: 1285, ending_inventory: 0, stockout: 239, service_level: 0.8432 },
        { period: 4, period_label: "期 4", demand_forecast: 1577, safety_stock: 123, planned_production: 1876, beginning_inventory: 0, production_output: 1285, ending_inventory: 0, stockout: 292, service_level: 0.8149 },
        { period: 5, period_label: "期 5", demand_forecast: 1630, safety_stock: 273, planned_production: 2195, beginning_inventory: 0, production_output: 1285, ending_inventory: 0, stockout: 345, service_level: 0.7883 },
        { period: 6, period_label: "期 6", demand_forecast: 1683, safety_stock: 140, planned_production: 2168, beginning_inventory: 0, production_output: 1285, ending_inventory: 0, stockout: 398, service_level: 0.7635 },
      ],
    } as unknown as ExperimentApiState);

    expect(state.production_plan_completed).toBeTrue();
    expect(state.production_forecast_results).toHaveLength(6);
    // Rows written before the 预测量 (forecast_quantity) column have no
    // render-safe shape under the current contract and are withheld from the
    // table; the record itself still counts as complete.
    expect(state.production_mps_table).toHaveLength(0);
  });

  it("canonicalizes model selections and removes only server-managed fields from update payloads", () => {
    const state = {
      ...buildInitialState(),
      experiment_id: 11,
      retry_of_experiment_id: 10,
      student_id: 42,
      status: "In Progress" as const,
      quiz_about_model_completed: true,
      quiz_about_plan_completed: true,
      selected_base_models: ["ma", "lstm"],
      selected_ensemble_models: ["ensemble_weighted"],
      ensemble_weighted_base_models: ["ma", "exp"],
    };

    const payload = toExperimentUpdatePayload(state, 7);

    expect(payload.selected_base_models).toEqual(["moving_average", "lstm"]);
    expect(payload.selected_ensemble_models).toEqual(["weighted_ensemble"]);
    expect(payload.ensemble_weighted_base_models).toEqual([
      "moving_average",
      "exponential_smoothing",
    ]);
    expect("experiment_id" in payload).toBeFalse();
    expect("retry_of_experiment_id" in payload).toBeFalse();
    expect("student_id" in payload).toBeFalse();
    expect("status" in payload).toBeFalse();
    expect("quiz_about_model_completed" in payload).toBeFalse();
    expect("quiz_about_plan_completed" in payload).toBeFalse();
    expect(payload.expected_version).toBe(7);
  });
});
