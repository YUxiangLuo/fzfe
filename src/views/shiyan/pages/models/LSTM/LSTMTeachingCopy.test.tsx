/// <reference lib="dom" />
/// <reference types="bun-types" />

import _React from "react";
import { describe, expect, test } from "bun:test";
import { render } from "@testing-library/react";
import LSTMMethodInfo from "./LSTMMethodInfo";
import NormalizationInfo from "./NormalizationInfo";

describe("LSTM teaching copy", () => {
  test("states the complete standard-training predicate and validation reuse", () => {
    const view = render(<LSTMMethodInfo />);
    const copy = view.container.textContent ?? "";

    expect(copy).toContain("监督窗口至少有 20 个");
    expect(copy).toContain("仍有至少 4 个选择训练窗口");
    expect(copy).toContain("同一验证段既用于根据验证损失选择训练轮数，也用于后续残差诊断");
    expect(copy).toContain("MSE 在缩放后的目标空间计算");
    expect(copy).toContain("RMSE、MAE 会先把预测还原到销量单位再计算");
    expect(copy).toContain("回看窗口限制为 2–12 期");
    expect(copy).not.toContain("独立验证残差");
  });

  test("explains constant-column scaling and unseen categorical values", () => {
    const view = render(<NormalizationInfo />);
    const copy = view.container.textContent ?? "";

    expect(copy.match(/恒定列例外/g)).toHaveLength(2);
    expect(copy).toContain("安全尺度而不是执行除以 0");
    expect(copy).toContain("不能称为具有单位标准差");
    expect(copy).toContain("训练中未见的类别");
    expect(copy).toContain("对应的独热位会全部记为 0");
  });
});
