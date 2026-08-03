import type { ModelMetrics, ProductSalesData } from "../store/experiment/types";

export type BaselineKind = "mean" | "naive" | "seasonal_naive";

export interface BaselineEvaluation {
  kind: BaselineKind;
  label: string;
  predictions: number[];
  rmse: number;
  mae: number;
  seasonalPeriod: number | null;
}

export interface BaselineEvaluationSummary {
  actual: number[];
  baselines: BaselineEvaluation[];
  best: BaselineEvaluation;
}

const BASELINE_LABELS: Record<BaselineKind, string> = {
  mean: "训练均值",
  naive: "末值延续基线",
  seasonal_naive: "同季延续基线",
};

const monthIndex = (value: string): number | null => {
  const match = /^(\d{4})[-/年](\d{1,2})(?:月)?$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return year * 12 + month - 1;
};

const inferSeasonalPeriod = (
  rows: ProductSalesData["monthlySales"],
): number | null => {
  if (rows.length < 12) return null;
  const indices = rows.map((row) => monthIndex(row.month));
  if (indices.some((value) => value === null)) return null;
  for (let index = 1; index < indices.length; index += 1) {
    if (indices[index]! - indices[index - 1]! !== 1) return null;
  }
  return 12;
};

const inferForecastHorizons = (
  trainRows: ProductSalesData["monthlySales"],
  evaluateRows: ProductSalesData["monthlySales"],
): number[] | null => {
  const trainEndRow = trainRows.at(-1);
  if (!trainEndRow) return null;
  const trainEndMonth = monthIndex(trainEndRow.month);
  if (trainEndMonth === null) return null;

  const horizons: number[] = [];
  let previousMonth = trainEndMonth;
  for (const row of evaluateRows) {
    const evaluationMonth = monthIndex(row.month);
    if (evaluationMonth === null || evaluationMonth <= previousMonth) return null;
    horizons.push(evaluationMonth - trainEndMonth);
    previousMonth = evaluationMonth;
  }
  return horizons;
};

const calculateErrors = (actual: number[], predicted: number[]) => {
  const errors = actual.map((value, index) => value - predicted[index]!);
  return {
    rmse: Math.sqrt(errors.reduce((sum, value) => sum + value ** 2, 0) / errors.length),
    mae: errors.reduce((sum, value) => sum + Math.abs(value), 0) / errors.length,
  };
};

const buildForecast = (
  history: number[],
  steps: number,
  kind: BaselineKind,
  seasonalPeriod: number | null,
  forecastHorizons: number[] | null,
): number[] => {
  if (kind === "mean") {
    const mean = history.reduce((sum, value) => sum + value, 0) / history.length;
    return Array.from({ length: steps }, () => mean);
  }
  if (kind === "naive") {
    return Array.from({ length: steps }, () => history[history.length - 1]!);
  }
  if (
    !seasonalPeriod
    || history.length < seasonalPeriod
    || !forecastHorizons
    || forecastHorizons.length !== steps
  ) return [];
  const tail = history.slice(-seasonalPeriod);
  return forecastHorizons.map((horizon) => tail[(horizon - 1) % seasonalPeriod]!);
};

export const evaluateOuterBaselines = (
  monthlySales: ProductSalesData["monthlySales"] | null | undefined,
  trainStart: number | null,
  trainEnd: number | null,
  evaluateStart: number | null,
  evaluateEnd: number | null,
): BaselineEvaluationSummary | null => {
  if (
    !monthlySales
    || trainStart === null
    || trainEnd === null
    || evaluateStart === null
    || evaluateEnd === null
    || trainStart < 0
    || trainStart > trainEnd
    || trainEnd >= evaluateStart
    || evaluateStart > evaluateEnd
    || evaluateEnd >= monthlySales.length
  ) {
    return null;
  }
  const trainRows = monthlySales.slice(trainStart, trainEnd + 1);
  const evaluateRows = monthlySales.slice(evaluateStart, evaluateEnd + 1);
  const history = trainRows.map((row) => row.sales);
  const actual = evaluateRows.map((row) => row.sales);
  if (
    history.length === 0
    || actual.length === 0
    || history.some((value) => typeof value !== "number" || !Number.isFinite(value))
    || actual.some((value) => typeof value !== "number" || !Number.isFinite(value))
  ) {
    return null;
  }

  const numericHistory = history as number[];
  const numericActual = actual as number[];
  const forecastHorizons = inferForecastHorizons(trainRows, evaluateRows);
  const seasonalPeriod = forecastHorizons ? inferSeasonalPeriod(trainRows) : null;
  const candidates: Array<{ kind: BaselineKind; period: number | null }> = [
    { kind: "mean", period: null },
    { kind: "naive", period: null },
    ...(seasonalPeriod ? [{ kind: "seasonal_naive" as const, period: seasonalPeriod }] : []),
  ];
  const baselines = candidates.map(({ kind, period }) => {
    const predictions = buildForecast(
      numericHistory,
      numericActual.length,
      kind,
      period,
      forecastHorizons,
    );
    const errors = calculateErrors(numericActual, predictions);
    return {
      kind,
      label: BASELINE_LABELS[kind],
      predictions,
      rmse: errors.rmse,
      mae: errors.mae,
      seasonalPeriod: period,
    };
  });
  const best = baselines.reduce((winner, candidate) => (
    candidate.rmse < winner.rmse ? candidate : winner
  ));
  return { actual: numericActual, baselines, best };
};

export const calculateRmseSkill = (
  metrics: Pick<ModelMetrics, "rmse">,
  baselineRmse: number | null | undefined,
): number | null => {
  if (
    metrics.rmse === null
    || !Number.isFinite(metrics.rmse)
    || baselineRmse === null
    || baselineRmse === undefined
    || !Number.isFinite(baselineRmse)
    || baselineRmse <= 0
  ) {
    return null;
  }
  return 1 - metrics.rmse / baselineRmse;
};
