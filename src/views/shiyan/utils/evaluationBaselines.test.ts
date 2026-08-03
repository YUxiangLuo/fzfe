import { describe, expect, test } from "bun:test";
import {
  calculateRmseSkill,
  evaluateOuterBaselines,
} from "./evaluationBaselines";

const rows = Array.from({ length: 28 }, (_, index) => ({
  month: `${2024 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}`,
  sales: index < 24 ? 100 + (index % 12) : 100 + (index % 12),
}));

describe("evaluationBaselines", () => {
  test("evaluates mean, naive, and causal seasonal-naive on the outer range", () => {
    const result = evaluateOuterBaselines(rows, 0, 23, 24, 27);
    expect(result).not.toBeNull();
    expect(result!.baselines.map((item) => item.kind)).toEqual([
      "mean",
      "naive",
      "seasonal_naive",
    ]);
    expect(result!.baselines[2]!.predictions).toEqual([100, 101, 102, 103]);
    expect(result!.best.kind).toBe("seasonal_naive");
    expect(result!.best.rmse).toBe(0);
  });

  test("supports a gap without reading evaluation labels as forecast inputs", () => {
    const result = evaluateOuterBaselines(rows, 0, 19, 24, 27);
    expect(result).not.toBeNull();
    expect(result!.baselines.find((item) => item.kind === "naive")!.predictions)
      .toEqual([107, 107, 107, 107]);
  });

  test("aligns seasonal-naive by calendar horizon across a missing boundary month", () => {
    const rowsWithBoundaryGap = [
      ...rows.slice(0, 12),
      { month: "2025-02", sales: 101 },
    ];

    const result = evaluateOuterBaselines(rowsWithBoundaryGap, 0, 11, 12, 12);
    const seasonal = result?.baselines.find((item) => item.kind === "seasonal_naive");

    expect(seasonal?.predictions).toEqual([101]);
    expect(seasonal?.rmse).toBe(0);
  });

  test("aligns each seasonal-naive prediction when evaluation months contain a gap", () => {
    const rowsWithEvaluationGap = [
      ...rows.slice(0, 12),
      { month: "2025-01", sales: 100 },
      { month: "2025-03", sales: 102 },
    ];

    const result = evaluateOuterBaselines(rowsWithEvaluationGap, 0, 11, 12, 13);
    const seasonal = result?.baselines.find((item) => item.kind === "seasonal_naive");

    expect(seasonal?.predictions).toEqual([100, 102]);
    expect(seasonal?.rmse).toBe(0);
  });

  test("reports positive skill only when a model beats the baseline", () => {
    expect(calculateRmseSkill({ rmse: 5 }, 10)).toBe(0.5);
    expect(calculateRmseSkill({ rmse: 12 }, 10)).toBeCloseTo(-0.2);
    expect(calculateRmseSkill({ rmse: 0 }, 0)).toBeNull();
  });
});
