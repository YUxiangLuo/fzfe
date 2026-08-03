/// <reference lib="dom" />
/// <reference types="bun-types" />

import _React from "react";
import { describe, expect, test } from "bun:test";
import { render } from "@testing-library/react";
import Results from "./Results";

const commonProps = {
  guidedSession: null,
  isLoading: false,
  error: null,
  onRetry: () => {},
};

describe("LSTM results", () => {
  test("shows the standard three-seed validation summary", () => {
    const view = render(
      <Results
        {...commonProps}
        data={{
          predictions: [{ date: "2024-01", actual: 10, predicted: 9 }],
          metrics: { rmse: 1, mae: 1, r2: 0.5 },
          trainingRegime: "standard",
          trainingMetadata: {
            regime: "standard",
            look_back: 4,
            units: 8,
            feature_keys: ["促销投入"],
            seed_runs: 3,
            seed_stability: {
              seeds: [42, 314, 2718],
              validation_rmse_mean: 1.25,
              validation_rmse_std: 0.08,
              validation_mae_mean: 1,
              validation_mae_std: 0.05,
            },
          },
        }}
      />,
    );

    expect(view.getByText("多随机种子的内部时间验证稳定性（3 次）")).toBeTruthy();
    expect(view.getByText(/42、314、2718/)).toBeTruthy();
    expect(view.container.textContent).toContain("目标销量历史：自动包含；附加特征：促销投入");
    expect(view.getByText(/内部时间验证段同时用于选择训练轮数和生成残差诊断/)).toBeTruthy();
    expect(view.getByText(/最终模型使用上方所示随机种子的验证结果选择训练轮数/)).toBeTruthy();
  });

  test("keeps teaching-demo visibly marked", () => {
    const view = render(
      <Results
        {...commonProps}
        data={{
          predictions: [{ date: "2024-01", actual: 10, predicted: 9 }],
          metrics: { rmse: 1, mae: 1, r2: 0.5 },
          trainingRegime: "teaching_demo",
          trainingMetadata: {
            regime: "teaching_demo",
            look_back: 2,
            units: 2,
            seed_runs: 1,
          },
        }}
      />,
    );

    expect(view.container.textContent).toContain("目标销量历史：自动包含；附加特征：未选择");
    expect(view.getByText(/当前未留出用于早停和不确定性校准的内部时间验证段/)).toBeTruthy();
  });

  test("uses one stability run count throughout the page when legacy metadata omits seed_runs", () => {
    const view = render(
      <Results
        {...commonProps}
        data={{
          predictions: [{ date: "2024-01", actual: 10, predicted: 9 }],
          metrics: { rmse: 1, mae: 1, r2: 0.5 },
          trainingRegime: "standard",
          trainingMetadata: {
            regime: "standard",
            seed_stability: {
              run_count: 3,
              seeds: [42, 314, 2718],
            },
          },
        }}
      />,
    );

    expect(view.container.textContent).toContain("稳定性诊断运行数：3");
    expect(view.getByText("多随机种子的内部时间验证稳定性（3 次）")).toBeTruthy();
    expect(view.container.textContent).not.toContain("稳定性诊断运行数：1");
  });
});
