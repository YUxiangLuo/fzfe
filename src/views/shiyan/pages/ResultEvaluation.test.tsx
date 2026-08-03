/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from "path";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

mock.restore();

const r = (p: string) => resolve(import.meta.dir, p);

const apiGet = mock(async () => ({ models: {} }));
const handleBestModelChange = mock(async () => {});
const recordStepEvent = mock(async () => {});
const useStepStartRecorder = mock(() => {});

mock.module(r("../../../utils/apiClient.ts"), () => ({
  apiClient: { get: apiGet },
}));

let experimentValue = {
  state: {
    experiment_id: null as number | null,
    current_step: 7,
    highest_completed_step: 6,
    data_window_train_start_index: 0,
    data_window_train_end_index: 1,
    data_window_evaluate_start_index: 2,
    data_window_evaluate_end_index: 3,
    selected_best_model: "ma" as "ma" | null,
    quiz_about_model_completed: true,
    moving_average_completed: true,
    moving_average_metrics_rmse: 12 as number | null,
    moving_average_metrics_mae: 8 as number | null,
    moving_average_metrics_r2: 0.8 as number | null,
    exponential_smoothing_completed: false,
    exponential_smoothing_metrics_rmse: null,
    exponential_smoothing_metrics_mae: null,
    exponential_smoothing_metrics_r2: null,
    arima_completed: false,
    arima_metrics_rmse: null,
    arima_metrics_mae: null,
    arima_metrics_r2: null,
    lstm_completed: false,
    lstm_metrics_rmse: null,
    lstm_metrics_mae: null,
    lstm_metrics_r2: null,
    ensemble_weighted_completed: false,
    ensemble_weighted_metrics_rmse: null,
    ensemble_weighted_metrics_mae: null,
    ensemble_weighted_metrics_r2: null,
    ensemble_boosting_completed: false,
    ensemble_boosting_metrics_rmse: null,
    ensemble_boosting_metrics_mae: null,
    ensemble_boosting_metrics_r2: null,
    ensemble_stacking_completed: false,
    ensemble_stacking_metrics_rmse: null,
    ensemble_stacking_metrics_mae: null,
    ensemble_stacking_metrics_r2: null,
  },
  ui: {
    isSubmitting: false,
  },
  productSalesData: {
    meta: {
      industry: "test",
      company: "test",
      product: "test",
      name: "test",
      description: "test",
      unit: "件",
    },
    monthlySales: [
      { month: "2024-01", sales: 10 },
      { month: "2024-02", sales: 20 },
      { month: "2024-03", sales: 30 },
      { month: "2024-04", sales: 40 },
    ],
  },
  handleBestModelChange,
  recordStepEvent,
};

mock.module(r("../contexts/ExperimentContext.zustand.tsx"), () => ({
  useExperiment: () => experimentValue,
}));

mock.module(r("../hooks/useStepStartRecorder.ts"), () => ({
  useStepStartRecorder,
}));

const LocationDisplay = () => {
  const location = useLocation();
  return <div data-testid="location-display">{location.pathname}</div>;
};

describe("ResultEvaluation", () => {
  beforeEach(() => {
    handleBestModelChange.mockReset();
    handleBestModelChange.mockResolvedValue(undefined);
    recordStepEvent.mockReset();
    useStepStartRecorder.mockReset();
    apiGet.mockReset();
    apiGet.mockResolvedValue({ models: {} });
    experimentValue = {
      ...experimentValue,
      state: {
        ...experimentValue.state,
        current_step: 7,
        highest_completed_step: 6,
        selected_best_model: "ma",
        quiz_about_model_completed: true,
      },
      ui: {
        isSubmitting: false,
      },
    };
  });

  it("enters the model quiz checkpoint even when the model quiz is already completed", async () => {
    const { default: ResultEvaluation } = await import("./ResultEvaluation");
    const view = render(
      <MemoryRouter initialEntries={["/evaluation"]}>
        <Routes>
          <Route
            path="/evaluation"
            element={
              <>
                <ResultEvaluation />
                <LocationDisplay />
              </>
            }
          />
          <Route path="*" element={<LocationDisplay />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(view.getByRole("note").textContent).toContain("不是模型选定后仍未使用的独立最终测试集结论");
    expect(view.getByText("外层选择评估准则")).toBeTruthy();
    expect(view.getByText(/R² 可能为负或非常不稳定/)).toBeTruthy();
    expect(view.queryByText(/以确保模型对数据的拟合程度更好/)).toBeNull();
    expect(
      (view.getByRole("region", {
        name: "同一外层区间的简单基线表",
      }) as HTMLElement).tabIndex,
    ).toBe(0);
    expect(
      (view.getByRole("region", {
        name: "外层选择评估结果对比表",
      }) as HTMLElement).tabIndex,
    ).toBe(0);

    await waitFor(() => {
      expect((view.getByRole("button", { name: "下一步" }) as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(view.getByRole("button", { name: "下一步" }));

    await waitFor(() => {
      expect(view.getByTestId("location-display").textContent).toBe("/quiz");
    });
    expect(handleBestModelChange).not.toHaveBeenCalled();
  });

  it("does not claim that completed models lost to a baseline when no model metric exists", async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...experimentValue.state,
        selected_best_model: null,
        moving_average_completed: false,
        moving_average_metrics_rmse: null,
        moving_average_metrics_mae: null,
        moving_average_metrics_r2: null,
      },
    };
    const { default: ResultEvaluation } = await import("./ResultEvaluation");
    const view = render(
      <MemoryRouter>
        <ResultEvaluation />
      </MemoryRouter>,
    );

    expect(view.getByRole("status").textContent).toContain(
      "当前没有可用的已完成模型 RMSE",
    );
    expect(view.queryByText(/当前已完成模型没有优于最佳简单基线/)).toBeNull();
  });

  it("renders only the Chinese observability whitelist summary", async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...experimentValue.state,
        experiment_id: 12,
        selected_best_model: "ma",
      },
    };
    apiGet.mockResolvedValueOnce({
      models: {
        ma: {
          training_regime: "standard",
          training_metadata: {
            look_back: 6,
            random_seed: 42,
            artifact_path: "/home/alice/private/model.pkl",
          },
          outer_interval_evaluation: {
            observed_inclusion_rate: 0.75,
            residuals: [1, 2, 3],
          },
          uncertainty_evidence: {
            coverage_claims: ["none"],
          },
          run_id: "12345678-1234-4123-8123-123456789abc",
        },
      },
    });
    const { default: ResultEvaluation } = await import("./ResultEvaluation");
    const view = render(
      <MemoryRouter>
        <ResultEvaluation />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(view.getByText("所选模型的训练与校准摘要")).toBeTruthy();
    });
    expect(view.getByText("标准训练模式")).toBeTruthy();
    expect(view.getByText("6 期")).toBeTruthy();
    expect(view.getByText("不声明覆盖保证")).toBeTruthy();
    expect(view.container.textContent).not.toContain("artifact_path");
    expect(view.container.textContent).not.toContain("/home/");
    expect(view.container.textContent).not.toContain("run_id");
    expect(view.container.querySelector("pre")).toBeNull();
  });
});
