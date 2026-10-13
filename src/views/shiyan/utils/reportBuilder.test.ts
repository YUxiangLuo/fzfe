/// <reference types="bun-types" />

import { describe, expect, it } from "bun:test";
import { buildInitialState } from "../store/experiment/initialState";
import { buildExperimentReportMarkdown, buildReportViewModel } from "./reportBuilder";
import type { ProductSalesData } from "../store/experiment/types";

const productSalesData: ProductSalesData = {
  meta: {
    industry: "electronics",
    company: "acme",
    product: "widget",
    name: "Widget",
    description: "desc",
    unit: "件",
  },
  monthlySales: [
    { month: "2024-01", sales: 10 },
    { month: "2024-02", sales: 20 },
    { month: "2024-03", sales: 30 },
    { month: "2024-04", sales: 40 },
  ],
};

const createMonthlySales = (count: number): ProductSalesData["monthlySales"] =>
  Array.from({ length: count }, (_, index) => {
    const year = 2022 + Math.floor(index / 12);
    const month = (index % 12) + 1;
    return {
      month: `${year}-${String(month).padStart(2, "0")}`,
      sales: index + 1,
    };
  });

describe("reportBuilder", () => {
  it("reports carried backlog in unit-months rather than distinct shortage units", () => {
    const state = {
      ...buildInitialState(),
      production_mps_table: [
        { period: 1, period_label: "期 1", demand_forecast: 100, safety_stock: 0, forecast_quantity: 100, planned_production: 100, beginning_inventory: 0, production_output: 100, ending_inventory: 0, stockout: 0, service_level: 1 },
        { period: 2, period_label: "期 2", demand_forecast: 110, safety_stock: 0, forecast_quantity: 110, planned_production: 110, beginning_inventory: 0, production_output: 100, ending_inventory: 0, stockout: 10, service_level: 100 / 110 },
        { period: 3, period_label: "期 3", demand_forecast: 120, safety_stock: 0, forecast_quantity: 120, planned_production: 130, beginning_inventory: 0, production_output: 100, ending_inventory: 0, stockout: 30, service_level: 0.75 },
      ],
    };
    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel: buildReportViewModel(state, null),
    });
    expect(markdown).toContain("| 累计模拟欠交 | 40 件·月 |");
    expect(markdown).toContain("同一欠交跨月持续时重复计入");
    expect(markdown).not.toContain("总缺货量");
    expect(markdown).toContain("不能据此判断概率目标是否达成");
  });

  it("builds a report view model from selected ranges and completed models", () => {
    const state = {
      ...buildInitialState(),
      data_window_train_start_index: 0,
      data_window_train_end_index: 1,
      data_window_evaluate_start_index: 2,
      data_window_evaluate_end_index: 3,
      moving_average_completed: true,
      moving_average_window: 3,
      moving_average_metrics_rmse: 1.1,
      moving_average_metrics_mae: 0.9,
      moving_average_metrics_r2: 0.8,
      ensemble_weighted_completed: true,
      ensemble_weighted_base_models: ["ma", "lstm"],
      ensemble_weighted_metrics_rmse: 0.7,
      ensemble_weighted_metrics_mae: 0.5,
      ensemble_weighted_metrics_r2: 0.92,
      selected_best_model: "ensemble_weighted" as const,
      production_mps_table: [
        {
          period: 1,
          period_label: "P1",
          demand_forecast: 100,
          safety_stock: 10,
          forecast_quantity: 110,
          planned_production: 110,
          beginning_inventory: 20,
          production_output: 105,
          ending_inventory: 15,
          stockout: 0,
          service_level: 1,
        },
        {
          period: 2,
          period_label: "P2",
          demand_forecast: 90,
          safety_stock: 8,
          forecast_quantity: 98,
          planned_production: 95,
          beginning_inventory: 15,
          production_output: 95,
          ending_inventory: 12,
          stockout: 2,
          service_level: 0.95,
        },
      ],
    };

    const viewModel = buildReportViewModel(state, productSalesData);

    expect(viewModel.trainingData).toEqual(productSalesData.monthlySales.slice(0, 2));
    expect(viewModel.evaluationData).toEqual(productSalesData.monthlySales.slice(2, 4));
    expect(viewModel.allModels).toHaveLength(2);
    expect(viewModel.allModels[0]?.params).toBe("移动平均窗口：3 期");
    expect(viewModel.allModels[1]?.params).toContain("移动平均法");
    expect(viewModel.bestModelMetrics?.rmse).toBe(0.7);
    expect(viewModel.baselineEvaluation?.baselines.map((baseline) => baseline.kind))
      .toEqual(["mean", "naive"]);
    expect(viewModel.planSummary?.totalStockout).toBe(2);
    expect(viewModel.planSummary?.periodsWithStockout).toBe(1);
  });

  it("renders markdown with key report sections and computed values", () => {
    const state = {
      ...buildInitialState(),
      experiment_id: 8,
      student_id: 15,
      start_time: "2026-03-08T08:00:00.000Z",
      selected_industry: "electronics",
      selected_company: "acme",
      selected_product: "widget",
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_capacity_mode: "scenario" as const,
      production_capacity_scenario: "normal" as const,
      production_capacity: 500,
      selected_best_model: "ensemble_weighted" as const,
      production_mps_table: [
        {
          period: 1,
          period_label: "P1",
          demand_forecast: 100,
          safety_stock: 10,
          forecast_quantity: 110,
          planned_production: 110,
          beginning_inventory: 20,
          production_output: 105,
          ending_inventory: 15,
          stockout: 0,
          service_level: 1,
        },
        {
          period: 2,
          period_label: "P2",
          demand_forecast: 90,
          safety_stock: 8,
          forecast_quantity: 98,
          planned_production: 95,
          beginning_inventory: 15,
          production_output: 95,
          ending_inventory: 12,
          stockout: 2,
          service_level: 0.95,
        },
      ],
    };
    const viewModel = buildReportViewModel(
      {
        ...state,
        data_window_train_start_index: 0,
        data_window_train_end_index: 1,
        data_window_evaluate_start_index: 2,
        data_window_evaluate_end_index: 3,
        ensemble_weighted_completed: true,
        ensemble_weighted_base_models: ["ma", "lstm"],
        ensemble_weighted_metrics_rmse: 0.7,
        ensemble_weighted_metrics_mae: 0.5,
        ensemble_weighted_metrics_r2: 0.92,
      },
      productSalesData,
    );

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: {
        user_id: 15,
        username: "alice",
        full_name: "Alice",
        email: "alice@example.com",
      },
      analyses: {
        data: "data analysis",
        comparison: "comparison analysis",
        selection: "selection analysis",
        params: "params analysis",
        decision: "decision analysis",
      },
      viewModel,
      quizResults: {
        model: [
          {
            question_id: 101,
            quiz_type: "quiz_about_model",
            knowledge_point: "预测模型",
            question_type: "Single Choice",
            question_text: "RMSE | MAE\n哪个越小越好？",
            options: { A: "越大越好", B: "越小|越好" },
            submitted_answer: ["A"],
            correct_answers: ["B"],
            is_correct: false,
          },
        ],
        plan: [],
      },
    });

    expect(markdown).toContain("# Alice 的实验报告");
    expect(markdown).toContain("- **学生账号**：alice");
    expect(markdown).not.toContain("学生 ID");
    expect(markdown).not.toContain("实验 ID");
    expect(markdown).toContain("| 行业 | electronics |");
    expect(markdown).toContain("## 三、后续使用模型选择");
    expect(markdown).toContain("**选定模型**: 加权平均融合");
    expect(markdown).toContain("95%");
    expect(markdown).toContain("| 安全库存 Z 值 | 1.65 |");
    expect(markdown).toContain("Z × 规划波动尺度");
    expect(markdown).toContain("外层范围明显偏窄时至少取外层 RMSE");
    expect(markdown).toContain("提前期固定为 1 个月");
    expect(markdown).not.toContain("历史平均低估");
    expect(markdown).not.toContain("回退估计期数");
    expect(markdown).toContain("| 产能模式 | 产能正常 |");
    expect(markdown).toContain("decision analysis");
    expect(markdown).toContain("| P1 | 100 | 10 | 110 |");
    expect(markdown).toContain("## 六、知识测验答题记录");
    expect(markdown).toContain("- **正确题数**: 0 / 1");
    expect(markdown).toContain("RMSE \\| MAE<br>哪个越小越好？");
    expect(markdown).toContain("B. 越小\\|越好");
    expect(markdown).toContain("### 生产计划知识测验\n\n暂无答题记录");
  });

  it("prioritizes explicit capacity mode over a leftover scenario label", () => {
    const state = {
      ...buildInitialState(),
      production_target_service_level: 0.95,
      production_safety_stock_z_score: 1.65,
      production_capacity_mode: "custom" as const,
      production_capacity_scenario: "normal" as const,
      production_capacity: 500,
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: {
        data: "",
        comparison: "",
        selection: "",
        params: "",
        decision: "",
      },
      viewModel: buildReportViewModel(state, productSalesData),
    });

    expect(markdown).toContain("| 产能模式 | 自定义产能 |");
    expect(markdown).not.toContain("| 产能模式 | 产能正常 |");
  });

  it("uses the student glossary for model parameters and missing values", () => {
    const state = {
      ...buildInitialState(),
      exponential_smoothing_completed: true,
      exponential_smoothing_alpha: 0.4,
      lstm_completed: true,
      lstm_normalization: "zscore" as const,
      lstm_target_field: "销售数量",
      lstm_features: ["促销", "渠道"],
      ensemble_boosting_completed: true,
      ensemble_boosting_base_models: ["ma", "lstm"],
    };
    const viewModel = buildReportViewModel(state, productSalesData);

    expect(viewModel.allModels.map((model) => [model.name, model.params])).toEqual([
      ["指数平滑法", "平滑系数 α：0.4"],
      [
        "LSTM 模型",
        "预测目标字段：销售数量；附加输入特征：促销、渠道；数值缩放方式：Z 分数标准化；预测策略：技术元数据当前不可用或旧产物未记录；不能按当前实现推断该产物策略",
      ],
      [
        "Boosting 融合",
        "候选模型类型：移动平均法、LSTM 模型；最终保留链：技术元数据当前不可用或旧产物未记录",
      ],
    ]);

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel,
    });
    expect(markdown).not.toContain("N/A");
    expect(markdown).not.toContain("Alpha:");
    expect(markdown).not.toContain("Boosting融合");
  });

  it("distinguishes Boosting candidates from its retained chain", () => {
    const state = {
      ...buildInitialState(),
      ensemble_boosting_completed: true,
      ensemble_boosting_base_models: ["ma", "lstm"],
    };

    const retained = buildReportViewModel(state, productSalesData, {
      boosting: { model_names: ["ma", "es", "ma"] },
    });
    expect(retained.allModels[0]?.params).toBe(
      "候选模型类型：移动平均法、LSTM 模型；最终保留链：移动平均法 → 指数平滑法 → 移动平均法",
    );

    const baselineOnly = buildReportViewModel(state, productSalesData, {
      boosting: { model_names: [] },
    });
    expect(baselineOnly.allModels[0]?.params).toContain(
      "最终保留链：无成员阶段（仅第 0 阶段基线）",
    );
  });

  it("reports persisted ARIMA and LSTM specifications without rewriting legacy artifacts", () => {
    const state = {
      ...buildInitialState(),
      arima_completed: true,
      arima_p: 1,
      arima_d: 1,
      arima_q: 2,
      lstm_completed: true,
    };
    const current = buildReportViewModel(state, productSalesData, {
      arima: {
        search_summary: {
          model_spec: { with_intercept: true, trend: "c" },
        },
      },
      lstm: { forecast_strategy: "direct_multi_horizon" },
    });
    expect(current.allModels[0]?.params).toContain("截距/差分常数项：包含；趋势设定：常数项");
    expect(current.allModels[1]?.params).toContain("预测策略：直接多步（一次输出完整预测跨度）");

    const legacy = buildReportViewModel(state, productSalesData, {
      lstm: { forecast_strategy: "autoregressive" },
    });
    expect(legacy.allModels[0]?.params).toContain("截距/趋势规格：技术元数据当前不可用或旧产物未记录");
    expect(legacy.allModels[1]?.params).toContain("预测策略：旧产物一步递归兼容路径");
  });

  it("includes the persisted Boosting no-shrinkage policy in the automatic report", () => {
    const state = buildInitialState();
    const viewModel = buildReportViewModel(state, productSalesData, {
      boosting: {
        post_line_search_shrinkage: { enabled: false, factor: 1 },
      },
    });

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel,
    });

    expect(markdown).toContain("#### Boosting 融合");
    expect(markdown).toContain("| 线搜索后额外收缩 | 未使用；每个阶段完整应用非负线搜索得到的系数 γ |");
  });

  it("preserves a valid zero production capacity in markdown", () => {
    const state = {
      ...buildInitialState(),
      production_capacity_mode: "auto" as const,
      production_capacity: 0,
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel: buildReportViewModel(state, productSalesData),
    });

    expect(markdown).toContain("| 产能上限/期 | 0 件 |");
    expect(markdown).not.toContain("| 产能上限/期 | N/A |");
  });

  it("records fallback uncertainty count and de-duplicated reasons in markdown", () => {
    const state = {
      ...buildInitialState(),
      production_forecast_results: [
        {
          prediction: 100,
          std_dev: 2,
          upper_error_p99: 4,
          uncertainty_source: "fallback" as const,
          uncertainty_reason: "first_difference_rms_floor",
          calibration_mean_error: null,
          calibration_count: null,
          interval_lower: 96,
          interval_upper: 104,
          interval_level: 0.95 as const,
          interval_kind: "fallback_normal_approximation" as const,
          coverage_claim: "none" as const,
        },
        {
          prediction: 105,
          std_dev: 3,
          upper_error_p99: 5,
          uncertainty_source: "fallback" as const,
          uncertainty_reason: "request_id=abc123 /srv/private/model.pkl",
          calibration_mean_error: null,
          calibration_count: null,
          interval_lower: 99,
          interval_upper: 111,
          interval_level: 0.95 as const,
          interval_kind: "fallback_normal_approximation" as const,
          coverage_claim: "none" as const,
        },
        {
          prediction: 110,
          std_dev: 1,
          upper_error_p99: 2,
          uncertainty_source: "model" as const,
          calibration_mean_error: 0.5,
          calibration_count: 8,
          interval_lower: 108,
          interval_upper: 112,
          interval_level: 0.95 as const,
          interval_kind: "model_prediction_interval" as const,
          coverage_claim: "model_nominal" as const,
        },
      ],
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel: buildReportViewModel(state, productSalesData),
    });

    expect(markdown).toContain("| 回退估计期数 | 2 期（需结合业务经验复核） |");
    expect(markdown).toContain("| 回退原因 | 差分波动接近零但存在稳定趋势，改用一阶差分均方根作为启发式尺度；未提供可解释的回退原因 |");
    expect(markdown.match(/差分波动接近零但存在稳定趋势/g)).toHaveLength(1);
    expect(markdown).not.toContain("request_id");
    expect(markdown).not.toContain("/srv/private");
  });

  it("marks minimal historical predictions as interval-unavailable while preserving the MPS report", () => {
    const state = {
      ...buildInitialState(),
      production_forecast_results: [
        {
          prediction: 100,
          std_dev: 2,
        },
      ],
      production_mps_table: [
        {
          period: 1,
          period_label: "P1",
          demand_forecast: 100,
          safety_stock: 5,
          forecast_quantity: 105,
          planned_production: 105,
          beginning_inventory: 0,
          production_output: 105,
          ending_inventory: 5,
          stockout: 0,
          service_level: 1,
        },
      ],
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel: buildReportViewModel(state, productSalesData),
    });

    expect(markdown).toContain("1 期历史预测记录未保存预测区间字段");
    expect(markdown).toContain("点预测和误差标准差仍可用于当前安全库存与主生产计划计算");
    expect(markdown).toContain("| 预测范围类型 | 不可用 |");
    expect(markdown).toContain("| P1 | 100 | 5 | 105 | 105 | 0 | 105 | 5 | 0 | 100.0% |");
    expect(markdown).not.toContain("95% 预测区间");
  });

  it("separates ARIMA interval evidence from outer bias diagnostics", () => {
    const state = {
      ...buildInitialState(),
      production_forecast_results: [
        {
          prediction: 100,
          std_dev: 3,
          upper_error_p99: 7,
          uncertainty_source: "model" as const,
          calibration_source: "arima_forecast_distribution",
          calibration_mean_error: -1.5,
          calibration_count: 12,
          bias_diagnostic_source: "outer_selection_assessment",
          interval_lower: 94,
          interval_upper: 106,
          interval_level: 0.95 as const,
          interval_kind: "model_prediction_interval" as const,
          coverage_claim: "model_nominal" as const,
        },
      ],
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel: buildReportViewModel(state, productSalesData),
    });

    expect(markdown).toContain("| 区间/误差校准来源 | ARIMA 模型原生预测分布 |");
    expect(markdown).toContain("| 区间/误差校准样本数 | 未提供 |");
    expect(markdown).toContain("| 偏差诊断来源 | 统一评估区间 |");
    expect(markdown).toContain("| 偏差诊断样本数 | n=12 |");
  });

  it("labels post-selection calibration and safely falls back for unknown sources", () => {
    const state = {
      ...buildInitialState(),
      production_forecast_results: [
        {
          prediction: 100,
          std_dev: 3,
          upper_error_p99: 7,
          uncertainty_source: "empirical" as const,
          calibration_source: "post_selection_calibration",
          calibration_mean_error: 0.5,
          calibration_count: 10,
          interval_lower: 94,
          interval_upper: 106,
          interval_level: 0.95 as const,
          interval_kind: "empirical_residual_quantile" as const,
          coverage_claim: "none" as const,
        },
        {
          prediction: 105,
          std_dev: 4,
          upper_error_p99: 8,
          uncertainty_source: "empirical" as const,
          calibration_source: "future_unknown_source",
          calibration_mean_error: 0.25,
          calibration_count: 10,
          interval_lower: 97,
          interval_upper: 113,
          interval_level: 0.95 as const,
          interval_kind: "empirical_residual_quantile" as const,
          coverage_claim: "none" as const,
        },
      ],
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel: buildReportViewModel(state, productSalesData),
    });

    expect(markdown).toContain(
      "| 区间/误差校准来源 | 选择后时间留出校准段、未识别来源 |",
    );
  });

  it("renders fallback sections when report data is incomplete", () => {
    const state = {
      ...buildInitialState(),
      experiment_id: 9,
      student_id: 16,
      selected_industry: null,
      selected_company: null,
      selected_product: null,
      selected_best_model: null,
      production_mps_table: [],
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: {
        data: "d",
        comparison: "c",
        selection: "s",
        params: "p",
        decision: "x",
      },
      viewModel: buildReportViewModel(state, null),
    });

    expect(markdown).toContain("# 学生的实验报告");
    expect(markdown).toContain("| 行业 | 未设置 |");
    expect(markdown).toContain("**选定模型**: 未设置");
    expect(markdown).toContain("无法判断所选模型是否优于基线");
    expect(markdown).not.toContain("所选模型在当前外层选择评估集上优于最佳简单基线");
    expect(markdown).toContain("**📝 说明：生产计划数据未保存**");
    expect(markdown).toContain("**📝 说明：无汇总数据**");
  });

  it("summarizes large sales windows in the body and keeps complete details in the appendix", () => {
    const largeSalesData: ProductSalesData = {
      ...productSalesData,
      monthlySales: createMonthlySales(42),
    };
    const state = {
      ...buildInitialState(),
      data_window_train_start_index: 0,
      data_window_train_end_index: 29,
      data_window_evaluate_start_index: 30,
      data_window_evaluate_end_index: 41,
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: {
        data: "data",
        comparison: "",
        selection: "",
        params: "",
        decision: "",
      },
      viewModel: buildReportViewModel(state, largeSalesData),
    });

    const [body, appendix] = markdown.split("## 附录：技术证据与原始销量明细");

    expect(body).toContain("#### 数据窗口统计摘要");
    expect(body).toContain("| 数据集 | 总条数 | 有效销量 | 起止月份 | 最小销量 | 最大销量 | 平均销量 | 样本方差 | 样本标准差 |");
    expect(body).toContain("| 训练集 | 30 | 30 | 2022-01 至 2024-06 | 1 | 30 | 15.5 | 77.5 | 8.8 |");
    expect(body).toContain("| 外层选择评估集 | 12 | 12 | 2024-07 至 2025-06 | 31 | 42 | 36.5 | 13 | 3.61 |");
    expect(body).toContain("| ... | 已省略 20 条，完整明细见附录 |");
    expect(body).toContain("| ... | 已省略 2 条，完整明细见附录 |");
    expect(body).not.toContain("| 2022-10 | 10 |");
    expect(body).not.toContain("| 2025-01 | 37 |");

    expect(markdown).toContain('<div class="report-appendix-break"></div>');
    expect(appendix).toContain("### A.1 训练集完整明细（30 条）");
    expect(appendix).toContain("### A.2 外层选择评估集完整明细（12 条）");
    expect(appendix).toContain("| 2022-10 | 10 |");
    expect(appendix).toContain("| 2025-01 | 37 |");
    expect(appendix).toContain("| 2025-06 | 42 |");
  });

  it("reports zero sample variance for a one-point sales window", () => {
    const singlePointData: ProductSalesData = {
      ...productSalesData,
      monthlySales: [{ month: "2024-01", sales: 100 }],
    };
    const state = {
      ...buildInitialState(),
      data_window_train_start_index: 0,
      data_window_train_end_index: 0,
    };

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: {
        data: "",
        comparison: "",
        selection: "",
        params: "",
        decision: "",
      },
      viewModel: buildReportViewModel(state, singlePointData),
    });

    expect(markdown).toContain("| 训练集 | 1 | 1 | 2024-01 至 2024-01 | 100 | 100 | 100 | 0 | 0 |");
  });

  it("records persisted observability as a fixed Chinese student summary", () => {
    const state = {
      ...buildInitialState(),
      lstm_completed: true,
      lstm_metrics_rmse: 2,
      lstm_metrics_mae: 1,
      lstm_metrics_r2: 0.5,
    };
    const viewModel = buildReportViewModel(state, productSalesData, {
      lstm: {
        training_regime: "standard",
        target_key: "销售数量",
        feature_types: {
          销售数量: "numeric",
          促销: "numeric",
        },
        normalization: "minmax",
        forecast_horizon: 6,
        training_metadata: {
          look_back: 4,
          units: 8,
          feature_keys: ["促销"],
          seed_runs: 3,
          seed_stability: {
            validation_rmse_mean: 1.25,
            validation_rmse_std: 0.08,
          },
        },
        outer_interval_evaluation: {
          scope: "outer_evaluation_descriptive",
          observed_inclusion_rate: 0.75,
          mean_width: 5,
          mean_winkler_score: 7,
          coverage_claim: "none",
        },
      },
    });

    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel,
    });

    expect(markdown).toContain("### A.3 模型训练、校准与融合技术附录");
    expect(markdown).toContain("| 训练模式 | 标准训练模式 |");
    expect(markdown).toContain("| 预测目标字段 | 销售数量 |");
    expect(markdown).toContain("| 附加输入特征 | 促销 |");
    expect(markdown).toContain("| 输入字段类型 | 销售数量（数值）、促销（数值） |");
    expect(markdown).toContain("| 数值缩放方式 | 最小–最大缩放（0–1） |");
    expect(markdown).toContain("| 直接多步输出跨度 | 6 期 |");
    expect(markdown).toContain("| 回看窗口 | 4 期 |");
    expect(markdown).toContain("| 随机种子运行次数 | 3 次 |");
    expect(markdown).toContain("| 外层评估实际值落入区间比例 | 75.0% |");
    expect(markdown).not.toContain("```json");
    expect(markdown).not.toContain("training_regime");
  });

  it("excludes sensitive, malicious, unknown, and raw observability fields", () => {
    const state = buildInitialState();
    const viewModel = buildReportViewModel(state, productSalesData, {
      lstm: {
        training_regime: "standard",
        method_name: "/etc/secret.bin",
        forecast_strategy: "https://internal.example/run/42",
        training_metadata: {
          look_back: 4,
          artifact_path: "/home/alice/private/model.pkl",
          raw_losses: [1, 2, 3],
          stability_note: "request_id=abc123",
        },
        diagnostics: {
          warning: "model_file=tenantA/latest.bin",
        },
        run_id: "12345678-1234-4123-8123-123456789abc",
        sha256: "abcdefabcdefabcdefabcdefabcdefabcdef",
        stack: "Traceback: secret",
        prediction_points: [{ prediction: 100 }],
      },
    });
    const markdown = buildExperimentReportMarkdown({
      state,
      userInfo: null,
      analyses: { data: "", comparison: "", selection: "", params: "", decision: "" },
      viewModel,
    });

    for (const forbidden of [
      "artifact_path",
      "/home/alice",
      "raw_losses",
      "run_id",
      "sha256",
      "Traceback",
      "prediction_points",
      "/etc/secret.bin",
      "https://internal.example/run/42",
      "request_id=abc123",
      "model_file=tenantA/latest.bin",
      "method_name",
      "forecast_strategy",
      "stability_note",
      "diagnostics",
      "```json",
    ]) {
      expect(markdown).not.toContain(forbidden);
    }
    expect(markdown).toContain("| 训练模式 | 标准训练模式 |");
    expect(markdown).toContain("| 回看窗口 | 4 期 |");
  });
});
