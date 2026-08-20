/**
 * Fail-fast sentinels for the model semantics taught to students.
 *
 * The Python model metadata and the student-facing introductions cannot import
 * one another. These short anchors intentionally cover only the defining
 * choices that would make a model's name misleading if either side drifted;
 * they are not copies of the full teaching paragraphs.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

export type ModelTeachingContractId =
  | "ma"
  | "es"
  | "arima"
  | "lstm"
  | "weighted_avg"
  | "boosting"
  | "stacking";

export interface ModelTeachingAnchor {
  id: string;
  snippet: string;
}

export interface ModelTeachingSourceContract {
  file: string;
  anchors: readonly ModelTeachingAnchor[];
}

export interface ModelTeachingContract {
  model: ModelTeachingContractId;
  backend: ModelTeachingSourceContract;
  frontend: readonly ModelTeachingSourceContract[];
}

const studentIntro = (modelDirectory: string): string =>
  `src/views/shiyan/pages/models/${modelDirectory}/Intro.tsx`;
const BASE_MODEL_FLOW = "src/views/shiyan/pages/models/ModelIntroductionFlow.tsx";
const ENSEMBLE_MODEL_FLOW = "src/views/shiyan/pages/models/EnsembleModelIntroductionFlow.tsx";

export const MODEL_TEACHING_CONTRACTS = [
  {
    model: "ma",
    backend: {
      file: "py/src/models/ma.py",
      anchors: [
        { id: "recursive-strategy", snippet: 'FORECAST_STRATEGY = "recursive_roll_forward"' },
        { id: "window-mean", snippet: "avg = float(np.mean(history_buffer))" },
        { id: "roll-prediction-forward", snippet: "history_buffer.append(avg)" },
      ],
    },
    frontend: [
      {
        file: studentIntro("MovingAverage"),
        anchors: [
          { id: "observations-arithmetic-mean", snippet: "最近 n 期观测值的算术平均预测下一期" },
          { id: "recursive-multi-step", snippet: "把预测值滚入窗口" },
          { id: "arima-ma-is-innovation", snippet: "MA(q) 建模历史创新项" },
          { id: "not-the-same-algorithm", snippet: "两者不是同一种算法" },
          { id: "recursive-example", snippet: "40.00 → 43.33 → 44.44" },
          { id: "flat-alternative-example", snippet: "40.00 → 40.00 → 40.00" },
        ],
      },
      {
        file: BASE_MODEL_FLOW,
        anchors: [
          { id: "shared-ma-definition", snippet: "本页 MA 指简单/递推移动平均" },
          { id: "shared-arima-ma-disambiguation", snippet: "ARIMA 名称中的 MA(q) 则建模历史创新项" },
          { id: "shared-recursive-example", snippet: "40.00 → 43.33 → 44.44" },
        ],
      },
    ],
  },
  {
    model: "es",
    backend: {
      file: "py/src/models/es.py",
      anchors: [
        { id: "flat-ses-strategy", snippet: 'FORECAST_STRATEGY = "flat_simple_exponential_smoothing"' },
        { id: "fixed-user-alpha", snippet: "alpha 由用户指定且不会被优化" },
        { id: "flat-multi-step", snippet: "多步未来销量预测为水平外推" },
      ],
    },
    frontend: [
      {
        file: studentIntro("ExponentialSmoothing"),
        anchors: [
          { id: "fixed-user-alpha", snippet: "本系统不自动估计 α" },
          { id: "estimate-initial-level", snippet: "用训练数据估计一次指数平滑的初始水平" },
          { id: "flat-multi-step", snippet: "多步预测保持水平不变" },
        ],
      },
      {
        file: BASE_MODEL_FLOW,
        anchors: [
          { id: "shared-fixed-user-alpha", snippet: "α 由用户固定输入，训练过程不会自动估计" },
          { id: "shared-flat-multi-step", snippet: "多期未来销量预测为水平外推" },
        ],
      },
    ],
  },
  {
    model: "arima",
    backend: {
      file: "py/src/models/arima.py",
      anchors: [
        { id: "arima-strategy", snippet: 'FORECAST_STRATEGY = "arima_multi_step_forecast"' },
        { id: "student-selected-d", snippet: "d=d," },
        { id: "non-seasonal", snippet: "seasonal=False," },
        { id: "stepwise-search", snippet: "stepwise=True," },
        { id: "information-criterion", snippet: "information_criterion=criterion," },
      ],
    },
    frontend: [
      {
        file: studentIntro("ARIMA"),
        anchors: [
          { id: "fixed-d-aicc-stepwise", snippet: "固定 d 下执行一次以 AICc 为目标的逐步搜索" },
          { id: "ma-q-is-innovation", snippet: "MA(q) 建模历史创新项" },
          { id: "not-observation-average", snippet: "不对最近 q 期观测值求算术平均" },
          { id: "not-the-same-algorithm", snippet: "两者不是同一种算法" },
        ],
      },
      {
        file: BASE_MODEL_FLOW,
        anchors: [
          { id: "shared-ma-q-is-innovation", snippet: "ARIMA 中的 MA(q) 建模历史创新项" },
          { id: "shared-not-observation-average", snippet: "不对最近 q 期观测值求算术平均" },
          { id: "shared-aicc-stepwise", snippet: "一次以 AICc 为目标的启发式逐步搜索" },
        ],
      },
    ],
  },
  {
    model: "lstm",
    backend: {
      file: "py/src/models/lstm.py",
      anchors: [
        { id: "direct-multi-horizon", snippet: 'DIRECT_FORECAST_STRATEGY = "direct_multi_horizon"' },
        { id: "dense-horizon-output", snippet: "Dense(forecast_horizon)" },
        { id: "history-only-input", snippet: "不读取未来特征值" },
      ],
    },
    frontend: [
      {
        file: studentIntro("LSTM"),
        anchors: [
          { id: "direct-multi-step", snippet: "直接多步全连接输出层" },
          { id: "recurrence-is-in-input-window", snippet: "循环计算发生在输入的历史回看窗口内" },
          { id: "one-shot-horizon-not-rolled-back", snippet: "预测跨度由全连接输出层一次生成，不会逐期把预测值滚回输入" },
          { id: "no-future-features", snippet: "不会读取未来特征轨迹" },
        ],
      },
      {
        file: BASE_MODEL_FLOW,
        anchors: [
          { id: "shared-direct-multi-step", snippet: "直接多步预测模型，一次输出整个评估跨度" },
          { id: "shared-recurrence-is-in-input-window", snippet: "循环计算发生在输入的历史回看窗口内" },
          { id: "shared-one-shot-horizon-not-rolled-back", snippet: "预测跨度由全连接输出层一次生成，不会逐期把预测值滚回输入" },
        ],
      },
    ],
  },
  {
    model: "weighted_avg",
    backend: {
      file: "py/src/models/weighted_avg.py",
      anchors: [
        { id: "inverse-residual-mse", snippet: 'FORECAST_STRATEGY = "validation_residual_mse_weighted_average"' },
        {
          id: "stable-inverse-mse-ratio",
          snippet: "np.exp(2.0 * (minimum_log_rms - float(log_rms)))",
        },
        { id: "reliability", snippet: "reliability = len(targets) / (len(targets) + model_count + 1.0)" },
        { id: "equal-weight-shrinkage", snippet: "(1.0 - reliability) * uniform_weight" },
      ],
    },
    frontend: [
      {
        file: studentIntro("WeightedEnsemble"),
        anchors: [
          { id: "selection-residual-mse", snippet: "基于选择段残差 MSE 的倒数加权" },
          { id: "inverse-mse", snippet: "1 / MSE 得到候选权重" },
          { id: "equal-weight-shrinkage", snippet: "向等权组合收缩" },
          { id: "separate-calibration", snippet: "更晚的选择后校准段" },
        ],
      },
      {
        file: ENSEMBLE_MODEL_FLOW,
        anchors: [
          { id: "shared-inverse-residual-mse", snippet: "选择段的残差 MSE 倒数形成候选权重" },
          { id: "shared-equal-weight-shrinkage", snippet: "向等权组合收缩" },
          { id: "shared-separate-calibration", snippet: "更晚且不重叠的校准段" },
        ],
      },
    ],
  },
  {
    model: "boosting",
    backend: {
      file: "py/src/models/boosting.py",
      anchors: [
        { id: "residual-additive-strategy", snippet: 'FORECAST_STRATEGY = "greedy_residual_additive_ensemble"' },
        { id: "stage-zero-baseline", snippet: "choose_stage_zero_baseline(" },
        { id: "nonnegative-line-search", snippet: "_nonnegative_line_search(" },
        { id: "signed-residuals", snippet: "中间残差保持有符号" },
        { id: "post-line-search-shrinkage-disabled", snippet: '"enabled": False' },
        { id: "post-line-search-shrinkage-factor-one", snippet: '"factor": 1.0' },
      ],
    },
    frontend: [
      {
        file: studentIntro("BoostingEnsemble"),
        anchors: [
          { id: "residual-boosting-not-adaboost", snippet: "Boosting 指残差提升融合，不是 AdaBoost" },
          { id: "stage-zero-baseline", snippet: "确定第 0 阶段" },
          { id: "signed-residuals", snippet: "有符号残差" },
          { id: "nonnegative-coefficients", snippet: "重新估计非负系数" },
          { id: "no-post-line-search-shrinkage", snippet: "shrinkage 因子为 1.0" },
        ],
      },
      {
        file: ENSEMBLE_MODEL_FLOW,
        anchors: [
          { id: "shared-stage-zero-baseline", snippet: "选择第 0 阶段，再让异构候选逐轮拟合有符号残差" },
          { id: "shared-nonnegative-line-search", snippet: "非负平方损失线搜索求阶段系数" },
          { id: "shared-no-post-line-search-shrinkage", snippet: "shrinkage 因子为 1.0" },
        ],
      },
    ],
  },
  {
    model: "stacking",
    backend: {
      file: "py/src/models/stacking.py",
      anchors: [
        { id: "rolling-origin-oof-nnls", snippet: 'FORECAST_STRATEGY = "rolling_origin_oof_nonnegative_least_squares"' },
        { id: "nnls-solver", snippet: "from scipy.optimize import nnls" },
        { id: "expanding-window-oof", snippet: '"oof_strategy": "expanding_window_rolling_origin"' },
        { id: "coefficients-not-normalized", snippet: "系数不人为归一化" },
      ],
    },
    frontend: [
      {
        file: studentIntro("StackingEnsemble"),
        anchors: [
          { id: "oof-meta-features", snippet: "元学习器以基础学习器的折外预测作为输入" },
          { id: "time-ordered-folds", snippet: "最多 3 个扩展窗口滚动起点折" },
          { id: "no-intercept-nnls", snippet: "无截距非负最小二乘" },
          { id: "coefficients-not-sum-one", snippet: "系数不强制总和为 1" },
        ],
      },
      {
        file: ENSEMBLE_MODEL_FLOW,
        anchors: [
          { id: "shared-time-ordered-oof", snippet: "扩展窗口滚动起点方式生成严格按时间顺序的折外预测" },
          { id: "shared-no-intercept-nnls", snippet: "无截距非负最小二乘" },
          { id: "shared-coefficients-not-normalized", snippet: "系数不强制归一化" },
        ],
      },
    ],
  },
] as const satisfies readonly ModelTeachingContract[];

export interface ModelTeachingContractSources {
  backend: ReadonlyMap<string, string>;
  frontend: ReadonlyMap<string, string>;
}

export interface ModelTeachingContractProblem {
  model: ModelTeachingContractId;
  side: "backend" | "frontend";
  file: string;
  anchor: string;
}

function uniqueFiles(side: "backend" | "frontend"): string[] {
  const files = MODEL_TEACHING_CONTRACTS.flatMap((contract) =>
    side === "backend"
      ? [contract.backend.file]
      : contract.frontend.map((source) => source.file)
  );
  return [...new Set(files)];
}

async function readSources(
  root: string,
  files: readonly string[],
  side: "backend" | "frontend",
): Promise<ReadonlyMap<string, string>> {
  const entries = await Promise.all(files.map(async (file) => {
    const absolutePath = path.resolve(root, file);
    try {
      return [file, await readFile(absolutePath, "utf8")] as const;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Cannot read ${side} model-teaching source ${absolutePath}: ${reason}`);
    }
  }));
  return new Map(entries);
}

export async function loadModelTeachingContractSources(
  backendDir: string,
  frontendDir: string,
): Promise<ModelTeachingContractSources> {
  const [backend, frontend] = await Promise.all([
    readSources(backendDir, uniqueFiles("backend"), "backend"),
    readSources(frontendDir, uniqueFiles("frontend"), "frontend"),
  ]);
  return { backend, frontend };
}

export function findModelTeachingContractProblems(
  sources: ModelTeachingContractSources,
): ModelTeachingContractProblem[] {
  const problems: ModelTeachingContractProblem[] = [];

  const inspect = (
    model: ModelTeachingContractId,
    side: "backend" | "frontend",
    contract: ModelTeachingSourceContract,
  ): void => {
    const source = sources[side].get(contract.file) ?? "";
    for (const anchor of contract.anchors) {
      if (!source.includes(anchor.snippet)) {
        problems.push({ model, side, file: contract.file, anchor: anchor.id });
      }
    }
  };

  for (const contract of MODEL_TEACHING_CONTRACTS) {
    inspect(contract.model, "backend", contract.backend);
    for (const frontendSource of contract.frontend) {
      inspect(contract.model, "frontend", frontendSource);
    }
  }

  return problems;
}

export async function assertModelTeachingContractsMatchBackend(
  backendDir: string,
  frontendDir: string,
): Promise<void> {
  const sources = await loadModelTeachingContractSources(backendDir, frontendDir);
  const problems = findModelTeachingContractProblems(sources);
  if (problems.length === 0) return;

  throw new Error(
    "Model teaching contracts drifted from their implementation/student copy:\n  "
    + problems
      .map(({ model, side, file, anchor }) => `[${model}/${side}] ${anchor} missing from ${file}`)
      .join("\n  "),
  );
}
