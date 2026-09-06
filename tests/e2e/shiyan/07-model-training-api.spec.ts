import { test, expect } from "./fixtures";
import {
  BACKEND_ORIGIN,
  DEFAULT_DATA_WINDOW,
  SECONDARY_STUDENT_PASSWORD,
  SECONDARY_STUDENT_USERNAME,
  SHIYAN_COMPANY,
  SHIYAN_INDUSTRY,
  SHIYAN_PRIMARY_PRODUCT,
} from "./support/constants";
import {
  prepareModelStageExperiment,
  seedManagedExperimentFixture,
} from "./support/model-training";
import { acquireAllModelCapacity } from "./support/model-capacity";
import { loginStudentViaApi } from "./support/backend";
import { queryE2EDatabase } from "../helpers/database-oracle";

const buildTrainingBody = (
  experimentId: number,
  overrides: Record<string, unknown> = {},
) => ({
  experiment_id: experimentId,
  selected_industry: SHIYAN_INDUSTRY,
  selected_company: SHIYAN_COMPANY,
  selected_product: SHIYAN_PRIMARY_PRODUCT,
  data_window_train_start_index: Number(DEFAULT_DATA_WINDOW.trainStart),
  data_window_train_end_index: Number(DEFAULT_DATA_WINDOW.trainEnd),
  data_window_evaluate_start_index: Number(DEFAULT_DATA_WINDOW.evaluateStart),
  data_window_evaluate_end_index: Number(DEFAULT_DATA_WINDOW.evaluateEnd),
  ...overrides,
});

const buildMinimalTrainingBody = (
  experimentId: number,
  overrides: Record<string, unknown> = {},
) => ({
  experiment_id: experimentId,
  ...overrides,
});

const authHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
});

const readJson = async (response: { json: () => Promise<unknown> }) => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

const requireRunnableGuidedSession = (payload: unknown) => {
  const session =
    payload &&
    typeof payload === "object" &&
    "data" in payload &&
    Object.keys(payload as Record<string, unknown>).length === 1
      ? (payload as { data: unknown }).data
      : payload;
  if (
    !session ||
    typeof session !== "object" ||
    typeof (session as Record<string, unknown>).session_id !== "string" ||
    typeof (session as Record<string, unknown>).next_step_id !== "string"
  ) {
    throw new Error(
      `Expected runnable guided session, got ${JSON.stringify(payload)}`,
    );
  }
  return session as { session_id: string; next_step_id: string };
};

const unwrapDataEnvelope = <T>(payload: unknown): T => {
  if (
    payload
    && typeof payload === "object"
    && !Array.isArray(payload)
    && Object.keys(payload as Record<string, unknown>).length === 1
    && "data" in payload
  ) {
    return (payload as { data: T }).data;
  }
  return payload as T;
};

type ProductionForecastPoint = Record<string, unknown> & {
  prediction: number;
  std_dev: number;
};

const buildCanonicalProductionPlan = (forecasts: ProductionForecastPoint[]) => {
  const zScore = 1.65;
  const loads = forecasts.map((forecast, index) => (
    Math.max(0, Math.round(forecast.prediction))
    + (index === 0 ? 0 : Math.max(0, Math.round(zScore * forecast.std_dev)))
  ));
  const capacity = Math.max(
    0,
    Math.round(loads.reduce((sum, load) => sum + load, 0) / loads.length),
  );
  const rows: Array<Record<string, string | number>> = [];

  forecasts.forEach((forecast, index) => {
    const previous = rows[index - 1];
    const demand = Math.max(0, Math.round(forecast.prediction));
    const safetyStock = index === 0
      ? 0
      : Math.max(0, Math.round(zScore * forecast.std_dev));
    const beginningInventory = previous ? Number(previous.ending_inventory) : 0;
    const productionOutput = previous
      ? Math.max(0, Math.min(Number(previous.planned_production), capacity))
      : demand;
    const availableInventory = beginningInventory + productionOutput;
    const endingInventory = Math.max(0, availableInventory - demand);
    const stockout = Math.max(0, demand - availableInventory);
    const serviceLevel = demand > 0 ? Math.max(0, 1 - (stockout / demand)) : 1;
    const plannedProduction = previous
      ? Math.max(
        0,
        demand + safetyStock + Number(previous.stockout) - beginningInventory,
      )
      : demand;

    rows.push({
      period: index + 1,
      period_label: `期 ${index + 1}`,
      demand_forecast: demand,
      safety_stock: safetyStock,
      planned_production: plannedProduction,
      beginning_inventory: beginningInventory,
      production_output: productionOutput,
      ending_inventory: endingInventory,
      stockout,
      service_level: serviceLevel,
    });
  });

  return {
    production_plan_completed: true,
    production_forecast_periods: forecasts.length,
    production_initial_inventory: 0,
    production_target_service_level: 0.95,
    production_safety_stock_z_score: zScore,
    production_forecast_results: forecasts,
    production_mps_table: rows,
    production_capacity_mode: "scenario",
    production_capacity_scenario: "normal",
    production_capacity: capacity,
    production_custom_capacity: null,
  };
};

test.describe("@shiyan model training api", () => {
  test("training controller rejects invalid model types with 400", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    const experiment = await prepareModelStageExperiment(studentApi);

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/not-a-model/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "指定的模型类型无效",
    });
  });

  test("training controller schema rejects inverted training windows with 400", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 5,
      highest_completed_step: 4,
      selected_industry: SHIYAN_INDUSTRY,
      selected_company: SHIYAN_COMPANY,
      selected_product: SHIYAN_PRIMARY_PRODUCT,
      data_window_train_start_index: 10,
      data_window_train_end_index: 5,
      data_window_evaluate_start_index: Number(DEFAULT_DATA_WINDOW.evaluateStart),
      data_window_evaluate_end_index: Number(DEFAULT_DATA_WINDOW.evaluateEnd),
    });
    expect(experiment.data_window_train_start_index).toBe(10);
    expect(experiment.data_window_train_end_index).toBe(5);

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: {
          ...buildTrainingBody(experiment.experiment_id, {
            moving_average_window: 6,
          }),
          data_window_train_start_index: 10,
          data_window_train_end_index: 5,
        },
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "训练起始索引必须小于等于训练结束索引",
    });
  });

  test("training service rejects experiments whose persisted window exceeds dataset size", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 5,
      highest_completed_step: 4,
      selected_industry: SHIYAN_INDUSTRY,
      selected_company: SHIYAN_COMPANY,
      selected_product: SHIYAN_PRIMARY_PRODUCT,
      data_window_train_start_index: Number(DEFAULT_DATA_WINDOW.trainStart),
      data_window_train_end_index: Number(DEFAULT_DATA_WINDOW.trainEnd),
      data_window_evaluate_start_index: Number(DEFAULT_DATA_WINDOW.evaluateStart),
      data_window_evaluate_end_index: 99,
    });
    expect(experiment.data_window_evaluate_end_index).toBe(99);

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: {
          ...buildTrainingBody(experiment.experiment_id, {
            moving_average_window: 6,
          }),
          data_window_evaluate_end_index: 99,
        },
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "数据窗口索引超出范围",
      dataset_size: 36,
    });
  });

  test("training service returns 403 when another student accesses the experiment", async ({
    page,
    studentApi,
  }) => {
    const experiment = await prepareModelStageExperiment(studentApi);
    const secondaryToken = await loginStudentViaApi(
      SECONDARY_STUDENT_USERNAME,
      SECONDARY_STUDENT_PASSWORD,
    );

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(secondaryToken),
        data: buildTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(403);
    expect(await readJson(response)).toMatchObject({
      error: "权限不足：该实验不属于当前用户",
    });
  });

  test("training service returns 404 when the experiment does not exist", async ({
    page,
    studentToken,
  }) => {
    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(999999, {
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(404);
    expect(await readJson(response)).toMatchObject({
      error: "实验不存在",
    });
  });

  test("training service rejects completed experiments with 400", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 7,
      highest_completed_step: 7,
      selected_industry: SHIYAN_INDUSTRY,
      selected_company: SHIYAN_COMPANY,
      selected_product: SHIYAN_PRIMARY_PRODUCT,
      data_window_train_start_index: Number(DEFAULT_DATA_WINDOW.trainStart),
      data_window_train_end_index: Number(DEFAULT_DATA_WINDOW.trainEnd),
      data_window_evaluate_start_index: Number(DEFAULT_DATA_WINDOW.evaluateStart),
      data_window_evaluate_end_index: Number(DEFAULT_DATA_WINDOW.evaluateEnd),
    });
    seedManagedExperimentFixture(experiment.experiment_id, { status: "Completed" });

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "已完成的实验不允许继续训练或预测模型",
    });
  });

  test("training controller schema rejects ensemble requests with fewer than two base models", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    const experiment = await prepareModelStageExperiment(studentApi);

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/weighted_avg/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildTrainingBody(experiment.experiment_id, {
          models: "ma",
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "融合模型至少需要两个基础模型",
    });
  });

  test("training service rejects experiments without dataset selection", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 5,
      highest_completed_step: 4,
      data_window_train_start_index: Number(DEFAULT_DATA_WINDOW.trainStart),
      data_window_train_end_index: Number(DEFAULT_DATA_WINDOW.trainEnd),
      data_window_evaluate_start_index: Number(DEFAULT_DATA_WINDOW.evaluateStart),
      data_window_evaluate_end_index: Number(DEFAULT_DATA_WINDOW.evaluateEnd),
    });

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "实验尚未完成数据集选择，无法训练模型",
    });
  });

  test("training service rejects experiments without data windows", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 5,
      highest_completed_step: 4,
      selected_industry: SHIYAN_INDUSTRY,
      selected_company: SHIYAN_COMPANY,
      selected_product: SHIYAN_PRIMARY_PRODUCT,
    });

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "实验尚未完成数据窗口配置，无法训练模型",
    });
  });

  test("training controller maps python validation failures from model runtime to 400 responses", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 5,
      highest_completed_step: 4,
      selected_industry: SHIYAN_INDUSTRY,
      selected_company: SHIYAN_COMPANY,
      selected_product: SHIYAN_PRIMARY_PRODUCT,
      data_window_train_start_index: Number(DEFAULT_DATA_WINDOW.trainStart),
      data_window_train_end_index: Number(DEFAULT_DATA_WINDOW.trainEnd),
      data_window_evaluate_start_index: Number(DEFAULT_DATA_WINDOW.trainEnd),
      data_window_evaluate_end_index: Number(DEFAULT_DATA_WINDOW.evaluateEnd),
    });

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    const payload = (await readJson(response)) as Record<string, unknown>;
    expect(response.status()).toBe(400);
    expect(payload).toMatchObject({
      error: expect.stringContaining("评估起始索引必须大于训练结束索引"),
    });
    expect(String(payload.error)).toContain("重新选择数据窗口");
  });

  test("training controller schema rejects inverted evaluation windows with 400", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 5,
      highest_completed_step: 4,
      selected_industry: SHIYAN_INDUSTRY,
      selected_company: SHIYAN_COMPANY,
      selected_product: SHIYAN_PRIMARY_PRODUCT,
      data_window_train_start_index: Number(DEFAULT_DATA_WINDOW.trainStart),
      data_window_train_end_index: Number(DEFAULT_DATA_WINDOW.trainEnd),
      data_window_evaluate_start_index: 35,
      data_window_evaluate_end_index: 28,
    });

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
          data_window_evaluate_start_index: 35,
          data_window_evaluate_end_index: 28,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "评估起始索引必须小于等于评估结束索引",
    });
  });

  test("training service rejects experiments with invalid persisted training windows", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 5,
      highest_completed_step: 4,
      selected_industry: SHIYAN_INDUSTRY,
      selected_company: SHIYAN_COMPANY,
      selected_product: SHIYAN_PRIMARY_PRODUCT,
      data_window_train_start_index: 10,
      data_window_train_end_index: 5,
      data_window_evaluate_start_index: Number(DEFAULT_DATA_WINDOW.evaluateStart),
      data_window_evaluate_end_index: Number(DEFAULT_DATA_WINDOW.evaluateEnd),
    });

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "实验记录中的训练数据窗口无效，请重新选择数据窗口后重试",
    });
  });

  test("training service rejects experiments with invalid persisted evaluation windows", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    await studentApi.cleanupInProgressExperiments();
    const experiment = await studentApi.createExperiment({
      current_step: 5,
      highest_completed_step: 4,
      selected_industry: SHIYAN_INDUSTRY,
      selected_company: SHIYAN_COMPANY,
      selected_product: SHIYAN_PRIMARY_PRODUCT,
      data_window_train_start_index: Number(DEFAULT_DATA_WINDOW.trainStart),
      data_window_train_end_index: Number(DEFAULT_DATA_WINDOW.trainEnd),
      data_window_evaluate_start_index: 35,
      data_window_evaluate_end_index: 28,
    });

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "实验记录中的评估数据窗口无效，请重新选择数据窗口后重试",
    });
  });

  test("training service rejects request payloads that drift from persisted company selection", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    const experiment = await prepareModelStageExperiment(studentApi);

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          selected_company: "错误企业",
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "请求中的企业与实验记录不一致，请刷新页面后重试",
      field: "selected_company",
      request_value: "错误企业",
      persisted_value: SHIYAN_COMPANY,
    });
  });

  test("training service rejects request payloads that drift from persisted evaluation windows", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    const experiment = await prepareModelStageExperiment(studentApi);

    const response = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          data_window_evaluate_end_index: 34,
          moving_average_window: 6,
        }),
      },
    );

    expect(response.status()).toBe(400);
    expect(await readJson(response)).toMatchObject({
      error: "请求中的评估结束索引与实验记录不一致，请刷新页面后重试",
      field: "data_window_evaluate_end_index",
      request_value: 34,
      persisted_value: Number(DEFAULT_DATA_WINDOW.evaluateEnd),
    });
  });

  test("training controller returns 429 when process model capacity is occupied", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    const experiment = await prepareModelStageExperiment(studentApi);
    const createResponse = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers: authHeaders(studentToken),
        data: buildTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );
    expect(createResponse.status()).toBe(200);
    const session = requireRunnableGuidedSession(await readJson(createResponse));
    const capacityHolds = await acquireAllModelCapacity(studentToken);

    try {
      const response = await page.request.post(
        `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions/${session.session_id}/steps/${session.next_step_id}/run`,
        {
          headers: authHeaders(studentToken),
        },
      );

      expect(response.status()).toBe(429);
      expect(await readJson(response)).toMatchObject({
        error: "模型服务繁忙，请稍后再试",
      });
    } finally {
      await capacityHolds.release();
    }
  });

  test("training controller returns 409 when the same model is trained concurrently", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    const experiment = await prepareModelStageExperiment(studentApi);
    const createSessionUrl = `${BACKEND_ORIGIN}/api/v1/models/lstm/guided-training/sessions`;
    const requestBody = buildTrainingBody(experiment.experiment_id, {
      lstmNormalization: "minmax",
      lstmTargetFeature: "销售数量",
      lstmFeatures: "价格指数,产能利用率",
    });
    const createResponse = await page.request.post(createSessionUrl, {
      headers: authHeaders(studentToken),
      data: requestBody,
    });
    expect(createResponse.status()).toBe(200);
    const session = requireRunnableGuidedSession(await readJson(createResponse));
    const stepUrl = `${createSessionUrl}/${session.session_id}/steps/${session.next_step_id}/run`;

    const firstRequest = page.request.post(stepUrl, {
      headers: authHeaders(studentToken),
    });

    await new Promise((resolve) => setTimeout(resolve, 100));

    const secondResponse = await page.request.post(stepUrl, {
      headers: authHeaders(studentToken),
    });
    const firstResponse = await firstRequest;

    const firstPayload = await readJson(firstResponse);
    const secondPayload = await readJson(secondResponse);
    const outcomes = [
      { status: firstResponse.status(), payload: firstPayload },
      { status: secondResponse.status(), payload: secondPayload },
    ];

    expect(outcomes.some((entry) => entry.status === 200)).toBe(true);
    expect(outcomes.some((entry) => entry.status === 409)).toBe(true);
    expect(outcomes.find((entry) => entry.status === 409)?.payload).toMatchObject({
      error: "同一模型正在训练或预测，请稍后再试",
    });
  });

  test("signed production forecasts reject tampering before persisting the genuine plan", async ({
    page,
    studentApi,
    studentToken,
  }) => {
    const experiment = await prepareModelStageExperiment(studentApi, {
      moving_average_window: 6,
    });
    const headers = authHeaders(studentToken);
    let trainingResponse = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions`,
      {
        headers,
        data: buildMinimalTrainingBody(experiment.experiment_id, {
          moving_average_window: 6,
        }),
      },
    );

    for (let step = 0; step < 32; step += 1) {
      expect(trainingResponse.ok()).toBe(true);
      const session = unwrapDataEnvelope<Record<string, unknown>>(
        await trainingResponse.json(),
      );
      if (session.status === "completed") break;
      expect(session.status).not.toBe("failed");
      expect(typeof session.session_id).toBe("string");
      expect(typeof session.next_step_id).toBe("string");
      trainingResponse = await page.request.post(
        `${BACKEND_ORIGIN}/api/v1/models/ma/guided-training/sessions/`
          + `${encodeURIComponent(String(session.session_id))}/steps/`
          + `${encodeURIComponent(String(session.next_step_id))}/run`,
        { headers, data: {} },
      );
    }
    const completedTraining = unwrapDataEnvelope<Record<string, unknown>>(
      await trainingResponse.json(),
    );
    expect(completedTraining.status).toBe("completed");

    const selectedExperiment = await studentApi.updateExperiment(
      experiment.experiment_id,
      { selected_best_model: "ma" },
    );
    expect(selectedExperiment.selected_best_model).toBe("ma");

    let preparationResponse = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/production-preparation/sessions`,
      {
        headers,
        data: { experiment_id: experiment.experiment_id, forecast_steps: 6 },
      },
    );
    let preparationToken: string | null = null;
    for (let step = 0; step < 32; step += 1) {
      expect(preparationResponse.ok()).toBe(true);
      const payload = unwrapDataEnvelope<Record<string, unknown>>(
        await preparationResponse.json(),
      );
      const results = payload.results as Record<string, unknown>;
      if (results.session_status === "completed") {
        preparationToken = String(results.preparation_token ?? "");
        break;
      }
      const nextStep = results.next_step as Record<string, unknown> | null;
      expect(typeof results.session_id).toBe("string");
      expect(typeof nextStep?.id).toBe("string");
      preparationResponse = await page.request.post(
        `${BACKEND_ORIGIN}/api/v1/models/ma/production-preparation/sessions/`
          + `${encodeURIComponent(String(results.session_id))}/steps/`
          + `${encodeURIComponent(String(nextStep?.id))}/run`,
        { headers, data: {} },
      );
    }
    expect(preparationToken).toMatch(/^[0-9a-f-]{36}$/i);

    const predictionResponse = await page.request.post(
      `${BACKEND_ORIGIN}/api/v1/models/ma/predict`,
      {
        headers,
        data: {
          experiment_id: experiment.experiment_id,
          forecast_steps: 6,
          preparation_token: preparationToken,
        },
      },
    );
    expect(predictionResponse.ok()).toBe(true);
    const predictionPayload = unwrapDataEnvelope<Record<string, unknown>>(
      await predictionResponse.json(),
    );
    const predictionResults = predictionPayload.results as Record<string, unknown>;
    const forecasts = predictionResults.predictions as ProductionForecastPoint[];
    const evidence = String(predictionResults.forecast_evidence ?? "");
    expect(forecasts).toHaveLength(6);
    expect(evidence.length).toBeGreaterThan(40);

    const genuinePlan = {
      ...buildCanonicalProductionPlan(forecasts),
      production_forecast_evidence: evidence,
    };
    const beforeTamper = await studentApi.getActiveExperiment();
    if (!beforeTamper) throw new Error("active experiment disappeared before save");
    const tamperedForecasts = forecasts.map((forecast, index) => index === 0
      ? { ...forecast, prediction: forecast.prediction + 1 }
      : forecast);
    const tamperedResponse = await page.request.patch(
      `${BACKEND_ORIGIN}/api/v1/experiment-runs/${experiment.experiment_id}`,
      {
        headers,
        data: {
          ...genuinePlan,
          production_forecast_results: tamperedForecasts,
          expected_version: Number(beforeTamper.state_version),
        },
      },
    );
    expect(tamperedResponse.status()).toBe(400);
    expect(await tamperedResponse.json()).toMatchObject({
      code: "PRODUCTION_FORECAST_EVIDENCE_STALE",
    });

    const afterTamper = await studentApi.getActiveExperiment();
    if (!afterTamper) throw new Error("active experiment disappeared after rejected save");
    expect(afterTamper.state_version).toBe(beforeTamper.state_version);
    expect(afterTamper.production_plan_completed).toBeFalsy();

    const genuineResponse = await page.request.patch(
      `${BACKEND_ORIGIN}/api/v1/experiment-runs/${experiment.experiment_id}`,
      {
        headers,
        data: {
          ...genuinePlan,
          expected_version: Number(afterTamper.state_version),
        },
      },
    );
    expect(genuineResponse.ok()).toBe(true);
    expect(unwrapDataEnvelope<Record<string, unknown>>(await genuineResponse.json()))
      .toMatchObject({ production_plan_completed: true });

    const persisted = queryE2EDatabase<{
      production_plan_completed: number;
      production_forecast_results: string;
      production_forecast_evidence: string;
      production_mps_table: string;
    }>(
      `SELECT production_plan_completed, production_forecast_results,
              production_forecast_evidence, production_mps_table
         FROM experiment_status
        WHERE experiment_id = ?`,
      [experiment.experiment_id],
    );
    expect(persisted).toHaveLength(1);
    expect(Number(persisted[0]?.production_plan_completed)).toBe(1);
    // mysql2 can decode MariaDB JSON columns itself; older drivers return text.
    const parseStoredJson = (value: unknown): unknown =>
      typeof value === "string" ? JSON.parse(value) : value;
    expect(parseStoredJson(persisted[0]?.production_forecast_results)).toEqual(forecasts);
    expect(persisted[0]?.production_forecast_evidence).toBe(evidence);
    expect(parseStoredJson(persisted[0]?.production_mps_table))
      .toEqual(genuinePlan.production_mps_table);
  });
});
