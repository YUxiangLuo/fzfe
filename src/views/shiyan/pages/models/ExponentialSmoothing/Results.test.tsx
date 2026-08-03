/// <reference lib="dom" />
/// <reference types="bun-types" />

import _React from "react";
import { describe, expect, test } from "bun:test";
import { render } from "@testing-library/react";
import Results from "./Results";

describe("ExponentialSmoothing results", () => {
  test("shows alpha comparisons as diagnostics without replacing the student's choice", () => {
    const view = render(
      <Results
        data={{
          predictions: [{ date: "2024-01", actual: 10, predicted: 9 }],
          metrics: { rmse: 1, mae: 1, r2: 0.5 },
          alphaComparison: {
            scope: "training_tail_chronological_holdout",
            selected_alpha: 0.35,
            validation_count: 3,
            best_alpha_by_rmse: 0.2,
            candidates: [
              { alpha: 0.2, selected: false, rmse: 1, mae: 0.8 },
              { alpha: 0.35, selected: true, rmse: 1.2, mae: 1 },
              { alpha: 0.8, selected: false, rmse: 2, mae: 1.5 },
            ],
          },
        }}
        guidedSession={null}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    expect(view.getByText("α 教学对比（训练尾部时间留出）")).toBeTruthy();
    expect(view.getByText("本次输入")).toBeTruthy();
    expect(view.getByText(/不会自动替换学生选择的 α/)).toBeTruthy();
  });

  test("keeps both labels when the student's alpha is also best on the teaching holdout", () => {
    const view = render(
      <Results
        data={{
          predictions: [{ date: "2024-01", actual: 10, predicted: 9 }],
          metrics: { rmse: 1, mae: 1, r2: 0.5 },
          alphaComparison: {
            best_alpha_by_rmse: 0.35,
            candidates: [
              { alpha: 0.35, selected: true, rmse: 1, mae: 0.8 },
            ],
          },
        }}
        guidedSession={null}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    expect(view.getByText("本次输入；本留出段最低 RMSE")).toBeTruthy();
  });
});
