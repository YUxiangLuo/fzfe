import { test, expect } from "./fixtures";
import { seedManagedExperimentFixture } from "./support/model-training";
import { completeWeightedFlowToReportStage } from "./support/slow-flow";
import { completeReportAndLogout } from "./support/ui-flow";

test("@shiyan completed experiment without a report recovers and submits against the real backend", async ({
  page,
  studentApi,
  studentApp,
}) => {
  test.slow();

  await studentApi.cleanupInProgressExperiments();
  await studentApp.open("/introduction");
  await completeWeightedFlowToReportStage(page);

  const experimentBeforeRecovery = await studentApi.getActiveExperiment();
  expect(experimentBeforeRecovery).not.toBeNull();
  if (!experimentBeforeRecovery) {
    throw new Error("Expected an active experiment before simulating report recovery");
  }
  expect(experimentBeforeRecovery.status).not.toBe("Completed");
  seedManagedExperimentFixture(experimentBeforeRecovery.experiment_id, {
    status: "Completed",
  });

  const interruptedReportStatus = await studentApi.getLatestReportStatus();
  expect(interruptedReportStatus).toMatchObject({
    is_rejected: false,
    has_report: false,
    experiment: {
      experiment_id: experimentBeforeRecovery.experiment_id,
      status: "Completed",
    },
  });

  await studentApp.open("/");
  await studentApp.expectHash("/report");
  await completeReportAndLogout(page);

  const experiments = await studentApi.listExperiments();
  expect(experiments.length).toBeGreaterThan(0);

  const latestExperiment = [...experiments].sort(
    (left, right) => right.experiment_id - left.experiment_id,
  )[0];
  expect(latestExperiment).toBeDefined();
  expect(latestExperiment?.selected_best_model).toBe("ensemble_weighted");
  expect(latestExperiment?.production_plan_completed).toBe(true);
  expect((latestExperiment?.highest_completed_step ?? 0) >= 7).toBe(true);

  const latestReportStatus = await studentApi.getLatestReportStatus();
  expect(latestReportStatus.is_rejected).toBe(false);
  expect(latestReportStatus.has_report).toBe(true);
  expect(latestReportStatus.report?.status).toBe("submitted");

  await studentApp.open("/");
  await expect(page.getByText("您的实验报告已提交")).toBeVisible();
  await expect(page.getByText("待评分")).toBeVisible();
  await page.getByRole("button", { name: "进入实验首页" }).click();
  await studentApp.expectHash("/introduction");
});
