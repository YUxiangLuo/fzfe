/// <reference types="bun-types" />

import { describe, expect, it, mock } from "bun:test";
import { act, render, renderHook } from "@testing-library/react";
import { createElement, useState } from "react";
import type { ReactNode } from "react";
import { buildInitialState } from "../../store/experiment/initialState";
import type { UpdateStateOptions } from "../../store/experiment/stateSyncController";
import type { ExperimentState } from "../../store/experiment/types";
import {
  ProductionPlanProvider,
  buildInitialProductionPlanState,
  useProductionPlan,
} from "./ProductionPlanContextV2";
import { requireExactPredictionHorizon } from "./utils/predictionHorizon";

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(ProductionPlanProvider, { avgDemand: 100, children });

describe("buildInitialProductionPlanState", () => {
  it("requires an exact prediction horizon without copying or truncating", () => {
    const predictions = [{ prediction: 1 }, { prediction: 2 }];
    expect(requireExactPredictionHorizon(predictions, 2)).toBe(predictions);
    expect(() => requireExactPredictionHorizon(predictions.slice(0, 1), 2))
      .toThrow("预测数据期数不匹配：期望 2 期，实际 1 期");
    expect(() => requireExactPredictionHorizon([...predictions, { prediction: 3 }], 2))
      .toThrow("预测数据期数不匹配：期望 2 期，实际 3 期");
  });

  it("hydrates persisted production forecasts and MPS data", () => {
    const persistedState = {
      ...buildInitialState(),
      selected_best_model: "ensemble_weighted" as const,
      production_plan_completed: true,
      production_forecast_periods: 2,
      production_initial_inventory: 0,
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_forecast_results: [
        {
          prediction: 100,
          std_dev: 4.5,
          upper_error_p99: 11,
          uncertainty_source: "empirical" as const,
          calibration_mean_error: 1.5,
          calibration_count: 8,
          interval_lower: 91,
          interval_upper: 109,
          interval_level: 0.95 as const,
          interval_kind: "empirical_residual_quantile" as const,
          coverage_claim: "none" as const,
        },
        {
          prediction: 108,
          std_dev: 4.5,
          upper_error_p99: 11,
          uncertainty_source: "empirical" as const,
          calibration_mean_error: 1.5,
          calibration_count: 8,
          interval_lower: 99,
          interval_upper: 117,
          interval_level: 0.95 as const,
          interval_kind: "empirical_residual_quantile" as const,
          coverage_claim: "none" as const,
        },
      ],
      production_forecast_evidence: "persisted-signed-evidence",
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
          demand_forecast: 108,
          safety_stock: 7,
          forecast_quantity: 115,
          planned_production: 115,
          beginning_inventory: 0,
          production_output: 100,
          ending_inventory: 0,
          stockout: 8,
          service_level: 1 - (8 / 108),
        },
      ],
      production_capacity_mode: "custom" as const,
      production_capacity_scenario: "abundant" as const,
      production_capacity: 280,
      production_custom_capacity: 280,
    };

    const state = buildInitialProductionPlanState({
      initialModel: "ma",
      avgDemand: 120,
      persistedState,
    });

    expect(state.currentStep).toBe(5);
    expect(state.completedSteps).toEqual([1, 2, 3, 4, 5]);
    expect(state.selectedBestModel).toBe("ma");
    expect(state.forecastPeriods).toBe(2);
    expect(state.initialInventory).toBe(0);
    expect(state.targetServiceLevel).toBe(0.95);
    expect(state.safetyStockZScore).toBe(1.65);
    expect(state.predictions).toEqual([{
      prediction: 100,
      std_dev: 4.5,
      upper_error_p99: 11,
      uncertainty_source: "empirical",
      calibration_mean_error: 1.5,
      calibration_count: 8,
      interval_lower: 91,
      interval_upper: 109,
      interval_level: 0.95,
      interval_kind: "empirical_residual_quantile",
      coverage_claim: "none",
    }, {
      prediction: 108,
      std_dev: 4.5,
      upper_error_p99: 11,
      uncertainty_source: "empirical",
      calibration_mean_error: 1.5,
      calibration_count: 8,
      interval_lower: 99,
      interval_upper: 117,
      interval_level: 0.95,
      interval_kind: "empirical_residual_quantile",
      coverage_claim: "none",
    }]);
    expect(state.forecastEvidence).toBe("persisted-signed-evidence");
    expect(state.period1Data.demandForecast).toBe(100);
    expect(state.period2Data.safetyStock).toBe(7);
    expect(state.fullMPSTable).toHaveLength(2);
    expect(state.isFullPlanGenerated).toBe(true);
    expect(state.capacityMode).toBe("custom");
    expect(state.capacityScenario).toBe("abundant");
    expect(state.productionCapacity).toBe(280);
    expect(state.customCapacity).toBe(280);
    expect(state.hasSavedToGlobal).toBe(true);
  });

  it("hydrates a completed historical plan with minimal v1 forecast rows", () => {
    const state = buildInitialProductionPlanState({
      persistedState: {
        ...buildInitialState(),
        status: "Completed",
        production_plan_completed: true,
        production_forecast_periods: 2,
        production_initial_inventory: 0,
        production_target_service_level: 0.95,
        production_safety_stock_z_score: 1.65,
        production_forecast_results: [
          { prediction: 100, std_dev: 10 },
          { prediction: 110, std_dev: 10, legacy_note: "old sql" },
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
      },
    });

    expect(state.predictions).toEqual([
      { prediction: 100, std_dev: 10 },
      { prediction: 110, std_dev: 10, legacy_note: "old sql" },
    ]);
    expect(state.forecastEvidence).toBeNull();
    expect(state.completedSteps).toEqual([1, 2, 3, 4, 5]);
    expect(state.isFullPlanGenerated).toBeTrue();
    expect(state.hasSavedToGlobal).toBeTrue();
  });

  it("falls back to defaults when no persisted production data exists", () => {
    const state = buildInitialProductionPlanState({
      initialModel: "lstm",
      avgDemand: 100,
    });

    expect(state.currentStep).toBe(1);
    expect(state.completedSteps).toEqual([]);
    expect(state.selectedBestModel).toBe("lstm");
    expect(state.forecastPeriods).toBe(6);
    expect(state.predictions).toBeNull();
    expect(state.forecastEvidence).toBeNull();
    expect(state.fullMPSTable).toEqual([]);
    expect(state.isFullPlanGenerated).toBe(false);
    expect(state.productionCapacity).toBeNull();
    expect(state.targetServiceLevel).toBeNull();
    expect(state.safetyStockZScore).toBeNull();
    expect(state.hasSavedToGlobal).toBe(false);
  });

  it("ignores persisted custom capacity when the saved mode is not custom", () => {
    const state = buildInitialProductionPlanState({
      avgDemand: 100,
      persistedState: {
        ...buildInitialState(),
        production_capacity_mode: "scenario",
        production_target_service_level: 0.90,
        production_safety_stock_z_score: 1.28,
        production_capacity: 180,
        production_custom_capacity: 260,
      },
    });

    expect(state.capacityMode).toBe("scenario");
    expect(state.productionCapacity).toBe(180);
    expect(state.customCapacity).toBeNull();
  });

  it("requires a capacity scenario before generating a full MPS", () => {
    const { result } = renderHook(() => useProductionPlan(), { wrapper });

    expect(() => result.current.generateFullMPS([
      {
        prediction: 100,
        std_dev: 10,
        upper_error_p99: 20,
        uncertainty_source: "empirical",
        calibration_mean_error: 1,
        calibration_count: 8,
        interval_lower: 80,
        interval_upper: 120,
        interval_level: 0.95,
        interval_kind: "empirical_residual_quantile",
        coverage_claim: "none",
      },
      {
        prediction: 120,
        std_dev: 10,
        upper_error_p99: 20,
        uncertainty_source: "empirical",
        calibration_mean_error: 1,
        calibration_count: 8,
        interval_lower: 100,
        interval_upper: 140,
        interval_level: 0.95,
        interval_kind: "empirical_residual_quantile",
        coverage_claim: "none",
      },
    ])).toThrow("请先选择月产能模式");
  });

  it("discards minimal v1 cached forecasts when they are not part of a completed plan", () => {
    const state = buildInitialProductionPlanState({
      persistedState: {
        ...buildInitialState(),
        production_forecast_results: [
          { prediction: 108, std_dev: 4.5 },
        ] as never,
      },
    });

    expect(state.predictions).toBeNull();
  });

  it("keeps a complete v1 cached draft without manufacturing evidence", () => {
    const forecasts = [100, 110].map((prediction) => ({
      prediction,
      std_dev: 4.5,
      upper_error_p99: 11,
      uncertainty_source: "empirical" as const,
      calibration_mean_error: 1.5,
      calibration_count: 8,
    }));
    const state = buildInitialProductionPlanState({
      persistedState: {
        ...buildInitialState(),
        production_forecast_results: forecasts,
      },
    });

    expect(state.predictions).toEqual(forecasts);
    expect(state.forecastEvidence).toBeNull();
  });

  it("rejects a malformed persisted plan even when its service-level pair is canonical", () => {
    const state = buildInitialProductionPlanState({
      persistedState: {
        ...buildInitialState(),
        production_plan_completed: true,
        production_target_service_level: 0.95,
        production_safety_stock_z_score: 1.65,
        production_capacity: 200,
        production_mps_table: [{ period: 1 } as never],
      },
    });

    expect(state.targetServiceLevel).toBe(0.95);
    expect(state.safetyStockZScore).toBe(1.65);
    expect(state.productionCapacity).toBe(200);
    expect(state.fullMPSTable).toEqual([]);
    expect(state.completedSteps).toEqual([]);
    expect(state.hasSavedToGlobal).toBe(false);
  });

  it("passes fresh evidence explicitly when saving immediately after a prediction", async () => {
    const predictions = [
      {
        prediction: 100,
        std_dev: 10,
        upper_error_p99: 24,
        uncertainty_source: "empirical" as const,
        calibration_mean_error: 1,
        calibration_count: 8,
        interval_lower: 80,
        interval_upper: 120,
        interval_level: 0.95 as const,
        interval_kind: "empirical_residual_quantile" as const,
        coverage_claim: "none" as const,
      },
      {
        prediction: 110,
        std_dev: 10,
        upper_error_p99: 24,
        uncertainty_source: "empirical" as const,
        calibration_mean_error: 1,
        calibration_count: 8,
        interval_lower: 90,
        interval_upper: 130,
        interval_level: 0.95 as const,
        interval_kind: "empirical_residual_quantile" as const,
        coverage_claim: "none" as const,
      },
    ];
    const mpsTable = [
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
    ];
    const persistedState = {
      ...buildInitialState(),
      production_forecast_periods: 2,
      production_initial_inventory: 0,
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_capacity_mode: "scenario" as const,
      production_capacity_scenario: "normal" as const,
      production_capacity: 114,
    };
    const persistedWrapper = ({ children }: { children: ReactNode }) =>
      createElement(ProductionPlanProvider, {
        avgDemand: 100,
        persistedState,
        children,
      });
    const updateState = mock(async (
      _updates: Partial<ExperimentState>,
      _options?: UpdateStateOptions,
    ) => {});
    const { result } = renderHook(() => useProductionPlan(), {
      wrapper: persistedWrapper,
    });

    await act(async () => {
      result.current.savePredictions(predictions, "fresh-signed-evidence");
      await result.current.saveMPSDataToGlobal(
        updateState,
        mpsTable,
        predictions,
        "fresh-signed-evidence",
      );
    });

    expect(updateState).toHaveBeenCalledTimes(1);
    expect(updateState.mock.calls[0]?.[0]).toMatchObject({
      production_plan_completed: true,
      production_forecast_results: predictions,
      production_forecast_evidence: "fresh-signed-evidence",
    });
    expect(updateState.mock.calls[0]?.[1]).toMatchObject({
      forceSync: true,
      throwOnSyncError: true,
      includeUnchangedFields: [
        "production_forecast_results",
        "production_forecast_evidence",
      ],
    });
  });

  it("saves a complete v1 snapshot without sending the evidence field", async () => {
    const predictions = [100, 110].map((prediction) => ({
      prediction,
      std_dev: 10,
      upper_error_p99: 24,
      uncertainty_source: "empirical" as const,
      calibration_mean_error: 1,
      calibration_count: 8,
    }));
    const mpsTable = [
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
    ];
    const persistedWrapper = ({ children }: { children: ReactNode }) =>
      createElement(ProductionPlanProvider, {
        avgDemand: 100,
        persistedState: {
          ...buildInitialState(),
          production_forecast_periods: 2,
          production_initial_inventory: 0,
          production_target_service_level: 0.95,
          production_safety_stock_z_score: 1.65,
          production_capacity_mode: "scenario",
          production_capacity_scenario: "normal",
          production_capacity: 114,
        },
        children,
      });
    const updateState = mock(async (
      _updates: Partial<ExperimentState>,
      _options?: UpdateStateOptions,
    ) => {});
    const { result } = renderHook(() => useProductionPlan(), {
      wrapper: persistedWrapper,
    });

    await act(async () => {
      result.current.savePredictions(predictions);
      await result.current.saveMPSDataToGlobal(
        updateState,
        mpsTable,
        predictions,
        null,
      );
    });

    const update = updateState.mock.calls[0]?.[0];
    expect(update).toMatchObject({
      production_plan_completed: true,
      production_forecast_results: predictions,
    });
    expect(update).not.toHaveProperty("production_forecast_evidence");
    expect(updateState.mock.calls[0]?.[1]).toMatchObject({
      includeUnchangedFields: ["production_forecast_results"],
    });
  });

  it("derives Z from the selected service level, clears capacity, and locks both after step 1", () => {
    const { result } = renderHook(() => useProductionPlan(), { wrapper });

    act(() => result.current.selectServiceLevel(0.90));
    expect(result.current.state.safetyStockZScore).toBe(1.28);
    act(() => result.current.updateCapacity({ scenario: "normal", capacity: 150 }));
    expect(result.current.state.productionCapacity).toBe(150);

    act(() => result.current.selectServiceLevel(0.99));
    expect(result.current.state.targetServiceLevel).toBe(0.99);
    expect(result.current.state.safetyStockZScore).toBe(2.33);
    expect(result.current.state.productionCapacity).toBeNull();

    act(() => result.current.completeCurrentStep());
    act(() => result.current.selectServiceLevel(0.95));
    act(() => result.current.updateCapacity({ scenario: "tight", capacity: 90 }));
    expect(result.current.state.targetServiceLevel).toBe(0.99);
    expect(result.current.state.safetyStockZScore).toBe(2.33);
    expect(result.current.state.productionCapacity).toBeNull();
  });

  it("rejects blank forecast evidence without replacing the last valid prediction", () => {
    const { result } = renderHook(() => useProductionPlan(), { wrapper });
    const validPrediction = {
      prediction: 100,
      std_dev: 10,
      upper_error_p99: 24,
      uncertainty_source: "empirical" as const,
      calibration_mean_error: 1,
      calibration_count: 8,
      interval_lower: 80,
      interval_upper: 120,
      interval_level: 0.95 as const,
      interval_kind: "empirical_residual_quantile" as const,
      coverage_claim: "none" as const,
    };

    act(() => result.current.savePredictions([validPrediction], "valid-evidence"));
    expect(() => result.current.savePredictions([
      { ...validPrediction, prediction: 999 },
    ], "   ")).toThrow("预测结果缺少有效签名凭证");
    expect(result.current.state.predictions).toEqual([validPrediction]);
    expect(result.current.state.forecastEvidence).toBe("valid-evidence");
  });

  it("keeps custom capacity canonical and clears it when switching back to a scenario", () => {
    const { result } = renderHook(() => useProductionPlan(), { wrapper });

    act(() => result.current.updateCapacity({
      mode: "custom",
      customValue: 175,
    }));
    expect(result.current.state.capacityMode).toBe("custom");
    expect(result.current.state.productionCapacity).toBe(175);
    expect(result.current.state.customCapacity).toBe(175);

    act(() => result.current.updateCapacity({
      mode: "scenario",
      scenario: "tight",
      calculatedValue: 90,
    }));
    expect(result.current.state.capacityMode).toBe("scenario");
    expect(result.current.state.capacityScenario).toBe("tight");
    expect(result.current.state.productionCapacity).toBe(90);
    expect(result.current.state.customCapacity).toBeNull();
  });

  it("records a failed authoritative save and permits a clean retry", async () => {
    const predictions = [
      {
        prediction: 100,
        std_dev: 10,
        upper_error_p99: 24,
        uncertainty_source: "empirical" as const,
        calibration_mean_error: 1,
        calibration_count: 8,
        interval_lower: 80,
        interval_upper: 120,
        interval_level: 0.95 as const,
        interval_kind: "empirical_residual_quantile" as const,
        coverage_claim: "none" as const,
      },
      {
        prediction: 110,
        std_dev: 10,
        upper_error_p99: 24,
        uncertainty_source: "empirical" as const,
        calibration_mean_error: 1,
        calibration_count: 8,
        interval_lower: 90,
        interval_upper: 130,
        interval_level: 0.95 as const,
        interval_kind: "empirical_residual_quantile" as const,
        coverage_claim: "none" as const,
      },
    ];
    const mpsTable = [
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
    ];
    const persistedWrapper = ({ children }: { children: ReactNode }) =>
      createElement(ProductionPlanProvider, {
        avgDemand: 100,
        persistedState: {
          ...buildInitialState(),
          production_forecast_periods: 2,
          production_initial_inventory: 0,
          production_target_service_level: 0.95,
          production_safety_stock_z_score: 1.65,
          production_capacity_mode: "scenario",
          production_capacity_scenario: "normal",
          production_capacity: 114,
        },
        children,
      });
    const updateState = mock(async (): Promise<void> => {
      throw new Error("版本冲突");
    });
    const originalConsoleError = console.error;
    console.error = mock(() => {}) as unknown as typeof console.error;
    try {
      const { result } = renderHook(() => useProductionPlan(), { wrapper: persistedWrapper });

      await act(async () => {
        await expect(result.current.saveMPSDataToGlobal(
          updateState,
          mpsTable,
          predictions,
          "fresh-signed-evidence",
        )).rejects.toThrow("版本冲突");
      });

      expect(result.current.state.isSaving).toBeFalse();
      expect(result.current.state.hasSavedToGlobal).toBeFalse();
      expect(result.current.state.savingError).toContain("保存失败: 版本冲突");

      updateState.mockResolvedValueOnce(undefined);
      await act(async () => {
        await result.current.saveMPSDataToGlobal(
          updateState,
          mpsTable,
          predictions,
          "fresh-signed-evidence",
        );
      });
      expect(result.current.state.hasSavedToGlobal).toBeTrue();
      expect(result.current.state.savingError).toBeNull();
    } finally {
      console.error = originalConsoleError;
    }
  });

  it("remounts the real provider and child state only when experiment/model lineage changes", async () => {
    const persistedState = {
      ...buildInitialState(),
      experiment_id: 41,
      selected_best_model: "ma" as const,
      state_version: 1,
      production_forecast_periods: 2,
      production_initial_inventory: 0,
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_capacity_mode: "custom" as const,
      production_capacity_scenario: "abundant" as const,
      production_capacity: 200,
      production_custom_capacity: 200,
    };
    const predictions = [100, 110].map((prediction) => ({
      prediction,
      std_dev: 10,
      upper_error_p99: 24,
      uncertainty_source: "empirical" as const,
      calibration_mean_error: 1,
      calibration_count: 8,
      interval_lower: prediction - 20,
      interval_upper: prediction + 20,
      interval_level: 0.95 as const,
      interval_kind: "empirical_residual_quantile" as const,
      coverage_claim: "none" as const,
    }));
    const context = { current: null as ReturnType<typeof useProductionPlan> | null };
    let setChildValue: ((value: string) => void) | null = null;

    const Observer = () => {
      context.current = useProductionPlan();
      const [childValue, setValue] = useState("clean");
      setChildValue = setValue;
      return createElement("span", { "data-testid": "child-state" }, childValue);
    };
    const Harness = ({
      model,
      persisted,
    }: {
      model: "ma" | "arima";
      persisted: Partial<ExperimentState>;
    }) => createElement(ProductionPlanProvider, {
      initialModel: model,
      avgDemand: 100,
      persistedState: persisted,
      children: createElement(Observer),
    });

    const view = render(createElement(Harness, { model: "ma", persisted: persistedState }));
    act(() => {
      context.current!.savePredictions(predictions, "old-model-evidence");
      context.current!.fillPeriod1Data({
        demandForecast: 100,
        safetyStock: 0,
        plannedProduction: 100,
        beginningInventory: 0,
        productionOutput: 100,
        endingInventory: 0,
        stockout: 0,
        serviceLevel: 1,
      });
      context.current!.updatePeriod2Data({
        demandForecast: 110,
        safetyStock: 17,
        plannedProduction: 127,
        beginningInventory: 0,
        productionOutput: 100,
        endingInventory: 0,
        stockout: 10,
        serviceLevel: 1 - (10 / 110),
      });
      for (let step = 0; step < 5; step += 1) {
        context.current!.completeCurrentStep();
      }
      context.current!.hideCompletePlanTeaching();
      setChildValue!("dirty");
    });
    expect(() => context.current!.generateFullMPS([
      ...predictions,
      { ...predictions[1]!, prediction: 120, interval_lower: 100, interval_upper: 140 },
    ])).toThrow("预测数据期数不匹配：期望 2 期，实际 3 期");
    expect(context.current!.state.predictions).toEqual(predictions);
    expect(context.current!.state.forecastEvidence).toBe("old-model-evidence");

    act(() => {
      context.current!.generateFullMPS(predictions);
    });
    expect(context.current!.state.completedSteps).toEqual([1, 2, 3, 4, 5]);
    expect(context.current!.state.fullMPSTable).toHaveLength(2);
    expect(context.current!.state.predictions).toEqual(predictions);
    expect(context.current!.state.forecastEvidence).toBe("old-model-evidence");
    expect(view.getByTestId("child-state").textContent).toBe("dirty");

    // A normal Zustand/server acknowledgement replaces the persistedState
    // object. It must not reset teaching state while lineage is unchanged.
    view.rerender(createElement(Harness, {
      model: "ma",
      persisted: {
        ...persistedState,
        state_version: 2,
        production_forecast_results: null,
      },
    }));
    expect(context.current!.state.completedSteps).toEqual([1, 2, 3, 4, 5]);
    expect(context.current!.state.fullMPSTable).toHaveLength(2);
    expect(view.getByTestId("child-state").textContent).toBe("dirty");

    let resolveSave: (() => void) | null = null;
    const delayedUpdate = mock((
      _updates: Partial<ExperimentState>,
      _options?: UpdateStateOptions,
    ) => new Promise<void>((resolve) => {
      resolveSave = resolve;
    }));
    let oldSave: Promise<void> | null = null;
    await act(async () => {
      oldSave = context.current!.saveMPSDataToGlobal(delayedUpdate);
      await Promise.resolve();
    });
    expect(context.current!.state.isSaving).toBeTrue();

    view.rerender(createElement(Harness, {
      model: "arima",
      persisted: {
        ...persistedState,
        selected_best_model: "arima",
        state_version: 3,
        production_forecast_results: predictions,
        production_forecast_evidence: "old-model-evidence",
      },
    }));

    expect(context.current!.state.selectedBestModel).toBe("arima");
    expect(context.current!.state.currentStep).toBe(1);
    expect(context.current!.state.completedSteps).toEqual([]);
    expect(context.current!.state.predictions).toBeNull();
    expect(context.current!.state.forecastEvidence).toBeNull();
    expect(context.current!.state.period1Data.demandForecast).toBeNull();
    expect(context.current!.state.period2Data.demandForecast).toBeNull();
    expect(context.current!.state.fullMPSTable).toEqual([]);
    expect(context.current!.state.isFullPlanGenerated).toBeFalse();
    expect(context.current!.state.isCompletePlanTeachingHidden).toBeFalse();
    expect(context.current!.state.targetServiceLevel).toBeNull();
    expect(context.current!.state.productionCapacity).toBeNull();
    expect(context.current!.state.customCapacity).toBeNull();
    expect(context.current!.state.isSaving).toBeFalse();
    expect(context.current!.state.savingError).toBeNull();
    expect(context.current!.state.hasSavedToGlobal).toBeFalse();
    expect(view.getByTestId("child-state").textContent).toBe("clean");

    await act(async () => {
      resolveSave!();
      await oldSave!;
    });
    expect(context.current!.state.selectedBestModel).toBe("arima");
    expect(context.current!.state.hasSavedToGlobal).toBeFalse();
    expect(context.current!.state.isSaving).toBeFalse();
  });

  it("hydrates a completed plan that already belongs to the new model lineage", () => {
    const completedArimaPlan = {
      ...buildInitialState(),
      experiment_id: 41,
      selected_best_model: "arima" as const,
      status: "In Progress" as const,
      production_plan_completed: true,
      production_forecast_periods: 2,
      production_initial_inventory: 0,
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_forecast_results: [
        {
          prediction: 201,
          std_dev: 12,
          upper_error_p99: 28,
          uncertainty_source: "empirical" as const,
          calibration_mean_error: 2,
          calibration_count: 9,
          interval_lower: 181,
          interval_upper: 221,
          interval_level: 0.95 as const,
          interval_kind: "empirical_residual_quantile" as const,
          coverage_claim: "none" as const,
        },
        {
          prediction: 211,
          std_dev: 12,
          upper_error_p99: 28,
          uncertainty_source: "empirical" as const,
          calibration_mean_error: 2,
          calibration_count: 9,
          interval_lower: 191,
          interval_upper: 231,
          interval_level: 0.95 as const,
          interval_kind: "empirical_residual_quantile" as const,
          coverage_claim: "none" as const,
        },
      ],
      production_forecast_evidence: "arima-completed-evidence",
      production_mps_table: [
        {
          period: 1,
          period_label: "期 1",
          demand_forecast: 201,
          safety_stock: 0,
          forecast_quantity: 201,
          planned_production: 201,
          beginning_inventory: 0,
          production_output: 201,
          ending_inventory: 0,
          stockout: 0,
          service_level: 1,
        },
        {
          period: 2,
          period_label: "期 2",
          demand_forecast: 211,
          safety_stock: 20,
          forecast_quantity: 231,
          planned_production: 231,
          beginning_inventory: 0,
          production_output: 201,
          ending_inventory: 0,
          stockout: 10,
          service_level: 1 - (10 / 211),
        },
      ],
      production_capacity_mode: "custom" as const,
      production_capacity_scenario: "abundant" as const,
      production_capacity: 280,
      production_custom_capacity: 280,
    };
    const context = { current: null as ReturnType<typeof useProductionPlan> | null };
    const Observer = () => {
      context.current = useProductionPlan();
      return null;
    };
    const Harness = ({
      model,
      persisted,
    }: {
      model: "ma" | "arima";
      persisted: Partial<ExperimentState>;
    }) => createElement(ProductionPlanProvider, {
      initialModel: model,
      avgDemand: 100,
      persistedState: persisted,
      children: createElement(Observer),
    });

    const view = render(createElement(Harness, {
      model: "ma",
      persisted: {
        ...buildInitialState(),
        experiment_id: 41,
        selected_best_model: "ma",
      },
    }));

    view.rerender(createElement(Harness, {
      model: "arima",
      persisted: completedArimaPlan,
    }));

    expect(context.current!.state.selectedBestModel).toBe("arima");
    expect(context.current!.state.currentStep).toBe(5);
    expect(context.current!.state.completedSteps).toEqual([1, 2, 3, 4, 5]);
    expect(context.current!.state.predictions).toEqual(completedArimaPlan.production_forecast_results);
    expect(context.current!.state.forecastEvidence).toBe("arima-completed-evidence");
    expect(context.current!.state.fullMPSTable).toHaveLength(2);
    expect(context.current!.state.isFullPlanGenerated).toBeTrue();
    expect(context.current!.state.hasSavedToGlobal).toBeTrue();
  });

  it("resetAll restores the configured model and average demand while clearing progress", () => {
    const configuredWrapper = ({ children }: { children: ReactNode }) =>
      createElement(ProductionPlanProvider, {
        initialModel: "arima",
        avgDemand: 321,
        children,
      });
    const { result } = renderHook(() => useProductionPlan(), { wrapper: configuredWrapper });

    act(() => {
      result.current.updateParameters({ forecastPeriods: 12, initialInventory: 50 });
      result.current.completeCurrentStep();
      result.current.hideCompletePlanTeaching();
    });
    expect(result.current.state.completedSteps).toEqual([1]);

    act(() => result.current.resetAll());
    expect(result.current.state.selectedBestModel).toBe("arima");
    expect(result.current.state.avgDemand).toBe(321);
    expect(result.current.state.currentStep).toBe(1);
    expect(result.current.state.completedSteps).toEqual([]);
    expect(result.current.state.isCompletePlanTeachingHidden).toBeFalse();
  });
});
