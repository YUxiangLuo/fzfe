import type {
  ExperimentState,
  ModelMetrics,
  MPSTableRow,
  ProductSalesData,
  SelectedBestModel,
} from "../store/experiment/types";
import { summarizeFallbackUncertainty } from "../pages/production/utils/predictionValidator";
import {
  calculateRmseSkill,
  evaluateOuterBaselines,
  type BaselineEvaluationSummary,
} from "./evaluationBaselines";
import {
  buildStudentObservabilitySummary,
  getObservabilityModelName,
  sanitizeModelObservabilityMap,
} from "./modelObservability";
import { hasPredictionInterval } from "./predictionInterval";
import { CALIBRATION_SOURCE_LABELS } from "./uncertaintyVocabulary";

export interface ReportUserSummary {
  user_id: number;
  username: string;
  full_name: string;
  email: string;
}

export interface ReportAnalysisValues {
  data: string;
  comparison: string;
  selection: string;
  params: string;
  decision: string;
}

export interface ReportModelSummary {
  name: string;
  params: string;
  rmse: number | null;
  mae: number | null;
  r2: number | null;
}

export interface ReportPlanSummary {
  avgServiceLevel: number;
  /** Sum of monthly ending backlogs, in unit-months, not distinct unmet units. */
  totalStockout: number;
  avgInventory: number;
  periodsWithStockout: number;
  totalPeriods: number;
}

interface SalesDataSummary {
  totalCount: number;
  validCount: number;
  startMonth: string;
  endMonth: string;
  min: number | null;
  max: number | null;
  mean: number | null;
  variance: number | null;
  stdDev: number | null;
}

export interface ReportQuizAnswerDetail {
  question_id: number;
  quiz_type: "quiz_about_model" | "quiz_about_plan";
  knowledge_point: string | null;
  question_type: "Single Choice" | "Multiple Choice" | "True/False";
  question_text: string;
  options: Record<string, string> | string[] | null;
  submitted_answer: string[];
  correct_answers: string[];
  is_correct: boolean;
}

export interface ReportQuizResults {
  model: ReportQuizAnswerDetail[];
  plan: ReportQuizAnswerDetail[];
}

export interface ReportViewModel {
  trainingData: ProductSalesData["monthlySales"];
  evaluationData: ProductSalesData["monthlySales"];
  allModels: ReportModelSummary[];
  bestModelMetrics: ModelMetrics | null;
  baselineEvaluation: BaselineEvaluationSummary | null;
  modelObservability: Record<string, Record<string, unknown>>;
  planSummary: ReportPlanSummary | null;
}

interface BuildExperimentReportMarkdownInput {
  state: ExperimentState;
  userInfo: ReportUserSummary | null;
  analyses: ReportAnalysisValues;
  viewModel: ReportViewModel;
  quizResults?: ReportQuizResults;
}

const MODEL_LABELS: Record<SelectedBestModel, string> = {
  ma: "移动平均法",
  exp: "指数平滑法",
  arima: "ARIMA 模型",
  lstm: "LSTM 模型",
  ensemble_weighted: "加权平均融合",
  ensemble_boosting: "Boosting 融合",
  ensemble_stacking: "Stacking 融合",
};

const MODEL_DISPLAY_NAME_MAP: Record<string, string> = {
  moving_average: "移动平均法",
  exponential_smoothing: "指数平滑法",
  ARIMA: "ARIMA 模型",
  LSTM: "LSTM 模型",
  ma: "移动平均法",
  exp: "指数平滑法",
  es: "指数平滑法",
  arima: "ARIMA 模型",
  lstm: "LSTM 模型",
};

const PRODUCTION_INTERVAL_KIND_LABELS: Record<string, string> = {
  model_prediction_interval: "模型给出的名义预测区间",
  empirical_residual_quantile: "经验残差分位范围",
  normal_approximation: "正态近似范围",
  fallback_normal_approximation: "启发式正态近似范围",
};

const PRODUCTION_COVERAGE_CLAIM_LABELS: Record<string, string> = {
  model_nominal: "模型名义覆盖水平",
  none: "不声明覆盖保证",
};

const formatEvidenceSource = (value: string): string =>
  CALIBRATION_SOURCE_LABELS[value] ?? "未识别来源";

const CAPACITY_SCENARIO_LABELS: Record<string, string> = {
  tight: "产能紧张",
  normal: "产能正常",
  abundant: "产能充裕",
};

const formatCapacityMode = (state: ExperimentState): string => {
  if (state.production_capacity_mode === "custom") return "自定义产能";
  if (state.production_capacity_mode === "auto") return "自动计算";
  if (state.production_capacity_scenario) {
    return CAPACITY_SCENARIO_LABELS[state.production_capacity_scenario] ?? "未识别产能方案";
  }
  return "未设置";
};

const stripHtmlTags = (text: string): string =>
  text.replace(/<[^>]*>/g, "");

const formatSales = (value: number | null | undefined): string => {
  if (value == null) return "暂无";
  return value.toLocaleString();
};

const formatSalesStatistic = (value: number | null | undefined): string => {
  if (value == null) return "暂无";
  return value.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
};

const formatMetricValue = (value: number | null | undefined, precision: number = 4): string => {
  return value != null ? value.toFixed(precision) : "不适用";
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

const formatLstmParams = (
  state: ExperimentState,
  observability?: Record<string, unknown>,
): string => {
  const normalization = state.lstm_normalization === "minmax"
    ? "最小–最大缩放（0–1）"
    : state.lstm_normalization === "zscore"
      ? "Z 分数标准化"
      : "未设置";
  const features = state.lstm_features.length > 0
    ? state.lstm_features.join("、")
    : "未选择（仅使用目标字段的历史窗口）";
  const forecastStrategy = observability?.forecast_strategy;
  const strategy = forecastStrategy === "direct_multi_horizon"
    ? "直接多步（一次输出完整预测跨度）"
    : forecastStrategy === "autoregressive"
      ? "旧产物一步递归兼容路径"
      : "技术元数据当前不可用或旧产物未记录；不能按当前实现推断该产物策略";
  return [
    `预测目标字段：${state.lstm_target_field ?? "未设置"}`,
    `附加输入特征：${features}`,
    `数值缩放方式：${normalization}`,
    `预测策略：${strategy}`,
  ].join("；");
};

const formatArimaParams = (
  state: ExperimentState,
  observability?: Record<string, unknown>,
): string => {
  const order = `ARIMA 阶数 (p, d, q)：(${state.arima_p ?? "未设置"}, ${state.arima_d ?? "未设置"}, ${state.arima_q ?? "未设置"})`;
  const searchSummary = asRecord(observability?.search_summary);
  const modelSpec = asRecord(searchSummary?.model_spec);
  if (!modelSpec || typeof modelSpec.with_intercept !== "boolean") {
    return `${order}；截距/趋势规格：技术元数据当前不可用或旧产物未记录`;
  }
  const trendLabels: Record<string, string> = {
    n: "不含趋势项",
    c: "常数项",
    t: "线性趋势项",
    ct: "常数项与线性趋势项",
  };
  const trend = modelSpec.trend === null
    ? "未单独指定（由截距设置决定）"
    : trendLabels[String(modelSpec.trend)] ?? "未识别";
  const intercept = modelSpec.with_intercept ? "包含" : "不包含";
  return `${order}；截距/差分常数项：${intercept}；趋势设定：${trend}`;
};

const formatDate = (dateString: string | null): string => {
  return dateString
    ? new Date(dateString).toLocaleString("zh-CN", { hour12: false })
    : "未知";
};

const formatQuestionType = (type: ReportQuizAnswerDetail["question_type"]): string => {
  switch (type) {
    case "Single Choice":
      return "单选题";
    case "Multiple Choice":
      return "多选题";
    case "True/False":
      return "判断题";
    default:
      return type;
  }
};

const escapeMarkdownTableCell = (value: string): string =>
  value
    .replace(/\r?\n/g, "<br>")
    .replace(/\|/g, "\\|");

const formatQuizAnswerValue = (
  value: string,
  options: ReportQuizAnswerDetail["options"],
): string => {
  if (!options) return value;
  if (Array.isArray(options)) return value;
  if (Object.prototype.hasOwnProperty.call(options, value)) {
    return `${value}. ${options[value]}`;
  }

  const matchingOption = Object.entries(options).find(([, text]) => text === value);
  return matchingOption ? `${matchingOption[0]}. ${matchingOption[1]}` : value;
};

const formatQuizAnswerList = (
  answers: string[],
  options: ReportQuizAnswerDetail["options"],
): string => {
  if (answers.length === 0) return "未作答";
  return answers.map((answer) => formatQuizAnswerValue(answer, options)).join("、");
};

const buildQuizResultSection = (
  title: string,
  results: ReportQuizAnswerDetail[] | undefined,
): string => {
  if (!results || results.length === 0) {
    return `### ${title}

暂无答题记录`;
  }

  const correctCount = results.filter((result) => result.is_correct).length;
  const score = ((correctCount / results.length) * 100).toFixed(2);

  return `### ${title}

- **正确题数**: ${correctCount} / ${results.length}
- **测验得分**: ${score} 分

| 序号 | 题目 | 题型 | 学生答案 | 正确答案 | 结果 |
|------|------|------|----------|----------|------|
${results
  .map((result, index) => {
    const submittedAnswer = formatQuizAnswerList(result.submitted_answer, result.options);
    const correctAnswer = formatQuizAnswerList(result.correct_answers, result.options);
    return `| ${index + 1} | ${escapeMarkdownTableCell(result.question_text)} | ${formatQuestionType(result.question_type)} | ${escapeMarkdownTableCell(submittedAnswer)} | ${escapeMarkdownTableCell(correctAnswer)} | ${result.is_correct ? "正确" : "错误"} |`;
  })
  .join("\n")}`;
};

const getEnsembleParams = (baseModels: string[] | null | undefined): string => {
  if (!baseModels || baseModels.length === 0) return "未设置";
  return baseModels
    .map((key) => MODEL_DISPLAY_NAME_MAP[key] || "未识别的基础模型")
    .join("、");
};

const formatBoostingParams = (
  candidates: string[] | null | undefined,
  observability?: Record<string, unknown>,
): string => {
  const candidateLabel = getEnsembleParams(candidates);
  const hasRecordedChain = observability
    ? Object.prototype.hasOwnProperty.call(observability, "model_names")
    : false;
  const retainedChain = hasRecordedChain && Array.isArray(observability?.model_names)
    ? observability.model_names.filter((name): name is string => typeof name === "string")
    : null;
  const retainedLabel = retainedChain === null
    ? "技术元数据当前不可用或旧产物未记录"
    : retainedChain.length === 0
      ? "无成员阶段（仅第 0 阶段基线）"
      : retainedChain.map((key) => MODEL_DISPLAY_NAME_MAP[key] || "未识别的基础模型").join(" → ");
  return `候选模型类型：${candidateLabel}；最终保留链：${retainedLabel}`;
};

const getValidSalesValues = (data: ProductSalesData["monthlySales"]): number[] =>
  data
    .map((item) => item.sales)
    .filter((sales): sales is number => typeof sales === "number" && Number.isFinite(sales));

const buildSalesDataSummary = (data: ProductSalesData["monthlySales"]): SalesDataSummary => {
  const values = getValidSalesValues(data);
  const totalCount = data.length;
  const validCount = values.length;

  if (validCount === 0) {
    return {
      totalCount,
      validCount,
      startMonth: data[0]?.month ?? "暂无",
      endMonth: data[data.length - 1]?.month ?? "暂无",
      min: null,
      max: null,
      mean: null,
      variance: null,
      stdDev: null,
    };
  }

  const sum = values.reduce((total, value) => total + value, 0);
  const mean = sum / validCount;
  const variance = validCount > 1
    ? values.reduce((total, value) => total + ((value - mean) ** 2), 0) / (validCount - 1)
    : 0;

  return {
    totalCount,
    validCount,
    startMonth: data[0]?.month ?? "暂无",
    endMonth: data[data.length - 1]?.month ?? "暂无",
    min: Math.min(...values),
    max: Math.max(...values),
    mean,
    variance,
    stdDev: Math.sqrt(variance),
  };
};

const buildSalesSummaryRow = (
  label: string,
  data: ProductSalesData["monthlySales"],
): string => {
  const summary = buildSalesDataSummary(data);
  return `| ${label} | ${summary.totalCount} | ${summary.validCount} | ${summary.startMonth} 至 ${summary.endMonth} | ${formatSalesStatistic(summary.min)} | ${formatSalesStatistic(summary.max)} | ${formatSalesStatistic(summary.mean)} | ${formatSalesStatistic(summary.variance)} | ${formatSalesStatistic(summary.stdDev)} |`;
};

const buildSalesSampleTable = (data: ProductSalesData["monthlySales"]): string => {
  if (data.length === 0) return "暂无数据";

  const sampleRows = data.length > 10
    ? [
      ...data.slice(0, 5).map((item) => `| ${item.month} | ${formatSales(item.sales)} |`),
      `| ... | 已省略 ${data.length - 10} 条，完整明细见附录 |`,
      ...data.slice(-5).map((item) => `| ${item.month} | ${formatSales(item.sales)} |`),
    ]
    : data.map((item) => `| ${item.month} | ${formatSales(item.sales)} |`);

  return `| 月份 | 销量 |
|---|---|
${sampleRows.join("\n")}`;
};

const buildFullSalesTable = (data: ProductSalesData["monthlySales"]): string => {
  if (data.length === 0) return "暂无数据";

  return `| 月份 | 销量 |
|---|---|
${data.map((item) => `| ${item.month} | ${formatSales(item.sales)} |`).join("\n")}`;
};

const buildPlanSummary = (table: MPSTableRow[]): ReportPlanSummary | null => {
  if (table.length === 0) return null;

  const totalPeriods = table.length;
  const avgServiceLevel = table.reduce((sum, row) => sum + (row.service_level ?? 0), 0) / totalPeriods;
  const totalStockout = table.reduce((sum, row) => sum + (row.stockout ?? 0), 0);
  const avgInventory = table.reduce((sum, row) => sum + (row.ending_inventory ?? 0), 0) / totalPeriods;
  const periodsWithStockout = table.filter((row) => (row.stockout ?? 0) > 0).length;

  return {
    avgServiceLevel,
    totalStockout,
    avgInventory,
    periodsWithStockout,
    totalPeriods,
  };
};

export const buildReportViewModel = (
  state: ExperimentState,
  productSalesData: ProductSalesData | null,
  modelObservability: Record<string, Record<string, unknown>> = {},
): ReportViewModel => {
  const safeModelObservability = sanitizeModelObservabilityMap(modelObservability);
  const sales = productSalesData?.monthlySales ?? [];
  const hasTrainingRange =
    state.data_window_train_start_index !== null &&
    state.data_window_train_end_index !== null;
  const hasEvaluationRange =
    state.data_window_evaluate_start_index !== null &&
    state.data_window_evaluate_end_index !== null;

  const trainingData = hasTrainingRange
    ? sales.slice(state.data_window_train_start_index!, state.data_window_train_end_index! + 1)
    : [];
  const evaluationData = hasEvaluationRange
    ? sales.slice(
      state.data_window_evaluate_start_index!,
      state.data_window_evaluate_end_index! + 1,
    )
    : [];

  const allModels: ReportModelSummary[] = [];

  if (state.moving_average_completed) {
    allModels.push({
      name: "移动平均法",
      params: `移动平均窗口：${state.moving_average_window == null ? "未设置" : `${state.moving_average_window} 期`}`,
      rmse: state.moving_average_metrics_rmse,
      mae: state.moving_average_metrics_mae,
      r2: state.moving_average_metrics_r2,
    });
  }

  if (state.exponential_smoothing_completed) {
    allModels.push({
      name: "指数平滑法",
      params: `平滑系数 α：${state.exponential_smoothing_alpha ?? "未设置"}`,
      rmse: state.exponential_smoothing_metrics_rmse,
      mae: state.exponential_smoothing_metrics_mae,
      r2: state.exponential_smoothing_metrics_r2,
    });
  }

  if (state.arima_completed) {
    allModels.push({
      name: "ARIMA 模型",
      params: formatArimaParams(state, safeModelObservability.arima),
      rmse: state.arima_metrics_rmse,
      mae: state.arima_metrics_mae,
      r2: state.arima_metrics_r2,
    });
  }

  if (state.lstm_completed) {
    allModels.push({
      name: "LSTM 模型",
      params: formatLstmParams(state, safeModelObservability.lstm),
      rmse: state.lstm_metrics_rmse,
      mae: state.lstm_metrics_mae,
      r2: state.lstm_metrics_r2,
    });
  }

  if (state.ensemble_weighted_completed) {
    allModels.push({
      name: "加权平均融合",
      params: `基础模型：${getEnsembleParams(state.ensemble_weighted_base_models)}`,
      rmse: state.ensemble_weighted_metrics_rmse,
      mae: state.ensemble_weighted_metrics_mae,
      r2: state.ensemble_weighted_metrics_r2,
    });
  }

  if (state.ensemble_boosting_completed) {
    allModels.push({
      name: "Boosting 融合",
      params: formatBoostingParams(
        state.ensemble_boosting_base_models,
        safeModelObservability.boosting,
      ),
      rmse: state.ensemble_boosting_metrics_rmse,
      mae: state.ensemble_boosting_metrics_mae,
      r2: state.ensemble_boosting_metrics_r2,
    });
  }

  if (state.ensemble_stacking_completed) {
    allModels.push({
      name: "Stacking 融合",
      params: `基础模型：${getEnsembleParams(state.ensemble_stacking_base_models)}`,
      rmse: state.ensemble_stacking_metrics_rmse,
      mae: state.ensemble_stacking_metrics_mae,
      r2: state.ensemble_stacking_metrics_r2,
    });
  }

  const metricsMap = {
    ma: {
      rmse: state.moving_average_metrics_rmse,
      mae: state.moving_average_metrics_mae,
      r2: state.moving_average_metrics_r2,
    },
    exp: {
      rmse: state.exponential_smoothing_metrics_rmse,
      mae: state.exponential_smoothing_metrics_mae,
      r2: state.exponential_smoothing_metrics_r2,
    },
    arima: {
      rmse: state.arima_metrics_rmse,
      mae: state.arima_metrics_mae,
      r2: state.arima_metrics_r2,
    },
    lstm: {
      rmse: state.lstm_metrics_rmse,
      mae: state.lstm_metrics_mae,
      r2: state.lstm_metrics_r2,
    },
    ensemble_weighted: {
      rmse: state.ensemble_weighted_metrics_rmse,
      mae: state.ensemble_weighted_metrics_mae,
      r2: state.ensemble_weighted_metrics_r2,
    },
    ensemble_boosting: {
      rmse: state.ensemble_boosting_metrics_rmse,
      mae: state.ensemble_boosting_metrics_mae,
      r2: state.ensemble_boosting_metrics_r2,
    },
    ensemble_stacking: {
      rmse: state.ensemble_stacking_metrics_rmse,
      mae: state.ensemble_stacking_metrics_mae,
      r2: state.ensemble_stacking_metrics_r2,
    },
  } satisfies Record<SelectedBestModel, ModelMetrics>;

  return {
    trainingData,
    evaluationData,
    allModels,
    bestModelMetrics: state.selected_best_model ? metricsMap[state.selected_best_model] : null,
    baselineEvaluation: evaluateOuterBaselines(
      sales,
      state.data_window_train_start_index,
      state.data_window_train_end_index,
      state.data_window_evaluate_start_index,
      state.data_window_evaluate_end_index,
    ),
    modelObservability: safeModelObservability,
    planSummary: buildPlanSummary(state.production_mps_table),
  };
};

export const buildExperimentReportMarkdown = ({
  state,
  userInfo,
  analyses,
  viewModel,
  quizResults,
}: BuildExperimentReportMarkdownInput): string => {
  const currentDate = new Date().toLocaleString("zh-CN", { hour12: false });
  const reportOwner = userInfo?.full_name || "学生";
  const reportTitleOwner = /[A-Za-z0-9]$/.test(reportOwner)
    ? `${reportOwner} 的`
    : `${reportOwner}的`;
  const [period1, period2] = state.production_mps_table;
  const selectedModelLabel = state.selected_best_model
    ? MODEL_LABELS[state.selected_best_model]
    : "未设置";
  const fallbackSummary = summarizeFallbackUncertainty(state.production_forecast_results);
  const fallbackAuditRows = fallbackSummary.fallbackCount > 0
    ? `| 回退估计期数 | ${fallbackSummary.fallbackCount} 期（需结合业务经验复核） |
| 回退原因 | ${escapeMarkdownTableCell(fallbackSummary.reasons.join("；") || "未提供具体原因")} |`
    : "";
  const productionForecasts = state.production_forecast_results ?? [];
  const calibrationSources = Array.from(new Set(
    productionForecasts
      .map((point) => point.calibration_source)
      .filter((value): value is string => Boolean(value)),
  )).map(formatEvidenceSource);
  const calibrationCounts = productionForecasts
    .filter((point) => (
      !point.bias_diagnostic_source
      || point.bias_diagnostic_source === point.calibration_source
    ))
    .map((point) => point.calibration_count)
    .filter((value): value is number => typeof value === "number");
  const biasDiagnosticSources = Array.from(new Set(
    productionForecasts
      .map((point) => point.bias_diagnostic_source)
      .filter((value): value is string => Boolean(value)),
  )).map(formatEvidenceSource);
  const biasDiagnosticCounts = productionForecasts
    .filter((point) => Boolean(point.bias_diagnostic_source))
    .map((point) => point.calibration_count)
    .filter((value): value is number => typeof value === "number");
  const formatCountRange = (values: number[]) => {
    if (values.length === 0) return "未提供";
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    return minimum === maximum ? `n=${minimum}` : `n=${minimum}–${maximum}`;
  };
  const currentProductionForecasts = productionForecasts.filter(hasPredictionInterval);
  const legacyForecastCount = productionForecasts.length - currentProductionForecasts.length;
  const intervalKinds = Array.from(new Set(
    currentProductionForecasts.map(
      (point) => PRODUCTION_INTERVAL_KIND_LABELS[point.interval_kind!] ?? "未识别范围",
    ),
  ));
  const coverageClaims = Array.from(new Set(
    currentProductionForecasts.map(
      (point) => PRODUCTION_COVERAGE_CLAIM_LABELS[point.coverage_claim!] ?? "未识别声明",
    ),
  ));
  const p99Values = productionForecasts
    .map((point) => point.upper_error_p99)
    .filter((value): value is number => (
      typeof value === "number" && Number.isFinite(value)
    ));
  const coverageExplanation = coverageClaims.includes("不声明覆盖保证")
    ? "“不声明覆盖保证”表示该经验范围没有名义覆盖保证。"
    : coverageClaims.includes("模型名义覆盖水平")
      ? "模型名义覆盖水平来自模型分布假设；当前短评估区间不足以验证长期覆盖表现。"
      : "旧版预测没有保存可复核的覆盖率声明。";
  const uncertaintyAuditSection = productionForecasts.length === 0
    ? "暂无已保存的生产预测不确定性元数据。"
    : `${legacyForecastCount > 0
      ? `> **历史预测说明**：${legacyForecastCount} 期历史预测记录未保存预测区间字段；已有点预测和误差标准差仍可用于当前安全库存与主生产计划计算，但不能据此展示预测区间。重新训练后可获得完整区间说明。\n\n`
      : ""}| 证据项 | 保存值 |
|--------|--------|
| 预测范围类型 | ${escapeMarkdownTableCell(intervalKinds.join("、") || "不可用")} |
| 覆盖率声明 | ${escapeMarkdownTableCell(coverageClaims.join("、") || "不可用")} |
| 区间/误差校准来源 | ${escapeMarkdownTableCell(calibrationSources.join("、") || "未提供")} |
| 区间/误差校准样本数 | ${formatCountRange(calibrationCounts)} |
| 偏差诊断来源 | ${escapeMarkdownTableCell(biasDiagnosticSources.join("、") || "未提供")} |
| 偏差诊断样本数 | ${formatCountRange(biasDiagnosticCounts)} |
| 单侧 P99 压力偏移 | ${p99Values.length > 0 ? `${Math.min(...p99Values).toFixed(2)}–${Math.max(...p99Values).toFixed(2)}（诊断）` : "未提供"} |

${coverageExplanation} P99 是独立压力诊断，不进入当前固定一个月提前期的 \`Z × σ\` 安全库存公式，也不等同于 99% 服务水平。`;
  const baselineComparisonSection = viewModel.baselineEvaluation
    ? `### 简单基线（同一外层选择评估集）

| 基线 | RMSE | MAE |
|------|------|-----|
${viewModel.baselineEvaluation.baselines
  .map((baseline) => `| ${escapeMarkdownTableCell(baseline.label)}${baseline.kind === viewModel.baselineEvaluation?.best.kind ? "（最佳基线）" : ""} | ${formatMetricValue(baseline.rmse)} | ${formatMetricValue(baseline.mae)} |`)
  .join("\n")}

最佳基线为 **${viewModel.baselineEvaluation.best.label}**。RMSE 相对改进率定义为 \`1 - 模型 RMSE / 最佳基线 RMSE\`；正值表示模型优于基线。`
    : "### 简单基线\n\n数据窗口不足，无法复算简单基线。";
  const selectedSkill = viewModel.baselineEvaluation
    ? calculateRmseSkill(
      viewModel.bestModelMetrics ?? { rmse: null },
      viewModel.baselineEvaluation.best.rmse,
    )
    : null;
  const observabilityEntries = Object.entries(
    sanitizeModelObservabilityMap(viewModel.modelObservability),
  );
  const observabilitySection = observabilityEntries.length === 0
    ? "暂无可用的活动模型训练元数据；旧训练记录可能需要重新训练后才能生成完整审计信息。"
    : observabilityEntries
      .map(([modelType, metadata]) => {
        const label = getObservabilityModelName(modelType);
        const summary = buildStudentObservabilitySummary(metadata);
        if (summary.length === 0) {
          return `#### ${label}

暂无可向学生展示的训练摘要。`;
        }
        return `#### ${label}

| 摘要项 | 内容 |
|--------|------|
${summary
  .map((item) => `| ${escapeMarkdownTableCell(item.label)} | ${escapeMarkdownTableCell(item.value)} |`)
  .join("\n")}`;
      })
      .join("\n\n");

  const periodComparisonSection = !period1 || !period2
    ? "**📝 说明：数据不完整**"
    : `| 变量/参数 | 第 1 期（参考） | 第 2 期（学习） |
|---|---|---|
| **需求与库存** | | |
| 需求预测 | ${period1.demand_forecast?.toLocaleString()} | ${period2.demand_forecast?.toLocaleString()} |
| 期初库存 | ${period1.beginning_inventory?.toLocaleString()} | ${period2.beginning_inventory?.toLocaleString()} |
| 安全库存 | ${period1.safety_stock?.toLocaleString()} | ${period2.safety_stock?.toLocaleString()} |
| 预测量 | ${period1.forecast_quantity?.toLocaleString()} | ${period2.forecast_quantity?.toLocaleString()} |
| **生产与产出** | | |
| 计划生产 (投入量) | ${period1.planned_production?.toLocaleString()} | ${period2.planned_production?.toLocaleString()} |
| 产出量 | ${period1.production_output?.toLocaleString()} | ${period2.production_output?.toLocaleString()} |
| **结果与评估** | | |
| 期末库存 | ${period1.ending_inventory?.toLocaleString()} | ${period2.ending_inventory?.toLocaleString()} |
| 计划内模拟缺货量 | ${period1.stockout?.toLocaleString()} | ${period2.stockout?.toLocaleString()} |
| 计划内模拟服务水平 | ${((period1.service_level ?? 0) * 100).toFixed(1)}% | ${((period2.service_level ?? 0) * 100).toFixed(1)}% |
`;

  const mpsTableSection = state.production_mps_table.length > 0
    ? `| 周期 | 预测需求 | 安全库存 | 预测量 | 计划生产 (投入量) | 期初库存 | 产出量 | 期末库存 | 计划内模拟缺货量 | 计划内模拟服务水平 |
|------|----------|----------|--------|----------|----------|--------|----------|--------|----------|
${state.production_mps_table
  .map(
    (row) => `| ${row.period_label} | ${row.demand_forecast} | ${row.safety_stock} | ${row.forecast_quantity} | ${row.planned_production} | ${row.beginning_inventory} | ${row.production_output} | ${row.ending_inventory} | ${row.stockout} | ${((row.service_level ?? 0) * 100).toFixed(1)}% |`,
  )
  .join("\n")}`
    : "**📝 说明：生产计划数据未保存**";

  const planSummarySection = viewModel.planSummary
    ? `| 指标 | 结果 |
|------|------|
| 平均计划内模拟服务水平 | ${(viewModel.planSummary.avgServiceLevel * 100).toFixed(1)}% |
| 累计模拟欠交 | ${viewModel.planSummary.totalStockout.toLocaleString()} 件·月 |
| 平均期末库存 | ${Math.round(viewModel.planSummary.avgInventory).toLocaleString()} 件 |
| 计划内模拟缺货周期数 | ${viewModel.planSummary.periodsWithStockout} / ${viewModel.planSummary.totalPeriods} |

累计模拟欠交为各月期末欠交之和；同一欠交跨月持续时重复计入，不代表不同需求的缺货件数。

平均计划内模拟服务水平是各期数量指标的算术平均，与选择 Z 值时使用的周期服务水平（不缺货概率）口径不同，不能据此判断概率目标是否达成。`
    : "**📝 说明：无汇总数据**";

  const quizResultsSection = `${buildQuizResultSection("预测模型知识测验", quizResults?.model)}

${buildQuizResultSection("生产计划知识测验", quizResults?.plan)}`;

  const salesSummarySection = `| 数据集 | 总条数 | 有效销量 | 起止月份 | 最小销量 | 最大销量 | 平均销量 | 样本方差 | 样本标准差 |
|------|------|------|------|------|------|------|------|------|
${buildSalesSummaryRow("训练集", viewModel.trainingData)}
${buildSalesSummaryRow("外层选择评估集", viewModel.evaluationData)}`;

  return `# ${reportTitleOwner}实验报告

## 报告信息

- **学生姓名**：${userInfo?.full_name || "未知"}
- **学生账号**：${userInfo?.username || "未知"}
- **实验开始时间**：${formatDate(state.start_time)}
- **报告生成时间**：${currentDate}

---

## 一、实验概述

### 1.1 实验选择
| 项目 | 内容 |
|------|------|
| 行业 | ${state.selected_industry || "未设置"} |
| 公司 | ${state.selected_company || "未设置"} |
| 产品 | ${state.selected_product || "未设置"} |

### 1.2 数据预处理

#### 数据窗口统计摘要
${salesSummarySection}

#### 训练集样例（${viewModel.trainingData.length} 条）
${buildSalesSampleTable(viewModel.trainingData)}

#### 外层选择评估集样例（${viewModel.evaluationData.length} 条）
${buildSalesSampleTable(viewModel.evaluationData)}

### 1.3 分析
${stripHtmlTags(analyses.data)}

---

## 二、模型性能对比

本节使用的时间靠后区间是 **外层选择评估集**：它用于跨模型比较和选优，不是模型选定后仍未使用的独立最终测试集。冠军分数可能带有选择乐观偏差。

${baselineComparisonSection}

| 模型 | 参数 | RMSE | MAE | R²（辅助） | RMSE 相对改进率 |
|------|------|------|-----|------------|-------------------------|
${viewModel.allModels.map((model) => {
  const skill = viewModel.baselineEvaluation
    ? calculateRmseSkill(model, viewModel.baselineEvaluation.best.rmse)
    : null;
  return `| ${escapeMarkdownTableCell(model.name)} | ${escapeMarkdownTableCell(model.params)} | ${formatMetricValue(model.rmse)} | ${formatMetricValue(model.mae)} | ${formatMetricValue(model.r2)} | ${skill === null ? "不适用" : `${(skill * 100).toFixed(2)}%`} |`;
}).join("\n")}

### 分析
${stripHtmlTags(analyses.comparison)}

---

## 三、后续使用模型选择

**选定模型**: ${selectedModelLabel}

| 指标 | 值 |
|------|-----|
| RMSE | ${formatMetricValue(viewModel.bestModelMetrics?.rmse)} |
| MAE | ${formatMetricValue(viewModel.bestModelMetrics?.mae)} |
| R²（短区间下仅作辅助） | ${formatMetricValue(viewModel.bestModelMetrics?.r2)} |
| RMSE 相对改进率 | ${selectedSkill === null ? "不适用" : `${(selectedSkill * 100).toFixed(2)}%`} |

${selectedSkill === null
  ? "> **基线结论**：当前缺少可比较的所选模型指标或简单基线，无法判断所选模型是否优于基线。"
  : selectedSkill <= 0
    ? `> **基线结论**：所选模型没有优于最佳简单基线（${viewModel.baselineEvaluation?.best.label}）。更复杂不等于更准确，应结合可解释性重新审视选择。`
    : "> **基线结论**：所选模型在当前外层选择评估集上优于最佳简单基线；该结论仍不是独立最终测试集估计。"}

### 分析
${stripHtmlTags(analyses.selection)}

---

## 四、生产计划参数计算结果
（以第 1 期和第 2 期为例）

### 4.1 规划参数
| 参数 | 值 |
|------|-----|
| 目标服务水平 | ${state.production_target_service_level == null ? "未设置" : `${state.production_target_service_level * 100}%`} |
| 安全库存 Z 值 | ${state.production_safety_stock_z_score ?? "未设置"} |
| 安全库存公式 | max(0, round(Z × 规划波动尺度))，通常采用误差标准差；外层范围明显偏窄时至少取外层 RMSE；提前期固定为 1 个月 |
| 产能模式 | ${formatCapacityMode(state)} |
| 产能上限/期 | ${state.production_capacity == null ? "未设置" : `${state.production_capacity.toLocaleString()} 件`} |
${fallbackAuditRows}

### 4.2 数据对比
${periodComparisonSection}

### 4.3 不确定性证据审计
${uncertaintyAuditSection}

### 4.4 分析
${stripHtmlTags(analyses.params)}

---

## 五、生产计划决策结果

### 5.1 完整主生产计划表（MPS）
${mpsTableSection}

### 5.2 计划总体评估
${planSummarySection}

### 5.3 分析
${stripHtmlTags(analyses.decision)}

---

## 六、知识测验答题记录

${quizResultsSection}

<div class="report-appendix-break"></div>

## 附录：技术证据与原始销量明细

### A.1 训练集完整明细（${viewModel.trainingData.length} 条）
${buildFullSalesTable(viewModel.trainingData)}

### A.2 外层选择评估集完整明细（${viewModel.evaluationData.length} 条）
${buildFullSalesTable(viewModel.evaluationData)}

### A.3 模型训练、校准与融合技术附录

以下内容只展示面向学生的固定中文摘要字段。未知字段、内部路径、运行标识、文件名、哈希、异常堆栈以及原始预测或残差数组均不展示。

${observabilitySection}`;
};
