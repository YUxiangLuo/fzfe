/// <reference types="bun-types" />

import { resolve } from "path";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { SelectedBestModel } from "../store/experiment/types";

mock.restore();

const apiClientModulePath = resolve(import.meta.dir, "../../../utils/apiClient.ts");

const predictionResponse = {
  status: "success",
  results: {
    forecast_evidence: "opaque-signed-forecast-evidence",
    predictions: Array.from({ length: 6 }, (_, index) => ({
      prediction: 101.2 + index,
      std_dev: 3.4,
      upper_error_p99: 8.2,
      uncertainty_source: "model" as const,
      calibration_mean_error: 1.2,
      calibration_count: 6,
      interval_lower: 94 + index,
      interval_upper: 108 + index,
      interval_level: 0.95 as const,
      interval_kind: "model_prediction_interval" as const,
      coverage_claim: "model_nominal" as const,
    })),
  },
};

const preparationResponse = {
  status: "success",
  results: {
    session_id: "22222222-2222-4222-8222-222222222222",
    session_status: "completed" as const,
    completed_step_ids: ["initialize", "fit_model", "finalize"],
    total_steps: 3,
    next_step: null,
    error_message: null,
    preparation_token: "11111111-1111-4111-8111-111111111111",
    prepared_forecast_steps: 12,
    reused_existing: false,
  },
};

const apiPost = mock(async (
  endpoint: string,
  body?: { forecast_steps?: number },
): Promise<any> => endpoint.includes("/production-preparation/")
  ? preparationResponse
  : {
      ...predictionResponse,
      results: {
        ...predictionResponse.results,
        predictions: predictionResponse.results.predictions.slice(0, body?.forecast_steps ?? 6),
      },
    }
);

mock.module(apiClientModulePath, () => ({
  MODEL_API_TIMEOUTS: {
    METADATA: 30_000,
    EXECUTION: 690_000,
    PREDICTION: 690_000,
  },
  apiClient: {
    post: apiPost,
  },
}));

let importVersion = 0;

const loadModelLifecycle = async () => {
  importVersion += 1;
  return await import(`./modelLifecycle.ts?model-lifecycle-test=${importVersion}`);
};

const createApiError = (status: number, message: string) => {
  const error = new Error(`HTTP ${status} - ${message}`) as Error & {
    status?: number;
    payload?: unknown;
  };
  error.status = status;
  error.payload = { error: message };
  return error;
};

describe("modelLifecycle", () => {
  beforeEach(() => {
    apiPost.mockReset();
    apiPost.mockImplementation(async (
      endpoint: string,
      body?: { forecast_steps?: number },
    ) => endpoint.includes("/production-preparation/")
      ? preparationResponse
      : {
          ...predictionResponse,
          results: {
            ...predictionResponse.results,
            predictions: predictionResponse.results.predictions.slice(0, body?.forecast_steps ?? 6),
          },
        }
    );
  });

  it("prepares the production artifact before predicting", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    const result = await predictWithBestModel("ma", 7, 6);

    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiPost).toHaveBeenNthCalledWith(1, "/models/ma/production-preparation/sessions", {
      experiment_id: 7,
      forecast_steps: 6,
    }, {
      timeoutMs: 690_000,
    });
    expect(apiPost).toHaveBeenNthCalledWith(2, "/models/ma/predict", {
      experiment_id: 7,
      forecast_steps: 6,
      preparation_token: preparationResponse.results.preparation_token,
    }, {
      timeoutMs: 690_000,
    });
    expect(result).toEqual(predictionResponse);
  });

  it("rejects a successful prediction response without signed forecast evidence", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: predictionResponse.results.predictions.slice(0, 6),
      },
    });

    await expect(predictWithBestModel("ma", 7, 6)).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
    });
  });

  it("rejects blank forecast evidence after an otherwise valid prediction", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        forecast_evidence: "   ",
        predictions: predictionResponse.results.predictions.slice(0, 6),
      },
    });

    await expect(predictWithBestModel("ma", 7, 6)).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
    });
  });

  it("uses the explicit prepare/predict protocol for ensemble best models", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    await predictWithBestModel("ensemble_weighted", 9, 4);

    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiPost).toHaveBeenNthCalledWith(1, "/models/weighted_avg/production-preparation/sessions", {
      experiment_id: 9,
      forecast_steps: 4,
    }, {
      timeoutMs: 690_000,
    });
    expect(apiPost).toHaveBeenNthCalledWith(2, "/models/weighted_avg/predict", {
      experiment_id: 9,
      forecast_steps: 4,
      preparation_token: preparationResponse.results.preparation_token,
    }, {
      timeoutMs: 690_000,
    });
  });

  it("runs resumable preparation steps until the session completes", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    type RecordedProgress = {
      completedSteps: number;
      totalSteps: number;
      nextStepLabel: string | null;
      status: "ready" | "running" | "failed" | "completed" | "superseded";
    };
    const progress: RecordedProgress[] = [];
    const sessionId = "33333333-3333-4333-8333-333333333333";
    const session = (
      status: "ready" | "completed",
      completed: string[],
      nextStep: { id: string; label: string } | null,
      totalSteps: number,
    ) => ({
      status: "success",
      results: {
        session_id: sessionId,
        session_status: status,
        completed_step_ids: completed,
        total_steps: totalSteps,
        next_step: nextStep,
        error_message: null,
        ...(status === "completed" ? {
          preparation_token: preparationResponse.results.preparation_token,
          prepared_forecast_steps: 12,
        } : {}),
      },
    });
    apiPost.mockResolvedValueOnce(session("ready", [], { id: "initialize", label: "初始化" }, 2));
    apiPost.mockResolvedValueOnce(session("ready", ["initialize"], { id: "fit_model", label: "重拟合" }, 3));
    apiPost.mockResolvedValueOnce(session("ready", ["initialize", "fit_model"], { id: "finalize", label: "组装" }, 3));
    apiPost.mockResolvedValueOnce(session("completed", ["initialize", "fit_model", "finalize"], null, 3));
    apiPost.mockResolvedValueOnce(predictionResponse);

    await predictWithBestModel("ma", 17, 6, {
      onPreparationProgress: (value: RecordedProgress) => progress.push(value),
    });

    expect(apiPost).toHaveBeenCalledTimes(5);
    expect(apiPost).toHaveBeenNthCalledWith(
      2,
      `/models/ma/production-preparation/sessions/${sessionId}/steps/initialize/run`,
      undefined,
      { timeoutMs: 690_000 },
    );
    expect(apiPost).toHaveBeenNthCalledWith(
      4,
      `/models/ma/production-preparation/sessions/${sessionId}/steps/finalize/run`,
      undefined,
      { timeoutMs: 690_000 },
    );
    expect(progress).toEqual([
      { completedSteps: 0, totalSteps: 2, nextStepLabel: "初始化", status: "ready" },
      { completedSteps: 1, totalSteps: 3, nextStepLabel: "重拟合", status: "ready" },
      { completedSteps: 2, totalSteps: 3, nextStepLabel: "组装", status: "ready" },
      { completedSteps: 3, totalSteps: 3, nextStepLabel: null, status: "completed" },
    ]);
  });

  it("rejects a preparation step response from a different session", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        session_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        session_status: "ready",
        completed_step_ids: [],
        total_steps: 2,
        next_step: { id: "initialize", label: "初始化" },
        error_message: null,
      },
    });
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        session_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        session_status: "ready",
        completed_step_ids: ["initialize"],
        total_steps: 3,
        next_step: { id: "fit_model", label: "重拟合" },
        error_message: null,
      },
    });

    await expect(predictWithBestModel("ma", 18, 6)).rejects.toMatchObject({
      stage: "prepare",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
    });
    expect(apiPost).toHaveBeenCalledTimes(2);
  });

  it("preserves prediction method metadata from the backend", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
        status: "success",
        results: {
          forecast_evidence: predictionResponse.results.forecast_evidence,
          predictions: predictionResponse.results.predictions.slice(0, 6),
          method_name: "递推移动平均",
          forecast_strategy: "recursive_roll_forward",
          implementation_notes: ["训练后使用拟合模型递推预测未来销量。"],
        },
      });

    const result = await predictWithBestModel("ma", 7, 6);

    expect(result.results).toMatchObject({
      predictions: predictionResponse.results.predictions.slice(0, 6),
      method_name: "递推移动平均",
      forecast_strategy: "recursive_roll_forward",
      implementation_notes: ["训练后使用拟合模型递推预测未来销量。"],
    });
  });

  it("accepts the complete origin/main v1 core without inventing evidence", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    const legacyPredictions = predictionResponse.results.predictions
      .slice(0, 3)
      .map((point) => {
        const {
          interval_lower: _lower,
          interval_upper: _upper,
          interval_level: _level,
          interval_kind: _kind,
          coverage_claim: _claim,
          ...legacyPoint
        } = point;
        return legacyPoint;
      });
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: { predictions: legacyPredictions },
    });

    const result = await predictWithBestModel("ma", 7, 3);

    expect(result).toEqual({
      status: "success",
      results: { predictions: legacyPredictions },
    });
    expect(result.results).not.toHaveProperty("forecast_evidence");
  });

  it("downgrades the exact old-backend four-field interval response to v1", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    const oldBackendPredictions = predictionResponse.results.predictions
      .slice(0, 2)
      .map(({ coverage_claim: _coverageClaim, ...oldPoint }) => oldPoint);
    const expectedLegacyPredictions = oldBackendPredictions.map((point) => {
      const {
        interval_lower: _lower,
        interval_upper: _upper,
        interval_level: _level,
        interval_kind: _kind,
        ...legacyPoint
      } = point;
      return legacyPoint;
    });
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: { predictions: oldBackendPredictions },
    });

    const result = await predictWithBestModel("ma", 7, 2);

    expect(result.results.predictions).toEqual(expectedLegacyPredictions);
    expect(result.results.predictions[0]).not.toHaveProperty("interval_lower");
    expect(result.results).not.toHaveProperty("forecast_evidence");
  });

  it("rejects a v1 prediction response that mixes in any evidence field", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    const legacyPredictions = predictionResponse.results.predictions
      .slice(0, 2)
      .map((point) => {
        const {
          interval_lower: _lower,
          interval_upper: _upper,
          interval_level: _level,
          interval_kind: _kind,
          coverage_claim: _claim,
          ...legacyPoint
        } = point;
        return legacyPoint;
      });
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: legacyPredictions,
        forecast_evidence: null,
      },
    });

    await expect(predictWithBestModel("ma", 7, 2)).rejects.toThrow(
      "旧版需求预测不能混入新版签名凭证",
    );
  });

  it("rejects minimal historical v1 rows from a new prediction response", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: [{ prediction: 100, std_dev: 3 }],
      },
    });

    await expect(predictWithBestModel("ma", 7, 1)).rejects.toThrow(
      "第 1 期数据无效",
    );
  });

  it("rejects a new prediction batch that mixes v1 and v2 rows", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    const currentPoint = predictionResponse.results.predictions[0]!;
    const {
      interval_lower: _lower,
      interval_upper: _upper,
      interval_level: _level,
      interval_kind: _kind,
      coverage_claim: _claim,
      ...legacyPoint
    } = currentPoint;
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: [legacyPoint, currentPoint],
      },
    });

    await expect(predictWithBestModel("ma", 7, 2)).rejects.toThrow(
      "不能混用新旧协议版本",
    );
  });

  it("rejects a batch that mixes the two old-backend interval shapes", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    const currentPoint = predictionResponse.results.predictions[0]!;
    const {
      coverage_claim: _claim,
      ...legacyIntervalPoint
    } = currentPoint;
    const {
      interval_lower: _lower,
      interval_upper: _upper,
      interval_level: _level,
      interval_kind: _kind,
      ...legacyCorePoint
    } = legacyIntervalPoint;
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: [legacyCorePoint, legacyIntervalPoint],
      },
    });

    await expect(predictWithBestModel("ma", 7, 2)).rejects.toThrow(
      "不能混用新旧协议版本",
    );
  });

  it("rejects partial interval metadata and an incomplete v1 core", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    const point = predictionResponse.results.predictions[0]!;

    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: [{
          ...point,
          interval_upper: undefined,
        }],
      },
    });
    await expect(predictWithBestModel("ma", 7, 1)).rejects.toThrow(
      "区间元数据不完整或无效",
    );

    const {
      coverage_claim: _coverageClaim,
      ...oldIntervalPoint
    } = point;
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: [{
          ...oldIntervalPoint,
          interval_kind: "invented-old-kind",
        }],
      },
    });
    await expect(predictWithBestModel("ma", 7, 1)).rejects.toThrow(
      "区间元数据不完整或无效",
    );

    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: [{
          prediction: 100,
          std_dev: 3,
          upper_error_p99: 8,
          uncertainty_source: "model",
          calibration_mean_error: 1,
        }],
      },
    });
    await expect(predictWithBestModel("ma", 7, 1)).rejects.toThrow(
      "偏差诊断无效",
    );
  });

  it("rejects unmapped best model identifiers", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    await expect(
      predictWithBestModel("not-real" as SelectedBestModel, 9, 4),
    ).rejects.toThrow("无效的模型类型: not-real");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("surfaces predict busy errors without automatic retries", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockRejectedValueOnce(createApiError(429, "模型服务繁忙，请稍后再试"));

    await expect(
      predictWithBestModel("ma", 11, 3),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      message: "模型服务当前繁忙，请稍后再次点击“重试”。",
      status: 429,
      stage: "predict",
      kind: "busy",
      recoveryAction: "retry",
    });
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiPost).toHaveBeenNthCalledWith(2, "/models/ma/predict", {
      experiment_id: 11,
      forecast_steps: 3,
      preparation_token: preparationResponse.results.preparation_token,
    }, {
      timeoutMs: 690_000,
    });
  });

  it("surfaces predict conflict errors without automatic retries", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockRejectedValueOnce(createApiError(409, "同一模型正在训练或预测，请稍后再试"));

    await expect(
      predictWithBestModel("exp", 13, 5),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      message: "当前模型已有训练或预测任务在执行，请稍后再次点击“重试”。",
      status: 409,
      stage: "predict",
      kind: "conflict",
    });
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiPost).toHaveBeenNthCalledWith(2, "/models/es/predict", {
      experiment_id: 13,
      forecast_steps: 5,
      preparation_token: preparationResponse.results.preparation_token,
    }, {
      timeoutMs: 690_000,
    });
  });

  it("explains a stale production preparation as a version change", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    const staleError = new Error("HTTP 409 - stale") as Error & { status?: number; payload?: unknown };
    staleError.status = 409;
    staleError.payload = { error: "预测期间模型版本已变化", code: "PRODUCTION_PREPARATION_STALE" };

    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockRejectedValueOnce(staleError);

    const rejected = await predictWithBestModel("exp", 13, 5).catch((error: any) => error);
    expect(rejected.status).toBe(409);
    expect(rejected.kind).toBe("conflict");
    expect(rejected.code).toBe("PRODUCTION_PREPARATION_STALE");
    expect(rejected.recoveryAction).toBe("retry");
    // Distinct from the generic MODEL_BUSY 409 wording.
    expect(rejected.message).toContain("生产模型版本已更新");
    expect(rejected.message).toContain("重新生成需求预测");
    expect(rejected.message).not.toContain("已有训练或预测任务在执行");
  });

  it("tells the user to retrain when prepare detects a corrupt backtest artifact", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    const artifactError = new Error("HTTP 409 - artifact invalid") as Error & {
      status?: number;
      payload?: unknown;
    };
    artifactError.status = 409;
    artifactError.payload = {
      error: "MA 回测模型产物已损坏，请重新训练该模型",
      code: "MODEL_ARTIFACT_INVALID",
      required_action: "retrain",
      base_model: "ma",
    };
    apiPost.mockRejectedValueOnce(artifactError);

    await expect(
      predictWithBestModel("ma", 13, 6),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      message: expect.stringContaining("请返回对应模型的训练页面重新训练"),
      status: 409,
      stage: "prepare",
      kind: "conflict",
      code: "MODEL_ARTIFACT_INVALID",
      retrainModelType: "ma",
      recoveryAction: "retrain",
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("keeps legacy code-only artifact errors aligned with the retraining action", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    const artifactError = new Error("HTTP 409 - artifact invalid") as Error & {
      status?: number;
      payload?: unknown;
    };
    artifactError.status = 409;
    artifactError.payload = {
      error: "已训练模型产物损坏",
      code: "MODEL_ARTIFACT_INVALID",
    };
    apiPost.mockRejectedValueOnce(artifactError);

    await expect(
      predictWithBestModel("ma", 14, 6),
    ).rejects.toMatchObject({
      message: expect.stringContaining("模型的产物已损坏"),
      code: "MODEL_ARTIFACT_INVALID",
      recoveryAction: "retrain",
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("requires model retraining when preparation finds no active training run", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    const missingRunError = new Error("HTTP 400 - active run required") as Error & {
      status?: number;
      payload?: unknown;
    };
    missingRunError.status = 400;
    missingRunError.payload = {
      error: "MA 模型缺少可验证的训练版本，请重新训练该模型",
      code: "MODEL_TRAINING_RUN_REQUIRED",
      required_action: "retrain",
      model_type: "ma",
    };
    apiPost.mockRejectedValueOnce(missingRunError);

    await expect(
      predictWithBestModel("ma", 15, 6),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      message: expect.stringContaining("请返回对应模型的训练页面重新训练"),
      status: 400,
      stage: "prepare",
      kind: "invalid",
      code: "MODEL_TRAINING_RUN_REQUIRED",
      retrainModelType: "ma",
      recoveryAction: "retrain",
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("requires model retraining when the saved run no longer matches the runtime", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    const staleRuntimeError = new Error("HTTP 400 - runtime changed") as Error & {
      status?: number;
      payload?: unknown;
    };
    staleRuntimeError.status = 400;
    staleRuntimeError.payload = {
      error: "ES 模型运行环境已变化，请重新训练该模型",
      code: "MODEL_RETRAINING_REQUIRED",
      required_action: "retrain",
      model_type: "es",
    };
    apiPost.mockRejectedValueOnce(staleRuntimeError);

    await expect(
      predictWithBestModel("exp", 16, 6),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      message: expect.stringContaining("请返回对应模型的训练页面重新训练"),
      status: 400,
      stage: "prepare",
      kind: "invalid",
      code: "MODEL_RETRAINING_REQUIRED",
      retrainModelType: "es",
      recoveryAction: "retrain",
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("maps production prediction 400 errors to actionable messages", async () => {
    const { predictWithBestModel, ProductionPredictionError } = await loadModelLifecycle();

    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockRejectedValueOnce(createApiError(400, "模型尚未满足生产准备条件"));

    await expect(
      predictWithBestModel("lstm", 15, 6),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      message: expect.stringContaining("生产预测请求无效"),
      status: 400,
      stage: "predict",
      kind: "invalid",
    });
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(ProductionPredictionError).toBeDefined();
  });

  it("maps predict 504 errors without transient retries", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockRejectedValueOnce(createApiError(504, "预测超时"));

    await expect(
      predictWithBestModel("arima", 21, 6),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      message: expect.stringContaining("生成需求预测超时"),
      status: 504,
      stage: "predict",
      kind: "timeout",
    });
    expect(apiPost).toHaveBeenCalledTimes(2);
  });

  it("maps a frontend execution deadline to a timeout error", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockRejectedValueOnce(Object.assign(
      new Error("请求超时（690秒），请检查网络连接后重试"),
      { code: "CLIENT_TIMEOUT", timeoutMs: 690_000 },
    ));

    await expect(
      predictWithBestModel("ensemble_stacking", 22, 6),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      message: expect.stringContaining("生成需求预测超时"),
      stage: "prepare",
      kind: "timeout",
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("rejects an empty successful prepare response as a typed protocol error", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(null);

    await expect(
      predictWithBestModel("ma", 31, 6),
    ).rejects.toMatchObject({
      name: "ProductionPredictionError",
      stage: "prepare",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
      recoveryAction: "retry",
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("rejects a prepare response whose token or horizon is invalid", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        session_id: "44444444-4444-4444-8444-444444444444",
        session_status: "completed",
        completed_step_ids: ["initialize", "fit_model", "finalize"],
        total_steps: 3,
        next_step: null,
        error_message: null,
        preparation_token: "",
        prepared_forecast_steps: 5,
      },
    });

    await expect(
      predictWithBestModel("arima", 32, 6),
    ).rejects.toMatchObject({
      stage: "prepare",
      kind: "invalid-response",
      recoveryAction: "retry",
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("rejects a prediction response with too few periods", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: predictionResponse.results.predictions.slice(0, 2),
      },
    });

    await expect(
      predictWithBestModel("lstm", 33, 6),
    ).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      recoveryAction: "retry",
    });
    expect(apiPost).toHaveBeenCalledTimes(2);
  });

  it("rejects a prediction response with excess periods instead of truncating it", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    const extraPoint = {
      ...predictionResponse.results.predictions[0]!,
      prediction: 999,
    };
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        forecast_evidence: predictionResponse.results.forecast_evidence,
        predictions: [...predictionResponse.results.predictions, extraPoint],
      },
    });

    await expect(
      predictWithBestModel("lstm", 33, 6),
    ).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
    });
  });

  it("rejects an invalid extra period as a length mismatch", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        forecast_evidence: predictionResponse.results.forecast_evidence,
        predictions: [
          ...predictionResponse.results.predictions,
          { prediction: Number.NaN },
        ],
      },
    });

    await expect(
      predictWithBestModel("lstm", 33, 6),
    ).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
      message: "需求预测结果期数不匹配：期望 6 期。",
    });
  });

  it("rejects non-finite prediction points and negative standard deviations", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: [
          ...predictionResponse.results.predictions.slice(0, 5),
          { prediction: Number.NaN, std_dev: -1, upper_error_p99: -1, uncertainty_source: "model" },
        ],
      },
    });

    await expect(
      predictWithBestModel("exp", 34, 6),
    ).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
    });
    expect(apiPost).toHaveBeenCalledTimes(2);
  });

  it("rejects prediction points without an uncertainty source", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        forecast_evidence: predictionResponse.results.forecast_evidence,
        predictions: Array.from({ length: 6 }, (_, index) => ({
          prediction: 100 + index,
          std_dev: 4,
          upper_error_p99: 9,
        })),
      },
    });

    await expect(
      predictWithBestModel("ma", 35, 6),
    ).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
    });
  });

  it("rejects prediction points without a complete bias diagnostic pair", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        forecast_evidence: predictionResponse.results.forecast_evidence,
        predictions: Array.from({ length: 6 }, (_, index) => ({
          prediction: 100 + index,
          std_dev: 4,
          upper_error_p99: 9,
          uncertainty_source: "empirical",
          calibration_mean_error: 2,
          calibration_count: null,
        })),
      },
    });

    await expect(
      predictWithBestModel("ma", 35, 6),
    ).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
    });
  });

  it("rejects empty or non-string calibration provenance fields", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();

    for (const invalidMetadata of [
      { calibration_source: "" },
      { calibration_source: 7 },
      { bias_diagnostic_source: "" },
      { bias_diagnostic_source: { source: "outer" } },
    ]) {
      apiPost.mockResolvedValueOnce(preparationResponse);
      apiPost.mockResolvedValueOnce({
        status: "success",
        results: {
          forecast_evidence: predictionResponse.results.forecast_evidence,
          predictions: predictionResponse.results.predictions.slice(0, 6).map((point) => ({
            ...point,
            ...invalidMetadata,
          })),
        },
      });

      await expect(predictWithBestModel("ma", 35, 6)).rejects.toMatchObject({
        stage: "predict",
        kind: "invalid-response",
        code: "PRODUCTION_RESPONSE_INVALID",
      });
    }
  });

  it("preserves valid calibration provenance and an explicit unavailable bias source", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        forecast_evidence: predictionResponse.results.forecast_evidence,
        predictions: predictionResponse.results.predictions.slice(0, 6).map((point) => ({
          ...point,
          calibration_source: "outer_selection_assessment",
          bias_diagnostic_source: null,
        })),
      },
    });

    const result = await predictWithBestModel("ma", 35, 6);
    expect(result.results.predictions[0]).toMatchObject({
      calibration_source: "outer_selection_assessment",
      bias_diagnostic_source: null,
    });
  });

  it("preserves fallback uncertainty explanations", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        forecast_evidence: predictionResponse.results.forecast_evidence,
        predictions: Array.from({ length: 6 }, (_, index) => ({
          prediction: 100 + index,
          std_dev: 4 + index,
          upper_error_p99: 10 + index,
          uncertainty_source: "fallback",
          uncertainty_reason: "验证残差不足，使用差分波动回退",
          calibration_mean_error: null,
          calibration_count: null,
          interval_lower: 90 + index,
          interval_upper: 110 + index,
          interval_level: 0.95,
          interval_kind: "fallback_normal_approximation",
          coverage_claim: "none",
        })),
      },
    });

    const result = await predictWithBestModel("ma", 36, 6);
    expect(result.results.predictions[0]).toEqual({
      prediction: 100,
      std_dev: 4,
      upper_error_p99: 10,
      uncertainty_source: "fallback",
      uncertainty_reason: "验证残差不足，使用差分波动回退",
      calibration_mean_error: null,
      calibration_count: null,
      interval_lower: 90,
      interval_upper: 110,
      interval_level: 0.95,
      interval_kind: "fallback_normal_approximation",
      coverage_claim: "none",
    });
  });

  it("rejects semantically inconsistent production interval metadata", async () => {
    const { predictWithBestModel } = await loadModelLifecycle();
    apiPost.mockResolvedValueOnce(preparationResponse);
    apiPost.mockResolvedValueOnce({
      status: "success",
      results: {
        predictions: Array.from({ length: 6 }, (_, index) => ({
          prediction: 100 + index,
          std_dev: 4,
          upper_error_p99: 10,
          uncertainty_source: "empirical",
          calibration_mean_error: 0,
          calibration_count: 6,
          interval_lower: 90,
          interval_upper: 110,
          interval_level: 0.95,
          interval_kind: "normal_approximation",
          coverage_claim: "model_nominal",
        })),
      },
    });

    await expect(
      predictWithBestModel("ma", 37, 6),
    ).rejects.toMatchObject({
      stage: "predict",
      kind: "invalid-response",
      code: "PRODUCTION_RESPONSE_INVALID",
    });
  });
});
