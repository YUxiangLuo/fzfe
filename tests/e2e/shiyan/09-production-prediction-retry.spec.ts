import type { Page, Request } from "@playwright/test";
import { test, expect } from "./fixtures";
import {
  prepareProductionStageExperiment,
  seedProductionPredictionEvidenceFixture,
} from "./support/model-training";

const PREPARATION_TOKEN = "11111111-1111-4111-8111-111111111111";
const PREPARATION_SESSION_ID = "22222222-2222-4222-8222-222222222222";
const mockProductionPreparation = async (page: Page) => {
  await page.route("**/api/v1/models/ma/production-preparation/sessions", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }

    const requestBody = route.request().postDataJSON() as Record<string, unknown>;
    expect(requestBody.experiment_id).toEqual(expect.any(Number));
    expect(requestBody.forecast_steps).toEqual(expect.any(Number));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "success",
        results: {
          session_id: PREPARATION_SESSION_ID,
          session_status: "completed",
          completed_step_ids: ["initialize", "fit_model", "finalize"],
          total_steps: 3,
          next_step: null,
          error_message: null,
          preparation_token: PREPARATION_TOKEN,
          prepared_forecast_steps: requestBody.forecast_steps,
          reused_existing: true,
        },
      }),
    });
  });
};

const expectPreparedPredictionRequest = (request: Request) => {
  expect(request.postDataJSON()).toMatchObject({
    forecast_steps: expect.any(Number),
    preparation_token: PREPARATION_TOKEN,
  });
};

const buildPredictions = () =>
  Array.from({ length: 6 }, (_unused, index) => {
    const prediction = 100 + index * 10;
    const stdDev = 4 + index * 0.5;
    return {
      prediction,
      std_dev: stdDev,
      upper_error_p99: stdDev * 2.576,
      uncertainty_source: "model",
      calibration_mean_error: 0.8,
      calibration_count: 6,
      calibration_source: "training_residuals",
      interval_lower: prediction - stdDev * 1.96,
      interval_upper: prediction + stdDev * 1.96,
      interval_level: 0.95,
      interval_kind: "model_prediction_interval",
      coverage_claim: "model_nominal",
    };
  });

test.describe("@shiyan production prediction manual retries", () => {
  test("missing active training run sends the student back to the affected model", async ({
    page,
    studentApi,
    studentApp,
  }) => {
    // This fixture intentionally marks MA complete without inserting an active
    // model_training_runs row, matching a legacy experiment upgraded in place.
    await prepareProductionStageExperiment(studentApi);

    await studentApp.open("/production/steps");
    await studentApp.expectHash("/production/steps");
    await studentApp.clickEnabledButton(/预测第一期需求/);

    await expect(page.getByText(
      /当前模型缺少可用于生产预测的有效训练版本.*请返回对应模型的训练页面重新训练/,
    )).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /^重试$/ })).toHaveCount(0);

    await studentApp.clickEnabledButton("返回对应模型重新训练");
    await studentApp.expectHash("/model/moving-average/results");
  });

  test("production step recovers from busy prediction and reload with an unchanged signed forecast", async ({
    page,
    studentApi,
    studentApp,
  }) => {
    const experiment = await prepareProductionStageExperiment(studentApi);
    const predictions = buildPredictions();
    const forecastEvidence = seedProductionPredictionEvidenceFixture(
      experiment.experiment_id,
      predictions,
    );
    await mockProductionPreparation(page);

    let predictAttempts = 0;

    await page.route("**/api/v1/models/ma/predict", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }

      expectPreparedPredictionRequest(route.request());
      predictAttempts += 1;
      if (predictAttempts === 1) {
        await route.fulfill({
          status: 429,
          contentType: "application/json",
          body: JSON.stringify({ error: "模型服务繁忙，请稍后再试" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          status: "success",
          results: {
            predictions,
            forecast_evidence: forecastEvidence,
          },
        }),
      });
    });

    await studentApp.open("/production/steps");
    await studentApp.expectHash("/production/steps");

    await studentApp.clickEnabledButton(/预测第一期需求/);

    await expect(
      page.getByText("模型服务当前繁忙，请稍后再次点击“重试”。"),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("第一期数据生成成功")).toHaveCount(0);
    expect(predictAttempts).toBe(1);

    await studentApp.clickEnabledButton(/^重试$/);

    await expect(page.getByText("第一期数据生成成功")).toBeVisible({
      timeout: 30_000,
    });
    expect(predictAttempts).toBe(2);

    // Reload hydrates the saved forecast with the server's property order.
    // Repeating the same prediction must preserve its unchanged signature.
    await page.reload();
    await studentApp.clickEnabledButton(/预测第一期需求/);
    await expect(page.getByText("第一期数据生成成功")).toBeVisible({ timeout: 30_000 });
    await studentApp.clickEnabledButton(/95%.*点击选择/);
    await studentApp.clickEnabledButton(/选择产能正常/);
    await studentApp.clickEnabledButton(/进入下一步/);
    await expect(page.getByRole("button", { name: /预测第二期需求|获取第二期需求量/ })).toBeVisible();
  });

  test("production step reruns predict after a manual retry", async ({
    page,
    studentApi,
    studentApp,
  }) => {
    const experiment = await prepareProductionStageExperiment(studentApi);
    const predictions = buildPredictions();
    const forecastEvidence = seedProductionPredictionEvidenceFixture(
      experiment.experiment_id,
      predictions,
    );
    await mockProductionPreparation(page);

    let predictAttempts = 0;

    await page.route("**/api/v1/models/ma/predict", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }

      expectPreparedPredictionRequest(route.request());
      predictAttempts += 1;

      if (predictAttempts === 1) {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({ error: "同一模型正在训练或预测，请稍后再试" }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          status: "success",
          results: {
            predictions,
            forecast_evidence: forecastEvidence,
          },
        }),
      });
    });

    await studentApp.open("/production/steps");
    await studentApp.expectHash("/production/steps");

    await studentApp.clickEnabledButton(/预测第一期需求/);

    await expect(
      page.getByText("当前模型已有训练或预测任务在执行，请稍后再次点击“重试”。"),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("第一期数据生成成功")).toHaveCount(0);
    expect(predictAttempts).toBe(1);

    await studentApp.clickEnabledButton(/^重试$/);

    await expect(page.getByText("第一期数据生成成功")).toBeVisible({
      timeout: 30_000,
    });
    expect(predictAttempts).toBe(2);
  });

  test("complete plan view shows a manual retry card after the first save attempt fails", async ({
    page,
    studentApi,
    studentApp,
  }) => {
    const experiment = await prepareProductionStageExperiment(studentApi);
    const predictions = buildPredictions();
    const forecastEvidence = seedProductionPredictionEvidenceFixture(
      experiment.experiment_id,
      predictions,
    );
    await mockProductionPreparation(page);

    let predictAttempts = 0;
    let saveAttempts = 0;

    await page.route("**/api/v1/models/ma/predict", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }

      expectPreparedPredictionRequest(route.request());
      predictAttempts += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          status: "success",
          results: {
            predictions,
            forecast_evidence: forecastEvidence,
          },
        }),
      });
    });

    let latestExperiment: Record<string, unknown> | null = null;
    await page.route("**/api/v1/experiment-runs/*", async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.continue();
        return;
      }

      const requestBody = route.request().postDataJSON() as Record<string, unknown>;
      if (requestBody.production_plan_completed !== true) {
        const response = await route.fetch();
        if (response.ok()) {
          const responseBody = await response.json() as Record<string, unknown>;
          const responseKeys = Object.keys(responseBody);
          const wrappedData = responseBody.data;
          latestExperiment = (
            responseKeys.length === 1
            && wrappedData !== null
            && typeof wrappedData === "object"
            && !Array.isArray(wrappedData)
          )
            ? wrappedData as Record<string, unknown>
            : responseBody;
        }
        await route.fulfill({ response });
        return;
      }

      saveAttempts += 1;
      if (saveAttempts === 1) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "生产计划保存失败" }),
        });
        return;
      }

      if (!latestExperiment) {
        throw new Error("Missing the persisted forecast snapshot before the plan retry");
      }
      const { expected_version: expectedVersion, ...updates } = requestBody;
      const currentVersion = Number(
        latestExperiment.state_version ?? expectedVersion ?? 0,
      );
      latestExperiment = {
        ...latestExperiment,
        ...updates,
        state_version: currentVersion + 1,
      };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(latestExperiment),
      });
    });

    await studentApp.open("/production/steps");
    await studentApp.expectHash("/production/steps");

    await studentApp.clickEnabledButton(/预测第一期需求/);
    await expect(page.getByText("第一期数据生成成功")).toBeVisible({
      timeout: 30_000,
    });
    await studentApp.clickEnabledButton(/95%.*点击选择/);
    await studentApp.clickEnabledButton(/选择产能正常/);
    await studentApp.clickEnabledButton(/进入下一步/);

    await studentApp.clickEnabledButton(/预测第二期需求|获取第二期需求量/);
    await expect(page.getByText("第二期需求预测成功")).toBeVisible({
      timeout: 30_000,
    });
    await studentApp.clickEnabledButton(/计算库存量和模拟缺货量/);
    await expect(page.getByText("第2期结果总结")).toBeVisible();
    await studentApp.clickEnabledButton("下一步");

    await studentApp.clickEnabledButton(/计算计划内模拟服务水平/);
    await expect(
      page.getByText("第2期计划内模拟服务水平", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("当前情景存在模拟缺口", { exact: true })).toBeVisible();
    await expect(page.getByText(/不能据此判断概率目标是否达成/)).toBeVisible();
    await expect(page.getByText("达到目标", { exact: true })).toHaveCount(0);
    await studentApp.clickEnabledButton("下一步");

    await studentApp.clickEnabledButton(/计算安全库存和预测量/);
    await expect(page.getByText("总预测量")).toBeVisible();
    await studentApp.clickEnabledButton("下一步");

    await expect(page.getByText("1200 - 100 + 0 = 1100 单位", { exact: true })).toBeVisible();
    await expect(page.getByText("1200 - 0 + 50 = 1250 单位", { exact: true })).toBeVisible();
    await studentApp.clickEnabledButton(/计算投入量/);
    await expect(page.getByText("第2期需要投入")).toBeVisible();
    await studentApp.clickEnabledButton("下一步");

    await expect(page.getByText("手动重试生成")).toBeVisible({
      timeout: 30_000,
    });
    expect(predictAttempts).toBe(1);
    expect(saveAttempts).toBe(1);

    await studentApp.clickEnabledButton(/重新生成完整计划/);

    await expect(page.getByText("数据已安全保存")).toBeVisible({
      timeout: 30_000,
    });
    expect(saveAttempts).toBe(2);
  });
});
