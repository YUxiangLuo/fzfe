import { expect, test, type Browser, type Locator, type Page, type Route } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  CommonSelectors,
  GradeOverviewSelectors,
  ExperimentProgressSelectors,
  ExperimentReportSelectors,
  computeClassGradeStats,
  expandGradeOverviewRowDetail,
  expectSuccessMessage,
  fillReportRejectReason,
  fillReportReviewForm,
  rejectReportAndConfirm,
  getAuthedJson,
  getCurrentUserProfile,
  getGradeOverviewClassCard,
  loginAs,
  openExperimentProgressPage,
  openExperimentReportsPage,
  openGradeOverviewClassDetail,
  openGradeOverviewPage,
  openReportReviewModal,
  putAuthedJson,
  selectTopFilterOption,
  type GradeSummaryRow,
} from "../helpers";
import { queryE2EDatabase, runE2EDatabaseStatements } from "../helpers/database-oracle";
import { createStudentApiClient, loginStudentViaApi } from "../shiyan/support/backend";
import { completeWeightedFlowToReportStage } from "../shiyan/support/slow-flow";
import { StudentApp } from "../shiyan/support/student-app";
import {
  completeBaseModelIntroAndSelectTwo,
  completeEnsembleIntroAndSelect,
  completeEvaluationAndModelQuiz,
  completeExponentialSmoothing,
  completeIndustryCompanyProductAndDataWindow,
  completeMovingAverage,
  completeProductionAndPlanQuiz,
  completeReportAndLogout,
  completeWeightedEnsemble,
  enterEvaluation,
} from "../shiyan/support/ui-flow";

const BACKEND_PORT = process.env.E2E_BACKEND_PORT ?? "54106";
const BACKEND_ORIGIN =
  process.env.E2E_BACKEND_ORIGIN ?? `http://127.0.0.1:${BACKEND_PORT}`;
const FRONTEND_PORT = process.env.E2E_FRONTEND_PORT ?? "55106";
const FRONTEND_ORIGIN =
  process.env.E2E_FRONTEND_ORIGIN ?? `http://127.0.0.1:${FRONTEND_PORT}`;

const CLASS_NAMES = {
  highPerforming: "E2E教师多班级-高分班",
  mixedState: "E2E教师多班级-混合班",
  linkedFlow: "E2E教师多班级-联动班",
} as const;

const LIVE_STUDENT = {
  username: process.env.E2E_STUDENT_USERNAME ?? "20247001",
  password: process.env.E2E_STUDENT_PASSWORD ?? "StudentMulti!234",
  fullName: "联动班学生甲",
} as const;

const TEACHER_ACCOUNT = {
  username: process.env.E2E_TEACHER_USERNAME ?? "teacher_multiclass",
  password: process.env.E2E_TEACHER_PASSWORD ?? "TeacherMulti!234",
} as const;

const ASSISTANT_ACCOUNT = {
  username: process.env.E2E_ASSISTANT_USERNAME ?? "assistant_multiclass",
  password: process.env.E2E_ASSISTANT_PASSWORD ?? "AssistantMulti!234",
} as const;

interface TeacherClassSummary {
  class_id: number;
  class_name: string;
  total_students: number;
  graded_count: number;
  submitted_count: number;
  rejected_count: number;
  not_submitted_count: number;
  average_score: number | null;
}

interface ExperimentReportRow {
  user_id: number;
  username: string;
  full_name: string;
  report_id: number | null;
  experiment_id: number | null;
  retry_of_experiment_id?: number | null;
  status: "submitted" | "graded" | "rejected" | "redo_in_progress" | null;
  pdf_file_path?: string | null;
  pdf_file_available?: boolean;
  grade: number | null;
  review_revision?: string;
  feedback?: string | null;
  rejected_report?: {
    report_id: number;
    experiment_id: number;
    status: "rejected";
    feedback: string | null;
  } | null;
}

interface ExperimentStepSummary {
  step_order: number;
  started_at: string | null;
  completed_at: string | null;
}

interface ExperimentProgressRow {
  student_id: number;
  username: string;
  full_name: string;
  experiment_id: number | null;
  status: "Completed" | "In Progress" | "Not Started" | null;
  highest_completed_step: number | null;
  steps: ExperimentStepSummary[];
}

async function loginAsTeacher(page: Page) {
  await loginAs(page, {
    username: TEACHER_ACCOUNT.username,
    password: TEACHER_ACCOUNT.password,
    role: "teacher",
  });
}

async function loginAsAssistant(page: Page) {
  await loginAs(page, {
    username: ASSISTANT_ACCOUNT.username,
    password: ASSISTANT_ACCOUNT.password,
    role: "assistant",
  });
}

async function getManagedClassesByName(page: Page) {
  const currentUser = await getCurrentUserProfile(page, BACKEND_ORIGIN);
  const classes = await getAuthedJson<Array<{ class_id: number; class_name: string }>>(
    page,
    BACKEND_ORIGIN,
    `/api/v1/teachers/${currentUser.user_id}/classes`,
  );

  return new Map(classes.map((item) => [item.class_name, item.class_id] as const));
}

async function getTeacherGradeSummaries(page: Page) {
  const currentUser = await getCurrentUserProfile(page, BACKEND_ORIGIN);
  return getAuthedJson<TeacherClassSummary[]>(
    page,
    BACKEND_ORIGIN,
    `/api/v1/teachers/${currentUser.user_id}/grade-summaries`,
  );
}

async function getClassGradeRows(page: Page, classId: number) {
  return getAuthedJson<GradeSummaryRow[]>(
    page,
    BACKEND_ORIGIN,
    `/api/v1/classes/${classId}/grade-summaries`,
  );
}

async function getClassReports(page: Page, classId: number) {
  return getAuthedJson<ExperimentReportRow[]>(
    page,
    BACKEND_ORIGIN,
    `/api/v1/classes/${classId}/reports`,
  );
}

async function getClassProgress(page: Page, classId: number) {
  return getAuthedJson<ExperimentProgressRow[]>(
    page,
    BACKEND_ORIGIN,
    `/api/v1/classes/${classId}/experiment-events`,
  );
}

function getPersistedKnowledgeTest(experimentId: number, username: string): number | null {
  const [row] = queryE2EDatabase<{ knowledge_test: number | string | null }>(
    `SELECT eg.knowledge_test
       FROM experiment_grade eg
       JOIN users u ON u.user_id = eg.student_id
      WHERE eg.experiment_id = ? AND u.username = ?
      LIMIT 1`,
    [experimentId, username],
  );
  if (!row || row.knowledge_test === null) return null;
  const score = Number(row.knowledge_test);
  return Number.isFinite(score) ? score : null;
}

function computeReportStats(rows: ExperimentReportRow[]) {
  const submitted = rows.filter((row) =>
    row.status === "submitted" || row.status === "graded",
  ).length;
  const pendingReview = rows.filter((row) => row.status === "submitted").length;
  const reviewed = rows.filter((row) => row.status === "graded").length;
  const rejected = rows.filter((row) => row.status === "rejected").length;
  const redoInProgress = rows.filter((row) => row.status === "redo_in_progress").length;
  const gradedRows = rows.filter(
    (row): row is ExperimentReportRow & { grade: number } =>
      row.status === "graded" && row.grade !== null,
  );
  const averageGrade = gradedRows.length
    ? Number(
        (
          gradedRows.reduce((sum, row) => sum + row.grade, 0) / gradedRows.length
        ).toFixed(1),
      )
    : null;

  return {
    total: rows.length,
    submitted,
    pendingReview,
    reviewed,
    rejected,
    redoInProgress,
    averageGrade,
  };
}

function computeProgressStats(rows: ExperimentProgressRow[]) {
  const total = rows.length;
  const completed = rows.filter((row) => row.status === "Completed").length;
  const inProgress = rows.filter((row) => row.status === "In Progress").length;
  const notStarted = total - completed - inProgress;
  const averageCompletion = total
    ? Math.round(
        100 * rows.reduce((sum, row) => sum + (row.highest_completed_step ?? 0), 0) / (7 * total),
      )
    : 0;

  return { total, completed, inProgress, notStarted, averageCompletion };
}

async function getStatisticNumber(page: Page, title: string) {
  const stat = page
    .locator(CommonSelectors.statistic)
    .filter({ has: page.locator(CommonSelectors.statisticTitle, { hasText: title }) })
    .first();
  await expect(stat).toBeVisible();
  const rawValue = await stat.locator(CommonSelectors.statisticValue).first().innerText();
  return Number(rawValue.replace(/,/g, "").trim());
}

async function expectStatisticNumber(page: Page, title: string, expected: number) {
  await expect
    .poll(() => getStatisticNumber(page, title), { timeout: 20_000 })
    .toBe(expected);
}

function requirePositiveInteger(value: unknown, label: string): number {
  const numberValue = Number(value);
  if (!Number.isInteger(numberValue) || numberValue <= 0) {
    throw new Error(`${label} must be a positive integer, received ${String(value)}`);
  }
  return numberValue;
}

function parseCsv(text: string): string[][] {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    if (inQuotes) {
      if (character === '"' && normalized[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        inQuotes = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.length > 1 || cells[0] !== "");
}

async function readBlobBytes(page: Page, link: Locator): Promise<Buffer> {
  const href = await link.getAttribute("href");
  if (!href?.startsWith("blob:")) {
    throw new Error(`Expected a blob URL, received ${String(href)}`);
  }
  const bytes = await page.evaluate(async (blobUrl) => {
    const response = await fetch(blobUrl);
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  }, href);
  return Buffer.from(bytes);
}

function uniqueCsvRowByUsername(rows: string[][], username: string) {
  const header = rows[0];
  if (!header) throw new Error("CSV export is missing its header row");
  const matchingRows = rows.slice(1).filter((candidate) => candidate[0] === username);
  expect(matchingRows, `CSV rows for ${username}`).toHaveLength(1);
  const row = matchingRows[0]!;
  const value = (columnName: string) => {
    const columnIndex = header.indexOf(columnName);
    if (columnIndex < 0) throw new Error(`CSV export is missing column ${columnName}`);
    return row[columnIndex] ?? "";
  };
  return { row, value };
}

async function listZipEntries(zipBytes: Buffer): Promise<string[]> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "fz-rejection-export-"));
  const zipPath = path.join(tempDir, "reports.zip");
  try {
    await writeFile(zipPath, zipBytes);
    return execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .filter(Boolean)
      .sort();
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function readZipEntry(zipBytes: Buffer, entryName: string): Promise<Buffer> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "fz-teacher-export-entry-"));
  const zipPath = path.join(tempDir, "reports.zip");
  try {
    await writeFile(zipPath, zipBytes);
    return execFileSync("unzip", ["-p", zipPath, entryName], {
      maxBuffer: 32 * 1024 * 1024,
    });
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

function getChartWrapper(page: Page, index: number) {
  return page.locator(".recharts-wrapper").nth(index);
}

async function hoverLocatorCenter(page: Page, locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(
    box!.x + box!.width / 2,
    box!.y + box!.height / 2,
  );
}


async function readChartTooltipText(page: Page, tooltipIndex: number) {
  return (
    (await page
      .locator(".recharts-tooltip-wrapper")
      .nth(tooltipIndex)
      .textContent()) ?? ""
  )
    .replace(/\s+/g, " ")
    .trim();
}


function computeHistogramNonEmptyBinCount(rows: GradeSummaryRow[]) {
  const bins = Array.from({ length: 10 }, () => 0);
  for (const row of rows) {
    if (row.report_status !== "graded" || row.final_score === null) {
      continue;
    }
    const index = Math.min(Math.floor(Number(row.final_score) / 10), 9);
    const currentCount = bins[index];
    if (currentCount === undefined) {
      throw new Error(`Grade ${String(row.final_score)} is outside the histogram range`);
    }
    bins[index] = currentCount + 1;
  }
  return bins.filter((count) => count > 0).length;
}

async function expectSearchResultRow(page: Page, text: string) {
  const row = page.locator(CommonSelectors.tableRow).filter({ hasText: text }).first();
  await expect(row).toBeVisible();
  return row;
}

async function chooseClass(page: Page, className: string) {
  await selectTopFilterOption(page, className);
}

async function searchStudents(page: Page, placeholder: string, query: string) {
  const input = page.getByPlaceholder(placeholder);
  await input.fill(query);
}

async function expectClassCardMatchesSummary(page: Page, summary: TeacherClassSummary) {
  const card = getGradeOverviewClassCard(page, summary.class_name);
  const submittedTotal = summary.graded_count + summary.submitted_count;
  const expectedAverage =
    summary.average_score === null ? "—" : summary.average_score.toFixed(1);

  await expect(card).toBeVisible();
  await expect(card).toContainText(expectedAverage);
  await expect(card).toContainText(`总人数: ${summary.total_students}`);
  await expect(card).toContainText(`当前有效提交: ${submittedTotal}`);
  if (summary.rejected_count > 0) {
    await expect(card).toContainText(`待重做/重做中: ${summary.rejected_count} 人`);
  }
}



async function runLinkedStudentFullFlow(browser: Browser) {
  const studentToken = await loginStudentViaApi(
    LIVE_STUDENT.username,
    LIVE_STUDENT.password,
  );
  const studentApi = createStudentApiClient(studentToken);
  await studentApi.cleanupInProgressExperiments();

  const studentContext = await browser.newContext({
    baseURL: FRONTEND_ORIGIN,
    viewport: { width: 1280, height: 800 },
  });
  const studentPage = await studentContext.newPage();
  const studentApp = new StudentApp(studentPage, studentToken);

  try {
    await studentApp.open("/introduction");
    await completeWeightedFlowToReportStage(studentPage);
    await completeReportAndLogout(studentPage);
  } finally {
    await studentContext.close();
  }
}

async function runRejectedStudentResubmissionFlow(
  browser: Browser,
  username: string,
  password: string,
  fullName: string,
  onRedoStarted?: () => Promise<void>,
) {
  const studentToken = await loginStudentViaApi(
    username,
    password,
  );
  const studentApi = createStudentApiClient(studentToken);
  const latestReportStatus = await studentApi.getLatestReportStatus();
  expect(latestReportStatus.is_rejected).toBe(true);
  const originalFeedback = latestReportStatus.report?.feedback;
  expect(originalFeedback).toBeTruthy();
  const parentReportId = requirePositiveInteger(
    latestReportStatus.report?.report_id,
    "rejected parent report id",
  );
  const parentExperimentId = requirePositiveInteger(
    latestReportStatus.report?.experiment_id,
    "rejected parent experiment id",
  );

  const studentContext = await browser.newContext({
    baseURL: FRONTEND_ORIGIN,
    viewport: { width: 1280, height: 800 },
  });
  const studentPage = await studentContext.newPage();
  const studentApp = new StudentApp(studentPage, studentToken);

  try {
    await studentApp.open("/");
    await expect(
      studentPage.getByText("您的上一份实验报告已被驳回"),
    ).toBeVisible();
    await expect(studentPage.getByText(fullName)).toHaveCount(0);
    await studentPage.getByRole("button", { name: "重新进行实验" }).click();
    await studentApp.expectHash("/industry");

    const redoStatus = await studentApi.getLatestReportStatus();
    expect(redoStatus).toMatchObject({
      is_rejected: false,
      has_report: false,
      redo_in_progress: true,
      rejected_report: {
        report_id: parentReportId,
        feedback: originalFeedback,
        pdf_file_available: true,
      },
    });

    // A hard refresh/re-login must retain a stable explanation entry during
    // the whole retry, including authenticated access to the archived PDF.
    await studentPage.reload();
    await studentApp.expectHash("/industry");
    const retryNotice = studentPage.getByRole("complementary", { name: "驳回重做提示" });
    await expect(retryNotice).toContainText(originalFeedback!);
    await retryNotice.getByRole("link", { name: /查看驳回说明与原报告/ }).click();
    await studentApp.expectHash("/");
    await expect(studentPage.getByText("您正在按驳回要求完整重做")).toBeVisible();
    await expect(studentPage.getByText(originalFeedback!)).toBeVisible();
    await expect(studentPage.getByRole("link", { name: "下载 PDF" })).toBeVisible();
    await studentPage.getByRole("button", { name: /继续重做实验/ }).click();
    await studentApp.expectHash("/industry");
    await onRedoStarted?.();

    await completeIndustryCompanyProductAndDataWindow(studentPage);
    await completeBaseModelIntroAndSelectTwo(studentPage);
    await completeMovingAverage(studentPage);
    await completeExponentialSmoothing(studentPage);
    await completeEnsembleIntroAndSelect(studentPage, "加权平均融合");
    await completeWeightedEnsemble(studentPage);
    await enterEvaluation(studentPage);
    await completeEvaluationAndModelQuiz(studentPage, "加权平均融合模型");
    await completeProductionAndPlanQuiz(studentPage);
    await completeReportAndLogout(studentPage);

    const submittedRetryStatus = await studentApi.getLatestReportStatus();
    expect(submittedRetryStatus).toMatchObject({
      is_rejected: false,
      has_report: true,
      redo_in_progress: false,
      report: {
        status: "submitted",
      },
      rejected_report: {
        report_id: parentReportId,
        feedback: originalFeedback,
        pdf_file_available: true,
      },
    });
    const retryReportId = requirePositiveInteger(
      submittedRetryStatus.report?.report_id,
      "submitted retry report id",
    );
    const retryExperimentId = requirePositiveInteger(
      submittedRetryStatus.report?.experiment_id,
      "submitted retry experiment id",
    );
    expect(retryReportId).not.toBe(parentReportId);
    expect(retryExperimentId).toBeGreaterThan(parentExperimentId);

    // Re-login after submission: the new report is the primary status/PDF,
    // while the immediate parent's rejection remains available for comparison.
    await studentApp.open("/");
    await expect(studentPage.getByText("您的实验报告已提交")).toBeVisible();
    await expect(studentPage.getByText("原驳回要求（只读）")).toBeVisible();
    await expect(studentPage.getByText(originalFeedback!)).toBeVisible();
    await expect(
      studentPage.getByRole("link", { name: "查看重做前原报告 PDF" }),
    ).toBeVisible();
    return {
      parentReportId,
      parentExperimentId,
      parentFeedback: originalFeedback!,
      retryReportId,
      retryExperimentId,
    };
  } finally {
    await studentContext.close();
  }
}

test.describe.serial("@teacher 多班级表格统计与学生联动", () => {
  test("@statistics-audit 原始数据库、成绩接口与平均分图提示独立对账", async ({ page }) => {
    await loginAsTeacher(page);
    // This fixture has 40/20/20/20 weights and four official grades. Compute
    // from persisted components, not from the API or the production scorer.
    const persisted = queryE2EDatabase<{ username: string; score: number | null }>(`
      SELECT u.username, CASE WHEN r.status = 'graded' THEN ROUND(
        (g.exp_flow_demand_data_preparation*5 + g.exp_flow_demand_descriptive_stats*5
         + g.exp_flow_demand_model_selection*10 + g.exp_flow_demand_generate_results*10
         + g.exp_flow_production_inventory_calc*10 + g.exp_flow_production_service_level*5
         + g.exp_flow_production_variable_calc*5 + g.exp_flow_production_plan_creation*15
         + g.exp_flow_report_submission*35)/100*0.4
        + g.knowledge_test*0.2 + g.model_quality*0.2 + g.report_quality*0.2, 2)
        ELSE NULL END AS score
      FROM enrollments e JOIN users u ON u.user_id=e.student_id
      JOIN experiment_status s ON s.student_id=u.user_id
      JOIN experiment_grade g ON g.experiment_id=s.experiment_id
      JOIN experiment_reports r ON r.experiment_id=s.experiment_id
      WHERE e.class_id=8611 ORDER BY u.username`);
    const expected = [95.46, 91.46, 87.46, null, 78.66];
    expect(persisted.map(row => row.score === null ? null : Number(row.score))).toEqual(expected);
    const apiRows = await getClassGradeRows(page, 8611);
    expect(apiRows.map(row => row.username)).toEqual(persisted.map(row => row.username));
    expect(apiRows.map(row => row.final_score)).toEqual(expected);
    const summary = (await getTeacherGradeSummaries(page)).find(row => row.class_id === 8611)!;
    expect(summary).toMatchObject({ total_students: 5, graded_count: 4, submitted_count: 1 });
    expect(summary.average_score).toBeCloseTo(88.26, 8);

    await openGradeOverviewPage(page);
    const chart = page.getByRole("region", { name: "各班级平均分对比图" });
    await expect(chart.locator(".recharts-bar-rectangle")).toHaveCount(3);
    // Bars exist before their layout/entrance animation settles. Recompute
    // the hover position rather than retaining an initial zero-width position.
    await expect(async () => {
      await hoverLocatorCenter(page, chart.locator(".recharts-bar-rectangle").first());
      await expect(chart.locator(".recharts-tooltip-wrapper")).toContainText("88.26 分", { timeout: 500 });
    }).toPass({ timeout: 10_000 });
  });

  test("@statistics-audit 保存不同班级权重后重新计算，搜索排序不改变全班统计", async ({ page }) => {
    await loginAsTeacher(page);
    const policyPath = "/api/v1/classes/8611/grading-policy";
    const original = await getAuthedJson<Record<string, number>>(page, BACKEND_ORIGIN, policyPath);
    const otherBefore = await getClassGradeRows(page, 8612);
    const otherSummary = (await getTeacherGradeSummaries(page)).find(row => row.class_id === 8612);
    await openGradeOverviewPage(page);
    await chooseClass(page, CLASS_NAMES.highPerforming);
    await expectStatisticNumber(page, "平均分", 88.3);
    try {
      // Use SPA navigation, not a reload, to detect stale data after returning.
      await page.evaluate(() => { location.hash = "/assessment-weights"; });
      await expect(page.getByRole("heading", { name: "成绩权重设置", exact: true })).toBeVisible();
      await chooseClass(page, CLASS_NAMES.highPerforming);
      for (const [label, value] of [["实验流程", "20"], ["知识点测试", "50"], ["模型选择", "20"], ["实验报告", "10"]] as const) {
        const input = page.getByRole("spinbutton", { name: `${label}权重百分比`, exact: true });
        await expect(input).toBeEnabled();
        await input.fill(value);
        await input.blur();
      }
      await page.getByRole("button", { name: "保存设置" }).click();
      await expectSuccessMessage(page, "权重保存成功");
      const saved = await getAuthedJson<Record<string, number>>(page, BACKEND_ORIGIN, policyPath);
      expect(saved).toMatchObject({ exp_flow_weight: 20, knowledge_test_weight: 50, model_quality_weight: 20, report_quality_weight: 10 });
      // Independently derived from fixture components: flow 96.15/92.15/88.15/79.15,
      // knowledge 93/89/85/76, model 96/92/88/79, report 96/92/88/80.
      expect((await getClassGradeRows(page, 8611)).map(row => row.final_score))
        .toEqual([94.53, 90.53, 86.53, null, 77.63]);
      const summaries = await getTeacherGradeSummaries(page);
      expect(summaries.find(row => row.class_id === 8611)?.average_score).toBeCloseTo(87.305, 8);
      expect(summaries.find(row => row.class_id === 8612)).toEqual(otherSummary);
      expect(await getClassGradeRows(page, 8612)).toEqual(otherBefore);

      await page.evaluate(() => { location.hash = "/assessment-grades"; });
      await page.getByRole("button", { name: `查看${CLASS_NAMES.highPerforming}成绩详情` }).click();
      await expectStatisticNumber(page, "平均分", 87.3);
      const rows = page.locator(".ant-table-tbody > tr.ant-table-row");
      const search = page.getByPlaceholder("搜索学号或姓名");
      await search.fill("20247006");
      await expect(rows).toHaveCount(1);
      await expect(rows.first().getByText("77.63", { exact: true })).toBeVisible();
      await expectStatisticNumber(page, "总人数", 5);
      await expectStatisticNumber(page, "平均分", 87.3);
      await search.fill("");
      const scoreHeader = page.getByRole("columnheader", { name: /最终成绩/ });
      await scoreHeader.click();
      await expect(rows.first()).toContainText("20247006");
      await expect(rows.last()).toContainText("20247005");
      await scoreHeader.click();
      await expect(rows.first()).toContainText("20247002");
      await expect(rows.last()).toContainText("20247005");
      await expectStatisticNumber(page, "平均分", 87.3);
      await chooseClass(page, CLASS_NAMES.mixedState);
      await expectStatisticNumber(page, "总人数", 6);
      await chooseClass(page, CLASS_NAMES.highPerforming);
      await expectStatisticNumber(page, "平均分", 87.3);
      await expect(rows.first().getByText("94.53", { exact: true })).toBeVisible();
    } finally {
      const current = await getAuthedJson<Record<string, number>>(page, BACKEND_ORIGIN, policyPath);
      const response = await putAuthedJson(page, BACKEND_ORIGIN, policyPath, { ...original, expected_weights: current });
      expect(response.ok()).toBeTruthy();
    }
  });

  test("@statistics-audit 真实接口延迟时四页 A→B→C→A 不混入旧班数据", async ({ page }) => {
    await loginAsTeacher(page);
    const pages = [
      { path: "experiment-reports", endpoint: "reports", stat: "学生总数" },
      { path: "experiment-progress", endpoint: "experiment-events", stat: "学生总数" },
      { path: "experiment-logs", endpoint: "experiment-runs", stat: "总学生数" },
      { path: "assessment-grades", endpoint: "grade-summaries", stat: "总人数" },
    ];
    for (const item of pages) {
      await page.goto(`/teacher.html#/${item.path}`);
      await chooseClass(page, CLASS_NAMES.highPerforming);
      await expectStatisticNumber(page, item.stat, 5);
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      let fetched = false;
      let delivered = false;
      const pattern = `**/api/v1/classes/8612/${item.endpoint}`;
      const handler = async (route: Route) => {
        const response = await route.fetch();
        fetched = true;
        await gate;
        await route.fulfill({ response });
        delivered = true;
      };
      await page.route(pattern, handler);
      try {
        await chooseClass(page, CLASS_NAMES.mixedState);
        await expect.poll(() => fetched).toBe(true);
        await expect(page.locator(CommonSelectors.tableRow).filter({ hasText: "20247002" })).toHaveCount(0);
        const values = page.locator(".ant-statistic-content-value");
        if (item.path === "assessment-grades") {
          await expect(values).toHaveCount(0);
        } else {
          await expect(values.first()).toHaveText("—");
        }
        await chooseClass(page, CLASS_NAMES.linkedFlow);
        await expectStatisticNumber(page, item.stat, 6);
        await expect(page.locator(CommonSelectors.tableRow).filter({ hasText: "20247012" })).toBeVisible();
        await chooseClass(page, CLASS_NAMES.highPerforming);
        await expectStatisticNumber(page, item.stat, 5);
        release();
        await expect.poll(() => delivered).toBe(true);
        await expectStatisticNumber(page, item.stat, 5);
        const displayedStudents = await page.locator(".ant-table-tbody > tr.ant-table-row").allTextContents();
        expect(displayedStudents).toHaveLength(5);
        expect(displayedStudents.join(" ")).toContain("20247002");
        expect(displayedStudents.join(" ")).not.toContain("20247007");
        expect(displayedStudents.join(" ")).not.toContain("20247012");
      } finally {
        release();
        await page.unroute(pattern, handler);
      }
    }
  });

  test("@statistics-audit 61人大班四页分页后切回小班，统计和报告序号正确", async ({ page }) => {
    const names = Array.from({ length: 56 }, (_, i) => `pagination-audit-${i.toString().padStart(2, "0")}`);
    const placeholders = names.map(() => "?").join(",");
    runE2EDatabaseStatements([{
      sql: `INSERT INTO users (username, password_hash, full_name, email, role) VALUES ${names.map(() => "(?, 'disabled-test-account', ?, ?, 'Student')").join(",")}`,
      params: names.flatMap(name => [name, name, `${name}@example.invalid`]),
    }]);
    try {
      runE2EDatabaseStatements([{
        sql: `INSERT INTO enrollments (student_id, class_id) SELECT user_id, 8611 FROM users WHERE username IN (${placeholders})`,
        params: names,
      }]);
      await loginAsTeacher(page);
      for (const item of [
        { path: "experiment-reports", stat: "学生总数", initial: 10, size: 20 },
        { path: "experiment-progress", stat: "学生总数", initial: 10, size: 20 },
        { path: "experiment-logs", stat: "总学生数", initial: 10, size: 20 },
        { path: "assessment-grades", stat: "总人数", initial: 15, size: 30 },
      ]) {
        await page.goto(`/teacher.html#/${item.path}`);
        await chooseClass(page, CLASS_NAMES.highPerforming);
        await expectStatisticNumber(page, item.stat, 61);
        const rows = page.locator(".ant-table-tbody > tr.ant-table-row");
        await expect(rows).toHaveCount(item.initial);
        await page.locator(".ant-pagination-options .ant-select").click();
        await page.locator(".ant-select-item-option-content").getByText(`${item.size} 条/页`, { exact: true }).click();
        await expect(rows).toHaveCount(item.size);
        await page.locator(".ant-pagination-next").click();
        await expect(rows).toHaveCount(item.size);
        await expectStatisticNumber(page, item.stat, 61);
        if (item.path === "experiment-reports") await expect(rows.first().locator("td").first()).toHaveText("21");
        await chooseClass(page, CLASS_NAMES.mixedState);
        await expectStatisticNumber(page, item.stat, 6);
        await expect(rows).toHaveCount(6);
        await expect(rows.filter({ hasText: "pagination-audit" })).toHaveCount(0);
      }
    } finally {
      runE2EDatabaseStatements([{ sql: `DELETE FROM users WHERE username IN (${placeholders})`, params: names }]);
    }
  });

  test("@statistics-audit 带空格搜索与切班保持统计和整班CSV范围一致", async ({ page }) => {
    await loginAsTeacher(page);
    for (const item of [
      { path: "experiment-reports", placeholder: "学号或姓名", exportLabel: "导出 CSV" },
      { path: "experiment-progress", placeholder: "学号或姓名", exportLabel: null },
      { path: "experiment-logs", placeholder: "学号或姓名", exportLabel: null },
      { path: "assessment-grades", placeholder: "搜索学号或姓名", exportLabel: "导出成绩" },
    ]) {
      await page.goto(`/teacher.html#/${item.path}`);
      await chooseClass(page, CLASS_NAMES.highPerforming);
      const rows = page.locator(".ant-table-tbody > tr.ant-table-row");
      const total = page.locator(".ant-statistic-content-value").first();
      await expect(total).toHaveText("5");
      const search = page.getByPlaceholder(item.placeholder);
      await search.fill(" 20247002 ");
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText("20247002");
      await expect(total).toHaveText("5");
      if (item.exportLabel) {
        await page.getByRole("button", { name: item.exportLabel }).click();
        const download = page.locator('a[download$=".csv"]').first();
        await expect(download).toBeVisible();
        const csv = parseCsv((await readBlobBytes(page, download)).toString("utf8"));
        const usernameColumn = csv[0]!.indexOf("学号");
        expect(usernameColumn).toBeGreaterThanOrEqual(0);
        expect(csv.slice(1).map(row => row[usernameColumn]).sort()).toEqual([
          "20247002", "20247003", "20247004", "20247005", "20247006",
        ]);
      }
      await chooseClass(page, CLASS_NAMES.mixedState);
      await expect(total).toHaveText("6");
      // The visible search is deliberately retained across class changes.
      await expect(search).toHaveValue(" 20247002 ");
      await expect(rows).toHaveCount(0);
      await expect(page.locator('a[download$=".csv"]')).toHaveCount(0);
      await search.fill("  ");
      await expect(rows).toHaveCount(6);
      await chooseClass(page, CLASS_NAMES.highPerforming);
      await expect(total).toHaveText("5");
      await expect(rows).toHaveCount(5);
    }
  });

  test("@statistics-audit 旧班导出延迟成功或失败不覆盖新班CSV", async ({ page }) => {
    await loginAsTeacher(page);
    for (const item of [
      { path: "experiment-reports", endpoint: "report-export.csv", button: "导出 CSV" },
      { path: "assessment-grades", endpoint: "grade-export.csv", button: "导出成绩" },
    ]) {
      for (const lateFailure of [false, true]) {
        await page.goto(`/teacher.html#/${item.path}`);
        await chooseClass(page, CLASS_NAMES.highPerforming);
        await expect(page.locator(".ant-statistic-content-value").first()).toHaveText("5");
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        let fetched = false;
        let delivered = false;
        const pattern = `**/api/v1/classes/8611/${item.endpoint}`;
        const handler = async (route: Route) => {
          const response = await route.fetch();
          expect(response.ok()).toBeTruthy();
          fetched = true;
          await gate;
          if (lateFailure) {
            await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "旧班导出延迟失败" }) });
          } else {
            await route.fulfill({ response });
          }
          delivered = true;
        };
        await page.route(pattern, handler);
        try {
          await page.getByRole("button", { name: item.button }).click();
          await expect.poll(() => fetched).toBe(true);
          await chooseClass(page, CLASS_NAMES.mixedState);
          await expect(page.locator(".ant-statistic-content-value").first()).toHaveText("6");
          await expect(page.locator('a[download$=".csv"]')).toHaveCount(0);
          await page.getByRole("button", { name: item.button }).click();
          const download = page.locator('a[download$=".csv"]').first();
          await expect(download).toBeVisible();
          const currentUrl = await download.getAttribute("href");
          release();
          await expect.poll(() => delivered).toBe(true);
          await expect(download).toHaveAttribute("href", currentUrl!);
          const csv = parseCsv((await readBlobBytes(page, download)).toString("utf8"));
          const usernameColumn = csv[0]!.indexOf("学号");
          expect(usernameColumn).toBeGreaterThanOrEqual(0);
          expect(csv.slice(1).map(row => row[usernameColumn]).sort()).toEqual([
            "20247007", "20247008", "20247009", "20247010", "20247011", "20247017",
          ]);
          await expect(page.getByText("旧班导出延迟失败", { exact: true })).toHaveCount(0);
        } finally {
          release();
          await page.unroute(pattern, handler);
        }
      }
    }
  });

  test("@statistics-audit 零分与及格边界在真实成绩统计和图表中保持一致", async ({ page }) => {
    const original = queryE2EDatabase<{ experiment_id: number; username: string; report_quality: number | null }>(`
      SELECT g.experiment_id,u.username,g.report_quality FROM experiment_grade g
      JOIN experiment_status s ON s.experiment_id=g.experiment_id
      JOIN users u ON u.user_id=s.student_id JOIN enrollments e ON e.student_id=u.user_id
      WHERE e.class_id=8611 ORDER BY u.username`);
    expect(original.map(row => row.username)).toEqual(["20247002", "20247003", "20247004", "20247005", "20247006"]);
    const [policy] = queryE2EDatabase<Record<string, number>>("SELECT exp_flow_weight,knowledge_test_weight,model_quality_weight,report_quality_weight FROM grade_weights WHERE class_id=8611");
    const scores = [0, 59.99, 60, 100, 100];
    try {
      runE2EDatabaseStatements([
        { sql: "UPDATE grade_weights SET exp_flow_weight=0,knowledge_test_weight=0,model_quality_weight=0,report_quality_weight=100 WHERE class_id=8611" },
        ...original.map((row, i) => ({ sql: "UPDATE experiment_grade SET report_quality=? WHERE experiment_id=?", params: [scores[i], row.experiment_id] })),
      ]);
      await loginAsTeacher(page);
      expect((await getClassGradeRows(page, 8611)).map(row => row.final_score)).toEqual([0, 59.99, 60, null, 100]);
      const summary = (await getTeacherGradeSummaries(page)).find(row => row.class_id === 8611)!;
      expect(summary).toMatchObject({ total_students: 5, graded_count: 4, submitted_count: 1 });
      expect(summary.average_score).toBeCloseTo(54.9975, 8);
      await openGradeOverviewPage(page);
      await openGradeOverviewClassDetail(page, CLASS_NAMES.highPerforming);
      await expectStatisticNumber(page, "已评分", 4);
      await expectStatisticNumber(page, "平均分", 55);
      await expectStatisticNumber(page, "最低分", 0);
      await expectStatisticNumber(page, "最高分", 100);
      const gradeRows = page.locator(".ant-table-tbody > tr.ant-table-row");
      for (const [username, score] of [["20247002", "0.00"], ["20247003", "59.99"], ["20247004", "60.00"], ["20247006", "100.00"]]) {
        const row = gradeRows.filter({ hasText: username! });
        await expect(row.locator("td").nth(6)).toHaveText(score!);
      }
      await expect(gradeRows.filter({ hasText: "20247005" }).locator("td").nth(6)).toHaveText("—");
      const distribution = page.locator(".ant-card").filter({ has: page.getByText("成绩分布", { exact: true }) });
      for (const [label, count] of [["≥90 优秀", "1"], ["80-89 良好", "0"], ["70-79 中等", "0"], ["60-69 及格", "1"], ["<60 不及格", "2"]]) {
        await expect(distribution.getByText(label!, { exact: true }).locator("..").locator("span").last()).toHaveText(count!);
      }
      const dots = getChartWrapper(page, 0).locator(".recharts-line .recharts-dot");
      await expect(dots).toHaveCount(4);
      for (const [index, score] of ["100.00", "60.00", "59.99", "0.00"].entries()) {
        await expect(async () => {
          await hoverLocatorCenter(page, dots.nth(index));
          await expect(getChartWrapper(page, 0).locator(".recharts-tooltip-wrapper"))
            .toContainText(`总分 : ${score}`, { timeout: 500 });
        }).toPass({ timeout: 10_000 });
      }
      const histogram = page.getByRole("region", { name: "总分区间分布图" });
      const bars = histogram.locator(".recharts-bar-rectangle");
      await expect(bars).toHaveCount(10);
      await expect(async () => {
        const nonEmpty: number[] = [];
        for (let i = 0; i < 10; i++) {
          const box = await bars.nth(i).boundingBox();
          if (box && box.width > 0 && box.height > 0) nonEmpty.push(i);
        }
        expect(nonEmpty).toEqual([0, 5, 6, 9]);
      }).toPass({ timeout: 10_000 });
      for (const [index, label] of [[0, "0-10"], [5, "50-60"], [6, "60-70"], [9, "90-100"]] as const) {
        await bars.nth(index).scrollIntoViewIfNeeded();
        await hoverLocatorCenter(page, bars.nth(index));
        const tooltip = histogram.locator(".recharts-tooltip-wrapper");
        await expect(tooltip).toContainText(label);
        await expect(tooltip).toContainText("人数 : 1 人");
      }
    } finally {
      runE2EDatabaseStatements([
        ...original.map(row => ({ sql: "UPDATE experiment_grade SET report_quality=? WHERE experiment_id=?", params: [row.report_quality, row.experiment_id] })),
        { sql: "UPDATE grade_weights SET exp_flow_weight=?,knowledge_test_weight=?,model_quality_weight=?,report_quality_weight=? WHERE class_id=8611",
          params: [policy!.exp_flow_weight, policy!.knowledge_test_weight, policy!.model_quality_weight, policy!.report_quality_weight] },
      ]);
    }
  });

  test("@statistics-audit 重新评为零分后报告均分与最终成绩同步且切班不丢零分", async ({ page }) => {
    await loginAsTeacher(page);
    const original = (await getClassReports(page, 8611)).find(row => row.username === "20247002")!;
    const [stored] = queryE2EDatabase<{ model_quality: number }>("SELECT model_quality FROM experiment_grade WHERE experiment_id=?", [original.experiment_id]);
    const otherBefore = await getClassGradeRows(page, 8612);
    try {
      await openExperimentReportsPage(page);
      await chooseClass(page, CLASS_NAMES.highPerforming);
      const row = await expectSearchResultRow(page, "20247002");
      const modal = await openReportReviewModal(row);
      await fillReportReviewForm(modal, { reportScore: "0", modelScore: "0" });
      await modal.getByRole(ExperimentReportSelectors.saveReviewBtn.role, { name: ExperimentReportSelectors.saveReviewBtn.name }).click();
      await expectSuccessMessage(page, "评阅结果保存成功");
      // Four graded reports remain in the denominator: (0 + 92 + 88 + 80) / 4.
      await expectStatisticNumber(page, "报告平均得分", 65);
      await expectStatisticNumber(page, "当前有效提交", 5);
      await expectStatisticNumber(page, "待评分", 1);
      expect((await getClassReports(page, 8611)).find(row => row.username === "20247002"))
        .toMatchObject({ grade: 0, status: "graded" });
      const persisted = queryE2EDatabase<{ grade: number; report_quality: number; model_quality: number }>(`
        SELECT r.grade,g.report_quality,g.model_quality FROM experiment_reports r
        JOIN experiment_grade g ON g.experiment_id=r.experiment_id WHERE r.report_id=?`, [original.report_id]);
      expect(persisted).toEqual([{ grade: 0, report_quality: 0, model_quality: 0 }]);
      expect((await getClassGradeRows(page, 8611)).map(row => row.final_score))
        .toEqual([57.06, 91.46, 87.46, null, 78.66]);
      expect((await getTeacherGradeSummaries(page)).find(row => row.class_id === 8611)?.average_score).toBeCloseTo(78.66, 8);
      expect(await getClassGradeRows(page, 8612)).toEqual(otherBefore);
      await chooseClass(page, CLASS_NAMES.mixedState);
      await expectStatisticNumber(page, "学生总数", 6);
      await chooseClass(page, CLASS_NAMES.highPerforming);
      await expectStatisticNumber(page, "报告平均得分", 65);
      const returnedRow = await expectSearchResultRow(page, "20247002");
      const returnedModal = await openReportReviewModal(returnedRow);
      await expect(returnedModal.getByPlaceholder(ExperimentReportSelectors.reportScoreInput.placeholder)).toHaveValue("0");
      await expect(returnedModal.getByPlaceholder(ExperimentReportSelectors.modelScoreInput.placeholder)).toHaveValue("0");
      await returnedModal.getByRole("button", { name: /取\s*消/ }).click();
      await openGradeOverviewPage(page);
      await openGradeOverviewClassDetail(page, CLASS_NAMES.highPerforming);
      await expectStatisticNumber(page, "已评分", 4);
      await expectStatisticNumber(page, "平均分", 78.7);
      await expect((await expectSearchResultRow(page, "20247002")).locator("td").nth(6)).toHaveText("57.06");
    } finally {
      const current = (await getClassReports(page, 8611)).find(row => row.report_id === original.report_id)!;
      const response = await putAuthedJson(page, BACKEND_ORIGIN, `/api/v1/reports/${original.report_id}`, {
        expected_status: "graded", expected_review_revision: current.review_revision,
        grade: original.grade, experiment_grade: { model_quality: stored!.model_quality },
      });
      expect(response.ok()).toBeTruthy();
    }
  });

  test("@statistics-audit 四页切入无班级学期再返回不残留旧统计", async ({ page }) => {
    const [inserted] = runE2EDatabaseStatements<[{ insertId: number }]>([{
      sql: "INSERT INTO academic_terms (academic_year, semester, is_active) VALUES ('2098-2099', 1, 0)",
    }]);
    const selectTerm = async (label: string) => {
      await page.locator(".teacher-academic-term-select .ant-select").click();
      await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option")
        .filter({ hasText: label }).click();
    };
    try {
      await loginAsTeacher(page);
      for (const path of ["experiment-reports", "experiment-progress", "experiment-logs", "assessment-grades"]) {
        await page.goto(`/teacher.html#/${path}`);
        await chooseClass(page, CLASS_NAMES.highPerforming);
        await expect(page.locator(".ant-statistic-content-value").first()).toHaveText("5");
        await selectTerm("2098-2099 第1学期");
        await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
        await expect(page.locator(".ant-table-tbody > tr.ant-table-row")).toHaveCount(0);
        await expect(page.locator(".recharts-wrapper")).toHaveCount(0);
        expect(await page.locator(".ant-statistic-content-value").allTextContents())
          .not.toContain("5");
        await selectTerm("2025-2026 第2学期");
        await chooseClass(page, CLASS_NAMES.highPerforming);
        await expect(page.locator(".ant-statistic-content-value").first()).toHaveText("5");
        await expect(page.locator(".ant-table-tbody > tr.ant-table-row")).toHaveCount(5);
      }
    } finally {
      runE2EDatabaseStatements([{ sql: "DELETE FROM academic_terms WHERE term_id = ?", params: [inserted.insertId] }]);
    }
  });

  test("成绩总览支持多班级卡片、明细表格和图表", async ({ page }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const teacherSummaries = await getTeacherGradeSummaries(page);

    expect(Array.from(managedClasses.keys())).toEqual(
      Object.values(CLASS_NAMES),
    );
    expect(teacherSummaries).toHaveLength(3);

    await openGradeOverviewPage(page);

    for (const summary of teacherSummaries) {
      await expectClassCardMatchesSummary(page, summary);
    }

    const highPerformingClassId = managedClasses.get(CLASS_NAMES.highPerforming);
    expect(highPerformingClassId).toBeDefined();

    const highPerformingRows = await getClassGradeRows(page, highPerformingClassId!);
    const highPerformingStats = computeClassGradeStats(highPerformingRows);

    await openGradeOverviewClassDetail(page, CLASS_NAMES.highPerforming);
    await expectStatisticNumber(page, GradeOverviewSelectors.totalStudentsStat, highPerformingStats.total);
    await expectStatisticNumber(page, GradeOverviewSelectors.gradedCountStat, highPerformingStats.graded);
    await expectStatisticNumber(page, GradeOverviewSelectors.averageScoreStat, highPerformingStats.avg);
    await expectStatisticNumber(page, GradeOverviewSelectors.maxScoreStat, highPerformingStats.max);
    await expectStatisticNumber(page, GradeOverviewSelectors.minScoreStat, highPerformingStats.min);

    await expect(page.getByText("总分排序趋势")).toBeVisible();
    await expect(page.getByText("总分区间分布")).toBeVisible();
    await expect(page.getByText("评分维度平均分")).toBeVisible();

    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247002");
    const gradedRow = await expectSearchResultRow(page, "20247002");
    await expandGradeOverviewRowDetail(gradedRow);
    await expect(page.getByText("实验流程", { exact: false }).first()).toBeVisible();
  });

  test("全部班级视图中的图表与当前有效提交率文本和汇总数据一致", async ({ page }) => {
    await loginAsTeacher(page);

    const teacherSummaries = await getTeacherGradeSummaries(page);
    await openGradeOverviewPage(page);

    for (const summary of teacherSummaries) {
      // ResponsiveContainer lays out the SVG after the summary cards mount.
      // Wait for the rendered labels instead of freezing an early empty snapshot.
      await expect(getChartWrapper(page, 0).locator("svg")).toContainText(summary.class_name);
    }

    await expect(page.getByText("已评分", { exact: true })).toBeVisible();
    await expect(page.getByText("待评分", { exact: true })).toBeVisible();
    await expect(page.getByText("待重做/重做中", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("未提交", { exact: true })).toBeVisible();

    for (const summary of teacherSummaries) {
      const submittedTotal = summary.graded_count + summary.submitted_count;
      const submissionRate = summary.total_students
        ? ((submittedTotal / summary.total_students) * 100).toFixed(1)
        : "0.0";

      const submissionRow = page
        .locator("div")
        .filter({ hasText: summary.class_name })
        .filter({ hasText: `${submittedTotal}/${summary.total_students}` })
        .first();
      await expect(submissionRow).toContainText(`${submissionRate}%`);
      await expect(submissionRow).toContainText(
        `${submittedTotal}/${summary.total_students}`,
      );
    }
  });

  test("单班级成绩表格、趋势图点位和分布图非空分箱与后端数据一致", async ({
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const highPerformingClassId = managedClasses.get(CLASS_NAMES.highPerforming);
    expect(highPerformingClassId).toBeDefined();

    const gradeRows = await getClassGradeRows(page, highPerformingClassId!);
    const expectedTrendScores = [...gradeRows]
      .filter(
        (row): row is GradeSummaryRow & { final_score: number } =>
          row.report_status === "graded" && row.final_score !== null,
      )
      .map((row) => Number(row.final_score))
      .sort((left, right) => right - left);
    const expectedHistogramBinCount = computeHistogramNonEmptyBinCount(gradeRows);

    await openGradeOverviewPage(page);
    await openGradeOverviewClassDetail(page, CLASS_NAMES.highPerforming);

    const knownRows = [
      { username: "20247002", fullName: "高分班学生甲", statusText: "已评分" },
      { username: "20247005", fullName: "高分班学生丁", statusText: "待评分" },
    ] as const;

    for (const expected of knownRows) {
      const apiRow = gradeRows.find((row) => row.username === expected.username);
      expect(apiRow).toBeDefined();

      const row = await expectSearchResultRow(page, expected.username);
      await expect(row).toContainText(expected.fullName);
      await expect(row).toContainText(expected.statusText);
      if (apiRow?.final_score !== null && apiRow?.final_score !== undefined) {
        await expect(row).toContainText(apiRow.final_score.toFixed(2));
      }
    }

    const renderedTrendTooltips: string[] = [];
    const trendDots = getChartWrapper(page, 0).locator(".recharts-line .recharts-dot");
    const trendCount = await trendDots.count();
    expect(trendCount).toBe(expectedTrendScores.length);

    for (let index = 0; index < trendCount; index += 1) {
      await hoverLocatorCenter(page, trendDots.nth(index));
      await page.waitForTimeout(150);
      renderedTrendTooltips.push(await readChartTooltipText(page, 0));
    }

    expect(renderedTrendTooltips).toEqual(
      expectedTrendScores.map(
        (score, index) => `排名 ${index + 1}总分 : ${score.toFixed(2)}`.replace(/\s+/g, " ").trim(),
      ),
    );

    const histogramBars = getChartWrapper(page, 1).locator(".recharts-bar-rectangle");
    let nonEmptyHistogramBars = 0;
    for (let index = 0; index < (await histogramBars.count()); index += 1) {
      const box = await histogramBars.nth(index).boundingBox();
      if (box && box.width > 0 && box.height > 0) {
        nonEmptyHistogramBars += 1;
      }
    }
    expect(nonEmptyHistogramBars).toBe(expectedHistogramBinCount);

  });

  test("实验报告和实验进度支持跨班级切换与表格校验", async ({ page }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const mixedClassId = managedClasses.get(CLASS_NAMES.mixedState);
    const linkedClassId = managedClasses.get(CLASS_NAMES.linkedFlow);

    expect(mixedClassId).toBeDefined();
    expect(linkedClassId).toBeDefined();

    await openExperimentProgressPage(page);
    await chooseClass(page, CLASS_NAMES.mixedState);

    const mixedProgress = await getClassProgress(page, mixedClassId!);
    const mixedProgressStats = computeProgressStats(mixedProgress);

    await expectStatisticNumber(page, ExperimentProgressSelectors.totalStudentsStat, mixedProgressStats.total);
    await expectStatisticNumber(page, ExperimentProgressSelectors.completedStat, mixedProgressStats.completed);
    await expectStatisticNumber(page, ExperimentProgressSelectors.inProgressStat, mixedProgressStats.inProgress);
    await expectStatisticNumber(page, ExperimentProgressSelectors.notStartedStat, mixedProgressStats.notStarted);
    await expectStatisticNumber(page, ExperimentProgressSelectors.avgCompletionStat, mixedProgressStats.averageCompletion);

    await searchStudents(page, ExperimentProgressSelectors.searchInput.placeholder, "20247010");
    const inProgressRow = await expectSearchResultRow(page, "20247010");
    await inProgressRow.locator(".ant-table-row-expand-icon").first().click();
    await expect(inProgressRow).toContainText("进行中");
    await expect(inProgressRow).toContainText("4/7 步");
    await expect(page.getByText(ExperimentProgressSelectors.stepCompletionText)).toBeVisible();
    await expect(page.getByText(ExperimentProgressSelectors.timelineText)).toBeVisible();

    await searchStudents(page, ExperimentProgressSelectors.searchInput.placeholder, "20247011");
    const notStartedRow = await expectSearchResultRow(page, "20247011");
    await expect(notStartedRow).toContainText("未开始");
    await expect(notStartedRow).toContainText("0/7 步");

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.linkedFlow);

    const linkedReports = await getClassReports(page, linkedClassId!);
    const linkedReportStats = computeReportStats(linkedReports);

    await expectStatisticNumber(page, "学生总数", linkedReportStats.total);
    await expectStatisticNumber(page, "当前有效提交", linkedReportStats.submitted);
    await expectStatisticNumber(page, "待评分", linkedReportStats.pendingReview);
    if (linkedReportStats.averageGrade !== null) {
      await expectStatisticNumber(page, "报告平均得分", linkedReportStats.averageGrade);
    }

    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247013");
    const pendingRow = await expectSearchResultRow(page, "20247013");
    await expect(pendingRow).toContainText("联动班学生丙");
    await expect(pendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);

    await chooseClass(page, CLASS_NAMES.mixedState);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247009");
    const rejectedRow = await expectSearchResultRow(page, "20247009");
    await expect(rejectedRow).toContainText("混合班学生丙");
    await expect(rejectedRow).toContainText(ExperimentReportSelectors.statusRejected);
    await expect(rejectedRow).toContainText("报告缺少关键图表，请补充后重提。");
  });

  test("教师完成评阅后报告统计、成绩总览和单班级表格同步更新", async ({
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const highPerformingClassId = managedClasses.get(CLASS_NAMES.highPerforming);
    expect(highPerformingClassId).toBeDefined();

    const beforeReports = computeReportStats(
      await getClassReports(page, highPerformingClassId!),
    );
    const beforeSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.highPerforming,
    );
    expect(beforeSummary).toBeDefined();

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.highPerforming);
    await expectStatisticNumber(page, "学生总数", beforeReports.total);
    await expectStatisticNumber(page, "当前有效提交", beforeReports.submitted);
    await expectStatisticNumber(page, "待评分", beforeReports.pendingReview);
    if (beforeReports.averageGrade !== null) {
      await expectStatisticNumber(page, "报告平均得分", beforeReports.averageGrade);
    }

    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247005");
    const pendingRow = await expectSearchResultRow(page, "20247005");
    await expect(pendingRow).toContainText("高分班学生丁");
    await expect(pendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);

    const reviewModal = await openReportReviewModal(pendingRow);
    await fillReportReviewForm(reviewModal, {
      reportScore: "90",
      modelScore: "87",
      feedback: "E2E 教师多班级评阅通过。",
    });
    await reviewModal
      .getByRole(ExperimentReportSelectors.saveReviewBtn.role, {
        name: ExperimentReportSelectors.saveReviewBtn.name,
      })
      .click();
    await expectSuccessMessage(page, "评阅结果保存成功");

    const afterReports = computeReportStats(
      await getClassReports(page, highPerformingClassId!),
    );
    expect(afterReports.pendingReview).toBe(beforeReports.pendingReview - 1);
    expect(afterReports.reviewed).toBe(beforeReports.reviewed + 1);
    expect(afterReports.submitted).toBe(beforeReports.submitted);
    expect(afterReports.averageGrade).not.toBeNull();

    const afterSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.highPerforming,
    );
    expect(afterSummary).toBeDefined();
    expect(afterSummary!.graded_count).toBe(beforeSummary!.graded_count + 1);
    expect(afterSummary!.submitted_count).toBe(beforeSummary!.submitted_count - 1);
    expect(afterSummary!.rejected_count).toBe(beforeSummary!.rejected_count);

    const afterGradeRows = await getClassGradeRows(page, highPerformingClassId!);
    const reviewedGradeRow = afterGradeRows.find((row) => row.username === "20247005");
    expect(reviewedGradeRow).toBeDefined();
    expect(reviewedGradeRow!.report_status).toBe("graded");
    expect(reviewedGradeRow!.final_score).not.toBeNull();

    await expectStatisticNumber(page, "当前有效提交", afterReports.submitted);
    await expectStatisticNumber(page, "待评分", afterReports.pendingReview);
    if (afterReports.averageGrade !== null) {
      await expectStatisticNumber(page, "报告平均得分", afterReports.averageGrade);
    }
    const reviewedReportRow = await expectSearchResultRow(page, "20247005");
    await expect(reviewedReportRow).toContainText(ExperimentReportSelectors.statusGraded);

    await openGradeOverviewPage(page);
    await expectClassCardMatchesSummary(page, afterSummary!);

    const afterGradeStats = computeClassGradeStats(afterGradeRows);
    await openGradeOverviewClassDetail(page, CLASS_NAMES.highPerforming);
    await expectStatisticNumber(page, GradeOverviewSelectors.totalStudentsStat, afterGradeStats.total);
    await expectStatisticNumber(page, GradeOverviewSelectors.gradedCountStat, afterGradeStats.graded);
    await expectStatisticNumber(page, GradeOverviewSelectors.averageScoreStat, afterGradeStats.avg);

    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247005");
    const reviewedGradeOverviewRow = await expectSearchResultRow(page, "20247005");
    await expect(reviewedGradeOverviewRow).toContainText("高分班学生丁");
    await expect(reviewedGradeOverviewRow).toContainText("已评分");
    await expect(reviewedGradeOverviewRow).toContainText(
      reviewedGradeRow!.final_score!.toFixed(2),
    );
  });

  test("教师驳回报告后报告统计、成绩总览和单班级表格同步更新", async ({
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const linkedClassId = managedClasses.get(CLASS_NAMES.linkedFlow);
    expect(linkedClassId).toBeDefined();

    const beforeReports = computeReportStats(
      await getClassReports(page, linkedClassId!),
    );
    const beforeSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.linkedFlow,
    );
    expect(beforeSummary).toBeDefined();

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.linkedFlow);
    await expectStatisticNumber(page, "学生总数", beforeReports.total);
    await expectStatisticNumber(page, "当前有效提交", beforeReports.submitted);
    await expectStatisticNumber(page, "待评分", beforeReports.pendingReview);

    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247013");
    const pendingRow = await expectSearchResultRow(page, "20247013");
    await expect(pendingRow).toContainText("联动班学生丙");
    await expect(pendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);

    const rejectReason = "E2E 多班级教师驳回，需补充图表说明。";
    const rejectModal = await openReportReviewModal(pendingRow);
    await fillReportRejectReason(rejectModal, rejectReason);
    await rejectReportAndConfirm(rejectModal);
    await expectSuccessMessage(page, "报告已驳回");

    const afterReportRows = await getClassReports(page, linkedClassId!);
    const rejectedReport = afterReportRows.find((row) => row.username === "20247013");
    expect(rejectedReport?.status).toBe("rejected");
    expect(rejectedReport?.grade).toBeNull();
    const afterReports = computeReportStats(afterReportRows);
    expect(afterReports.submitted).toBe(beforeReports.submitted - 1);
    expect(afterReports.pendingReview).toBe(beforeReports.pendingReview - 1);
    expect(afterReports.rejected).toBe(beforeReports.rejected + 1);
    expect(afterReports.reviewed).toBe(beforeReports.reviewed);

    const afterSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.linkedFlow,
    );
    expect(afterSummary).toBeDefined();
    expect(afterSummary!.graded_count).toBe(beforeSummary!.graded_count);
    expect(afterSummary!.submitted_count).toBe(beforeSummary!.submitted_count - 1);
    expect(afterSummary!.rejected_count).toBe(beforeSummary!.rejected_count + 1);
    expect(afterSummary!.not_submitted_count).toBe(beforeSummary!.not_submitted_count);

    await expectStatisticNumber(page, "当前有效提交", afterReports.submitted);
    await expectStatisticNumber(page, "待评分", afterReports.pendingReview);
    const rejectedReportRow = await expectSearchResultRow(page, "20247013");
    await expect(rejectedReportRow).toContainText(ExperimentReportSelectors.statusRejected);
    await expect(rejectedReportRow).toContainText(rejectReason);

    await openGradeOverviewPage(page);
    await expectClassCardMatchesSummary(page, afterSummary!);

    const afterGradeRows = await getClassGradeRows(page, linkedClassId!);
    const rejectedGradeRow = afterGradeRows.find((row) => row.username === "20247013");
    expect(rejectedGradeRow).toBeDefined();
    expect(rejectedGradeRow!.report_status).toBe("rejected");
    expect(rejectedGradeRow!.exp_flow_score).toBeNull();
    expect(rejectedGradeRow!.knowledge_test).toBeNull();
    expect(rejectedGradeRow!.model_quality).toBeNull();
    expect(rejectedGradeRow!.report_quality).toBeNull();
    expect(rejectedGradeRow!.final_score).toBeNull();
    expect(rejectedGradeRow!.exp_flow_breakdown?.every((entry) =>
      entry.score === null && entry.weighted_score === null
    )).toBe(true);

    await openGradeOverviewClassDetail(page, CLASS_NAMES.linkedFlow);
    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247013");
    const rejectedGradeOverviewRow = await expectSearchResultRow(page, "20247013");
    await expect(rejectedGradeOverviewRow).toContainText("联动班学生丙");
    await expect(rejectedGradeOverviewRow).toContainText("已驳回");
  });

  test("助教完成评阅后教师端报告统计与成绩总览同步更新", async ({
    browser,
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const linkedClassId = managedClasses.get(CLASS_NAMES.linkedFlow);
    expect(linkedClassId).toBeDefined();

    const beforeReports = computeReportStats(
      await getClassReports(page, linkedClassId!),
    );
    const beforeSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.linkedFlow,
    );
    expect(beforeSummary).toBeDefined();

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.linkedFlow);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247015");
    const teacherPendingRow = await expectSearchResultRow(page, "20247015");
    await expect(teacherPendingRow).toContainText("联动班学生戊");
    await expect(teacherPendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);

    const assistantContext = await browser.newContext({
      baseURL: FRONTEND_ORIGIN,
      viewport: { width: 1280, height: 800 },
    });
    const assistantPage = await assistantContext.newPage();

    try {
      await loginAsAssistant(assistantPage);
      await openExperimentReportsPage(assistantPage);
      await chooseClass(assistantPage, CLASS_NAMES.linkedFlow);
      await searchStudents(
        assistantPage,
        ExperimentReportSelectors.searchInput.placeholder,
        "20247015",
      );
      const assistantPendingRow = await expectSearchResultRow(assistantPage, "20247015");
      await expect(assistantPendingRow).toContainText("联动班学生戊");
      await expect(assistantPendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);

      const reviewModal = await openReportReviewModal(assistantPendingRow);
      await fillReportReviewForm(reviewModal, {
        reportScore: "86",
        modelScore: "88",
        feedback: "Assistant multiclass cross-role review.",
      });
      await reviewModal
        .getByRole(ExperimentReportSelectors.saveReviewBtn.role, {
          name: ExperimentReportSelectors.saveReviewBtn.name,
        })
        .click();
      await expectSuccessMessage(assistantPage, "评阅结果保存成功");
      const assistantReviewedRow = await expectSearchResultRow(assistantPage, "20247015");
      await expect(assistantReviewedRow).toContainText(ExperimentReportSelectors.statusGraded);
    } finally {
      await assistantContext.close();
    }

    const afterReports = computeReportStats(
      await getClassReports(page, linkedClassId!),
    );
    expect(afterReports.pendingReview).toBe(beforeReports.pendingReview - 1);
    expect(afterReports.reviewed).toBe(beforeReports.reviewed + 1);
    expect(afterReports.submitted).toBe(beforeReports.submitted);

    const afterSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.linkedFlow,
    );
    expect(afterSummary).toBeDefined();
    expect(afterSummary!.graded_count).toBe(beforeSummary!.graded_count + 1);
    expect(afterSummary!.submitted_count).toBe(beforeSummary!.submitted_count - 1);
    expect(afterSummary!.rejected_count).toBe(beforeSummary!.rejected_count);

    await page.reload();
    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.linkedFlow);
    await expectStatisticNumber(page, "当前有效提交", afterReports.submitted);
    await expectStatisticNumber(page, "待评分", afterReports.pendingReview);
    if (afterReports.averageGrade !== null) {
      await expectStatisticNumber(page, "报告平均得分", afterReports.averageGrade);
    }
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247015");
    const teacherReviewedRow = await expectSearchResultRow(page, "20247015");
    await expect(teacherReviewedRow).toContainText("联动班学生戊");
    await expect(teacherReviewedRow).toContainText(ExperimentReportSelectors.statusGraded);
    await expect(teacherReviewedRow).toContainText("Assistant multiclass cross-role review.");

    await openGradeOverviewPage(page);
    await expectClassCardMatchesSummary(page, afterSummary!);

    const afterGradeRows = await getClassGradeRows(page, linkedClassId!);
    const reviewedGradeRow = afterGradeRows.find((row) => row.username === "20247015");
    expect(reviewedGradeRow).toBeDefined();
    expect(reviewedGradeRow!.report_status).toBe("graded");
    expect(reviewedGradeRow!.final_score).not.toBeNull();

    await openGradeOverviewClassDetail(page, CLASS_NAMES.linkedFlow);
    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247015");
    const reviewedGradeOverviewRow = await expectSearchResultRow(page, "20247015");
    await expect(reviewedGradeOverviewRow).toContainText("联动班学生戊");
    await expect(reviewedGradeOverviewRow).toContainText("已评分");
    await expect(reviewedGradeOverviewRow).toContainText(
      reviewedGradeRow!.final_score!.toFixed(2),
    );
  });

  test("助教驳回报告后教师端报告统计与成绩总览同步更新", async ({
    browser,
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const linkedClassId = managedClasses.get(CLASS_NAMES.linkedFlow);
    expect(linkedClassId).toBeDefined();

    const beforeReports = computeReportStats(
      await getClassReports(page, linkedClassId!),
    );
    const beforeSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.linkedFlow,
    );
    expect(beforeSummary).toBeDefined();

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.linkedFlow);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247016");
    const teacherPendingRow = await expectSearchResultRow(page, "20247016");
    await expect(teacherPendingRow).toContainText("联动班学生己");
    await expect(teacherPendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);

    const assistantContext = await browser.newContext({
      baseURL: FRONTEND_ORIGIN,
      viewport: { width: 1280, height: 800 },
    });
    const assistantPage = await assistantContext.newPage();

    try {
      await loginAsAssistant(assistantPage);
      await openExperimentReportsPage(assistantPage);
      await chooseClass(assistantPage, CLASS_NAMES.linkedFlow);
      await searchStudents(
        assistantPage,
        ExperimentReportSelectors.searchInput.placeholder,
        "20247016",
      );
      const assistantPendingRow = await expectSearchResultRow(assistantPage, "20247016");
      await expect(assistantPendingRow).toContainText("联动班学生己");
      await expect(assistantPendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);

      const rejectReason = "Assistant multiclass cross-role rejection.";
      const rejectModal = await openReportReviewModal(assistantPendingRow);
      await fillReportRejectReason(rejectModal, rejectReason);
      await rejectReportAndConfirm(rejectModal);
      await expectSuccessMessage(assistantPage, "报告已驳回");
      const assistantRejectedRow = await expectSearchResultRow(assistantPage, "20247016");
      await expect(assistantRejectedRow).toContainText(ExperimentReportSelectors.statusRejected);
      await expect(assistantRejectedRow).toContainText(rejectReason);
    } finally {
      await assistantContext.close();
    }

    const afterReports = computeReportStats(
      await getClassReports(page, linkedClassId!),
    );
    expect(afterReports.pendingReview).toBe(beforeReports.pendingReview - 1);
    expect(afterReports.rejected).toBe(beforeReports.rejected + 1);
    expect(afterReports.reviewed).toBe(beforeReports.reviewed);
    expect(afterReports.submitted).toBe(beforeReports.submitted - 1);

    const afterSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.linkedFlow,
    );
    expect(afterSummary).toBeDefined();
    expect(afterSummary!.graded_count).toBe(beforeSummary!.graded_count);
    expect(afterSummary!.submitted_count).toBe(beforeSummary!.submitted_count - 1);
    expect(afterSummary!.rejected_count).toBe(beforeSummary!.rejected_count + 1);
    expect(afterSummary!.not_submitted_count).toBe(beforeSummary!.not_submitted_count);

    await page.reload();
    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.linkedFlow);
    await expectStatisticNumber(page, "当前有效提交", afterReports.submitted);
    await expectStatisticNumber(page, "待评分", afterReports.pendingReview);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247016");
    const teacherRejectedRow = await expectSearchResultRow(page, "20247016");
    await expect(teacherRejectedRow).toContainText("联动班学生己");
    await expect(teacherRejectedRow).toContainText(ExperimentReportSelectors.statusRejected);
    await expect(teacherRejectedRow).toContainText("Assistant multiclass cross-role rejection.");

    await openGradeOverviewPage(page);
    await expectClassCardMatchesSummary(page, afterSummary!);

    const afterGradeRows = await getClassGradeRows(page, linkedClassId!);
    const rejectedGradeRow = afterGradeRows.find((row) => row.username === "20247016");
    expect(rejectedGradeRow).toBeDefined();
    expect(rejectedGradeRow!.report_status).toBe("rejected");

    await openGradeOverviewClassDetail(page, CLASS_NAMES.linkedFlow);
    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247016");
    const rejectedGradeOverviewRow = await expectSearchResultRow(page, "20247016");
    await expect(rejectedGradeOverviewRow).toContainText("联动班学生己");
    await expect(rejectedGradeOverviewRow).toContainText("已驳回");
  });

  test("教师重新评阅已评分报告后统计均值与趋势图再次变化", async ({
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const highPerformingClassId = managedClasses.get(CLASS_NAMES.highPerforming);
    expect(highPerformingClassId).toBeDefined();

    const beforeReports = computeReportStats(
      await getClassReports(page, highPerformingClassId!),
    );
    const beforeSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.highPerforming,
    );
    expect(beforeSummary).toBeDefined();

    const beforeGradeRows = await getClassGradeRows(page, highPerformingClassId!);
    const beforeGradeRow = beforeGradeRows.find((row) => row.username === "20247002");
    expect(beforeGradeRow).toBeDefined();

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.highPerforming);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247002");
    const gradedRow = await expectSearchResultRow(page, "20247002");
    await expect(gradedRow).toContainText("高分班学生甲");
    await expect(gradedRow).toContainText(ExperimentReportSelectors.statusGraded);

    const reviewModal = await openReportReviewModal(gradedRow);
    await fillReportReviewForm(reviewModal, {
      reportScore: "40",
      modelScore: "40",
      feedback: "E2E regrade lowers scores to verify chart refresh.",
    });
    await reviewModal
      .getByRole(ExperimentReportSelectors.saveReviewBtn.role, {
        name: ExperimentReportSelectors.saveReviewBtn.name,
      })
      .click();
    await expectSuccessMessage(page, "评阅结果保存成功");

    const afterReports = computeReportStats(
      await getClassReports(page, highPerformingClassId!),
    );
    expect(afterReports.pendingReview).toBe(beforeReports.pendingReview);
    expect(afterReports.reviewed).toBe(beforeReports.reviewed);
    expect(afterReports.submitted).toBe(beforeReports.submitted);
    expect(afterReports.averageGrade).not.toBe(beforeReports.averageGrade);

    const afterSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.highPerforming,
    );
    expect(afterSummary).toBeDefined();
    expect(afterSummary!.graded_count).toBe(beforeSummary!.graded_count);
    expect(afterSummary!.submitted_count).toBe(beforeSummary!.submitted_count);
    expect(afterSummary!.average_score).not.toBe(beforeSummary!.average_score);

    const afterGradeRows = await getClassGradeRows(page, highPerformingClassId!);
    const afterGradeRow = afterGradeRows.find((row) => row.username === "20247002");
    expect(afterGradeRow).toBeDefined();
    expect(afterGradeRow!.report_status).toBe("graded");
    expect(afterGradeRow!.final_score).not.toBeNull();
    expect(afterGradeRow!.final_score).not.toBe(beforeGradeRow!.final_score);

    await expectStatisticNumber(page, "当前有效提交", afterReports.submitted);
    if (afterReports.averageGrade !== null) {
      await expectStatisticNumber(page, "报告平均得分", afterReports.averageGrade);
    }
    const regradedReportRow = await expectSearchResultRow(page, "20247002");
    await expect(regradedReportRow).toContainText("E2E regrade lowers scores to verify chart refresh.");

    await openGradeOverviewPage(page);
    await expectClassCardMatchesSummary(page, afterSummary!);

    const afterGradeStats = computeClassGradeStats(afterGradeRows);
    const expectedTrendScores = [...afterGradeRows]
      .filter(
        (row): row is GradeSummaryRow & { final_score: number } =>
          row.report_status === "graded" && row.final_score !== null,
      )
      .map((row) => Number(row.final_score))
      .sort((left, right) => right - left);

    await openGradeOverviewClassDetail(page, CLASS_NAMES.highPerforming);
    await expectStatisticNumber(page, GradeOverviewSelectors.gradedCountStat, afterGradeStats.graded);
    await expectStatisticNumber(page, GradeOverviewSelectors.averageScoreStat, afterGradeStats.avg);

    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247002");
    const regradedOverviewRow = await expectSearchResultRow(page, "20247002");
    await expect(regradedOverviewRow).toContainText("高分班学生甲");
    await expect(regradedOverviewRow).toContainText("已评分");
    await expect(regradedOverviewRow).toContainText(afterGradeRow!.final_score!.toFixed(2));

    const renderedTrendTooltips: string[] = [];
    const trendDots = getChartWrapper(page, 0).locator(".recharts-line .recharts-dot");
    const trendCount = await trendDots.count();
    expect(trendCount).toBe(expectedTrendScores.length);

    for (let index = 0; index < trendCount; index += 1) {
      await hoverLocatorCenter(page, trendDots.nth(index));
      await page.waitForTimeout(150);
      renderedTrendTooltips.push(await readChartTooltipText(page, 0));
    }

    expect(renderedTrendTooltips).toEqual(
      expectedTrendScores.map(
        (score, index) => `排名 ${index + 1}总分 : ${score.toFixed(2)}`.replace(/\s+/g, " ").trim(),
      ),
    );
  });

  test("教师无法直接重评已驳回报告且统计保持不变", async ({
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const mixedClassId = managedClasses.get(CLASS_NAMES.mixedState);
    expect(mixedClassId).toBeDefined();

    const beforeReports = computeReportStats(
      await getClassReports(page, mixedClassId!),
    );
    const beforeSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.mixedState,
    );
    expect(beforeSummary).toBeDefined();

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.mixedState);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247009");
    const rejectedRow = await expectSearchResultRow(page, "20247009");
    await expect(rejectedRow).toContainText("混合班学生丙");
    await expect(rejectedRow).toContainText(ExperimentReportSelectors.statusRejected);

    const reviewModal = await openReportReviewModal(rejectedRow);
    await expect(reviewModal.getByText("报告已驳回")).toBeVisible();
    await expect(
      reviewModal.getByText(/需等待学生开始重做并提交新的报告后/),
    ).toBeVisible();
    await expect(
      reviewModal.getByPlaceholder(ExperimentReportSelectors.reportScoreInput.placeholder),
    ).toHaveCount(0);
    await expect(
      reviewModal.getByRole(ExperimentReportSelectors.saveReviewBtn.role, {
        name: ExperimentReportSelectors.saveReviewBtn.name,
      }),
    ).toHaveCount(0);
    await reviewModal.getByRole("button", { name: /关\s*闭|关 闭|关闭/ }).click();

    const afterReports = computeReportStats(
      await getClassReports(page, mixedClassId!),
    );
    expect(afterReports.submitted).toBe(beforeReports.submitted);
    expect(afterReports.pendingReview).toBe(beforeReports.pendingReview);
    expect(afterReports.reviewed).toBe(beforeReports.reviewed);
    expect(afterReports.rejected).toBe(beforeReports.rejected);
    expect(afterReports.averageGrade).toBe(beforeReports.averageGrade);

    const afterSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.mixedState,
    );
    expect(afterSummary).toBeDefined();
    expect(afterSummary!.graded_count).toBe(beforeSummary!.graded_count);
    expect(afterSummary!.submitted_count).toBe(beforeSummary!.submitted_count);
    expect(afterSummary!.rejected_count).toBe(beforeSummary!.rejected_count);
    expect(afterSummary!.average_score).toBe(beforeSummary!.average_score);

    await expectStatisticNumber(page, "当前有效提交", afterReports.submitted);
    await expectStatisticNumber(page, "待评分", afterReports.pendingReview);
    if (afterReports.averageGrade !== null) {
      await expectStatisticNumber(page, "报告平均得分", afterReports.averageGrade);
    }
    const stillRejectedReportRow = await expectSearchResultRow(page, "20247009");
    await expect(stillRejectedReportRow).toContainText(ExperimentReportSelectors.statusRejected);
    await expect(stillRejectedReportRow).toContainText("报告缺少关键图表，请补充后重提。");

    await openGradeOverviewPage(page);
    await expectClassCardMatchesSummary(page, afterSummary!);

    const afterGradeRows = await getClassGradeRows(page, mixedClassId!);
    const rejectedGradeRow = afterGradeRows.find((row) => row.username === "20247009");
    expect(rejectedGradeRow).toBeDefined();
    expect(rejectedGradeRow!.report_status).toBe("rejected");

    const afterGradeStats = computeClassGradeStats(afterGradeRows);
    await openGradeOverviewClassDetail(page, CLASS_NAMES.mixedState);
    await expectStatisticNumber(page, GradeOverviewSelectors.gradedCountStat, afterGradeStats.graded);
    await expectStatisticNumber(page, GradeOverviewSelectors.averageScoreStat, afterGradeStats.avg);
    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247009");
    const rejectedOverviewRow = await expectSearchResultRow(page, "20247009");
    await expect(rejectedOverviewRow).toContainText("混合班学生丙");
    await expect(rejectedOverviewRow).toContainText("已驳回");
  });

  test("重做报告再次被驳回时同时展示当前原因与直接父级归档", async ({
    page,
  }) => {
    await loginAsTeacher(page);
    const managedClasses = await getManagedClassesByName(page);
    const mixedClassId = managedClasses.get(CLASS_NAMES.mixedState);
    expect(mixedClassId).toBeDefined();

    const currentReason = "第二轮报告仍需补充异常波动修正依据。";
    const parentReason = "上一轮要求补充误差分析后完整重做。";
    await page.route(
      `**/api/v1/classes/${mixedClassId}/reports`,
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          json: {
            data: [{
              user_id: 20990001,
              username: "20990001",
              full_name: "多轮重做学生",
              report_id: 2901,
              experiment_id: 8801,
              status: "rejected",
              retry_of_experiment_id: 7701,
              submitted_at: "2026-03-03T11:30:00Z",
              pdf_file_path: null,
              pdf_file_available: false,
              grade: null,
              feedback: currentReason,
              grader_name: "教师乙",
              rejected_report: {
                report_id: 1901,
                experiment_id: 7701,
                status: "rejected",
                feedback: parentReason,
                grader_name: "教师甲",
                submitted_at: "2026-03-02T11:30:00Z",
                pdf_file_path: "/uploads/reports/archived-parent.pdf",
                pdf_file_available: true,
              },
            }],
          },
        });
      },
    );

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.mixedState);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20990001");
    const twiceRejectedRow = await expectSearchResultRow(page, "20990001");
    await expect(twiceRejectedRow).toContainText(ExperimentReportSelectors.statusRejected);
    await expect(twiceRejectedRow).toContainText("含原驳回记录");
    await expect(twiceRejectedRow).toContainText(currentReason);
    await expect(twiceRejectedRow).not.toContainText(parentReason);

    const twiceRejectedModal = await openReportReviewModal(twiceRejectedRow);
    await expect(twiceRejectedModal.getByText("报告已驳回")).toBeVisible();
    await expect(twiceRejectedModal.getByText(currentReason)).toBeVisible();
    await expect(twiceRejectedModal.getByText("上一轮驳回要求（只读）")).toBeVisible();
    await expect(twiceRejectedModal.getByText(parentReason)).toBeVisible();
    await expect(
      twiceRejectedModal.getByRole("button", { name: "查看重做前原报告" }),
    ).toBeVisible();
    await expect(
      twiceRejectedModal.getByPlaceholder(ExperimentReportSelectors.reportScoreInput.placeholder),
    ).toHaveCount(0);
  });

  test("学生被驳回后创建全新实验重做并经教师评阅通过形成完整闭环", async ({
    browser,
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const mixedClassId = managedClasses.get(CLASS_NAMES.mixedState);
    expect(mixedClassId).toBeDefined();

    const beforeReports = computeReportStats(
      await getClassReports(page, mixedClassId!),
    );
    const beforeSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.mixedState,
    );
    expect(beforeSummary).toBeDefined();

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.mixedState);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247009");
    const initialRejectedRow = await expectSearchResultRow(page, "20247009");
    await expect(initialRejectedRow).toContainText("混合班学生丙");
    await expect(initialRejectedRow).toContainText(ExperimentReportSelectors.statusRejected);

    const retryLineage = await runRejectedStudentResubmissionFlow(
      browser,
      "20247009",
      LIVE_STUDENT.password,
      "混合班学生丙",
      async () => {
        const redoReports = await getClassReports(page, mixedClassId!);
        const redoReport = redoReports.find((row) => row.username === "20247009");
        expect(redoReport?.status).toBe("redo_in_progress");
        expect(redoReport?.experiment_id).toBeGreaterThan(0);

        // A new retry intentionally has no activity timestamps yet. Progress
        // must still select that newest attempt, rather than the completed
        // rejected parent whose last_activity_at is more recent.
        const redoProgressRows = await getClassProgress(page, mixedClassId!);
        const redoProgress = redoProgressRows.find((row) => row.username === "20247009");
        expect(redoProgress?.experiment_id).toBe(redoReport?.experiment_id);
        expect(redoProgress?.status).toBe("Not Started");
        expect(
          redoProgress?.steps.filter((step) => step.completed_at !== null),
        ).toHaveLength(0);

        const redoGradeRows = await getClassGradeRows(page, mixedClassId!);
        const redoGradeRow = redoGradeRows.find((row) => row.username === "20247009");
        expect(redoGradeRow?.report_status).toBe("redo_in_progress");
        expect(redoGradeRow?.final_score).toBeNull();

        await page.reload();
        await openExperimentReportsPage(page);
        await chooseClass(page, CLASS_NAMES.mixedState);
        await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247009");
        const redoRow = await expectSearchResultRow(page, "20247009");
        await expect(redoRow).toContainText(ExperimentReportSelectors.statusRedoInProgress);
        await expect(redoRow.getByRole("button", { name: "查看原报告" })).toBeVisible();

        const archivedReportModal = await openReportReviewModal(redoRow);
        await expect(archivedReportModal.getByText("学生正在完整重做")).toBeVisible();
        await expect(
          archivedReportModal.getByText("报告缺少关键图表，请补充后重提。"),
        ).toBeVisible();
        await expect(
          archivedReportModal.getByPlaceholder(ExperimentReportSelectors.reportScoreInput.placeholder),
        ).toHaveCount(0);
        await expect(
          archivedReportModal.locator('iframe[title="学生实验报告 PDF 预览"]'),
        ).toBeVisible();
        await archivedReportModal.getByRole("button", { name: /关\s*闭|关 闭|关闭/ }).click();
      },
    );

    const afterResubmitReports = computeReportStats(
      await getClassReports(page, mixedClassId!),
    );
    expect(afterResubmitReports.submitted).toBe(beforeReports.submitted + 1);
    expect(afterResubmitReports.pendingReview).toBe(beforeReports.pendingReview + 1);
    expect(afterResubmitReports.reviewed).toBe(beforeReports.reviewed);
    expect(afterResubmitReports.rejected).toBe(beforeReports.rejected - 1);

    const afterResubmitSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.mixedState,
    );
    expect(afterResubmitSummary).toBeDefined();
    expect(afterResubmitSummary!.graded_count).toBe(beforeSummary!.graded_count);
    expect(afterResubmitSummary!.submitted_count).toBe(beforeSummary!.submitted_count + 1);
    expect(afterResubmitSummary!.rejected_count).toBe(beforeSummary!.rejected_count - 1);

    const persistedRetryKnowledgeTest = getPersistedKnowledgeTest(
      retryLineage.retryExperimentId,
      "20247009",
    );
    expect(persistedRetryKnowledgeTest).not.toBeNull();
    const pendingGradeRows = await getClassGradeRows(page, mixedClassId!);
    const pendingRetryGradeRow = pendingGradeRows.find((row) => row.username === "20247009");
    expect(pendingRetryGradeRow?.report_status).toBe("submitted");
    expect(pendingRetryGradeRow?.knowledge_test).toBeNull();

    await page.reload();
    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.mixedState);
    await expectStatisticNumber(page, "当前有效提交", afterResubmitReports.submitted);
    await expectStatisticNumber(page, "待评分", afterResubmitReports.pendingReview);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247009");
    const pendingRow = await expectSearchResultRow(page, "20247009");
    await expect(pendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);
    await expect(pendingRow).toContainText("含原驳回记录");
    await expect(pendingRow).not.toContainText("报告缺少关键图表，请补充后重提。");

    const reviewModal = await openReportReviewModal(pendingRow);
    await expect(reviewModal.getByText("原驳回要求（只读）")).toBeVisible();
    await expect(
      reviewModal.getByText("报告缺少关键图表，请补充后重提。"),
    ).toBeVisible();
    await expect(
      reviewModal.getByRole("button", { name: "查看重做前原报告" }),
    ).toBeVisible();
    await fillReportReviewForm(reviewModal, {
      reportScore: "88",
      modelScore: "86",
      feedback: "E2E rejected student resubmission approved.",
    });
    await reviewModal
      .getByRole(ExperimentReportSelectors.saveReviewBtn.role, {
        name: ExperimentReportSelectors.saveReviewBtn.name,
      })
      .click();
    await expectSuccessMessage(page, "评阅结果保存成功");

    const finalReportRows = await getClassReports(page, mixedClassId!);
    const finalReports = computeReportStats(finalReportRows);
    const recoveredReport = finalReportRows.find((row) => row.username === "20247009");
    expect(recoveredReport).toMatchObject({
      experiment_id: retryLineage.retryExperimentId,
      retry_of_experiment_id: retryLineage.parentExperimentId,
      report_id: retryLineage.retryReportId,
      status: "graded",
      grade: 88,
      feedback: "E2E rejected student resubmission approved.",
      rejected_report: {
        experiment_id: retryLineage.parentExperimentId,
        report_id: retryLineage.parentReportId,
        status: "rejected",
        feedback: retryLineage.parentFeedback,
      },
    });
    expect(finalReports.submitted).toBe(beforeReports.submitted + 1);
    expect(finalReports.pendingReview).toBe(beforeReports.pendingReview);
    expect(finalReports.reviewed).toBe(beforeReports.reviewed + 1);
    expect(finalReports.rejected).toBe(beforeReports.rejected - 1);

    const finalSummary = (await getTeacherGradeSummaries(page)).find(
      (summary) => summary.class_name === CLASS_NAMES.mixedState,
    );
    expect(finalSummary).toBeDefined();
    expect(finalSummary!.graded_count).toBe(beforeSummary!.graded_count + 1);
    expect(finalSummary!.submitted_count).toBe(beforeSummary!.submitted_count);
    expect(finalSummary!.rejected_count).toBe(beforeSummary!.rejected_count - 1);

    await expectStatisticNumber(page, "当前有效提交", finalReports.submitted);
    await expectStatisticNumber(page, "待评分", finalReports.pendingReview);
    if (finalReports.averageGrade !== null) {
      await expectStatisticNumber(page, "报告平均得分", finalReports.averageGrade);
    }
    const gradedRow = await expectSearchResultRow(page, "20247009");
    await expect(gradedRow).toContainText(ExperimentReportSelectors.statusGraded);
    await expect(gradedRow).toContainText("含原驳回记录");
    await expect(gradedRow).toContainText("E2E rejected student resubmission approved.");

    const gradedReviewModal = await openReportReviewModal(gradedRow);
    await expect(gradedReviewModal.getByText("原驳回要求（只读）")).toBeVisible();
    await expect(
      gradedReviewModal.getByText("报告缺少关键图表，请补充后重提。"),
    ).toBeVisible();
    await expect(
      gradedReviewModal.getByRole("button", { name: "查看重做前原报告" }),
    ).toBeVisible();
    await gradedReviewModal.getByRole("button", { name: /取\s*消/ }).click();

    // Export the real generated files from the teacher UI. The CSV must have
    // exactly one row for the student and that row must point at the retry,
    // while the rejected parent's identity/state/feedback remains historical only.
    await page.getByRole(ExperimentReportSelectors.exportCsvBtn.role, {
      name: ExperimentReportSelectors.exportCsvBtn.name,
    }).click();
    await expectSuccessMessage(page, "导出成功");
    const reportCsvLink = page.getByRole(ExperimentReportSelectors.downloadCsvLink.role, {
      name: ExperimentReportSelectors.downloadCsvLink.name,
    });
    await expect(reportCsvLink).toBeVisible();
    const reportCsvBytes = await readBlobBytes(page, reportCsvLink);
    expect(reportCsvBytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
    const reportCsv = uniqueCsvRowByUsername(
      parseCsv(reportCsvBytes.toString("utf8")),
      "20247009",
    );
    expect(reportCsv.value("实验ID")).toBe(String(retryLineage.retryExperimentId));
    expect(reportCsv.value("实验ID")).not.toBe(String(retryLineage.parentExperimentId));
    expect(reportCsv.value("报告ID")).toBe(String(retryLineage.retryReportId));
    expect(reportCsv.value("报告ID")).not.toBe(String(retryLineage.parentReportId));
    expect(reportCsv.value("报告状态")).toBe("已评分");
    expect(reportCsv.value("报告得分")).toBe("88.00");
    expect(reportCsv.value("评语")).toBe("E2E rejected student resubmission approved.");
    expect(reportCsv.row).not.toContain("已驳回");
    expect(reportCsv.row).not.toContain(retryLineage.parentFeedback);

    await page.getByRole(ExperimentReportSelectors.exportAllBtn.role, {
      name: ExperimentReportSelectors.exportAllBtn.name,
    }).click();
    await expectSuccessMessage(page, "报告文件导出成功");
    const reportArchiveLink = page.getByRole(ExperimentReportSelectors.downloadReportLink.role, {
      name: ExperimentReportSelectors.downloadReportLink.name,
    });
    await expect(reportArchiveLink).toBeVisible();
    const reportArchiveBytes = await readBlobBytes(page, reportArchiveLink);
    expect(reportArchiveBytes.subarray(0, 4).toString("binary")).toBe("PK\u0003\u0004");
    const reportArchiveEntries = await listZipEntries(reportArchiveBytes);
    const archivePrefix = "20247009_student_20247009_experiment_";
    const retryArchiveName = `${archivePrefix}${retryLineage.retryExperimentId}.pdf`;
    const rejectedArchiveName = `${archivePrefix}${retryLineage.parentExperimentId}.pdf`;
    expect(
      reportArchiveEntries.filter((entry) => entry.startsWith(archivePrefix)),
    ).toEqual([retryArchiveName]);
    expect(reportArchiveEntries).not.toContain(rejectedArchiveName);
    const retryPdfBytes = await readZipEntry(reportArchiveBytes, retryArchiveName);
    expect(retryPdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    await openGradeOverviewPage(page);
    await expectClassCardMatchesSummary(page, finalSummary!);

    const finalGradeRows = await getClassGradeRows(page, mixedClassId!);
    const recoveredGradeRow = finalGradeRows.find((row) => row.username === "20247009");
    expect(recoveredGradeRow).toBeDefined();
    expect(recoveredGradeRow!.report_status).toBe("graded");
    expect(recoveredGradeRow!.knowledge_test).toBe(persistedRetryKnowledgeTest);
    expect(recoveredGradeRow!.final_score).not.toBeNull();

    const finalGradeStats = computeClassGradeStats(finalGradeRows);
    await openGradeOverviewClassDetail(page, CLASS_NAMES.mixedState);
    await expectStatisticNumber(page, GradeOverviewSelectors.gradedCountStat, finalGradeStats.graded);
    await expectStatisticNumber(page, GradeOverviewSelectors.averageScoreStat, finalGradeStats.avg);
    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247009");
    const recoveredOverviewRow = await expectSearchResultRow(page, "20247009");
    await expect(recoveredOverviewRow).toContainText("混合班学生丙");
    await expect(recoveredOverviewRow).toContainText("已评分");
    await expect(recoveredOverviewRow).toContainText(recoveredGradeRow!.final_score!.toFixed(2));

    await page.getByRole(GradeOverviewSelectors.exportBtn.role, {
      name: GradeOverviewSelectors.exportBtn.name,
    }).click();
    const gradeExportAlert = page
      .locator(CommonSelectors.alertMessage)
      .filter({ hasText: "导出成功" })
      .last();
    await expect(gradeExportAlert).toBeVisible();
    const gradeCsvLink = gradeExportAlert.getByRole("link").first();
    await expect(gradeCsvLink).toBeVisible();
    const gradeCsvBytes = await readBlobBytes(page, gradeCsvLink);
    expect(gradeCsvBytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
    const gradeCsv = uniqueCsvRowByUsername(
      parseCsv(gradeCsvBytes.toString("utf8")),
      "20247009",
    );
    expect(gradeCsv.value("实验ID")).toBe(String(retryLineage.retryExperimentId));
    expect(gradeCsv.value("实验ID")).not.toBe(String(retryLineage.parentExperimentId));
    expect(gradeCsv.value("报告状态")).toBe("已评分");
    expect(gradeCsv.value("报告评语")).toBe("E2E rejected student resubmission approved.");
    expect(gradeCsv.value("知识点测试")).toBe(persistedRetryKnowledgeTest!.toFixed(2));
    expect(gradeCsv.value("模型选择")).toBe("86.00");
    expect(gradeCsv.value("模型选择")).not.toBe("75.00");
    expect(gradeCsv.value("实验报告")).toBe("88.00");
    expect(gradeCsv.value("实验报告")).not.toBe("0.00");
    expect(gradeCsv.value("最终得分")).toBe(recoveredGradeRow!.final_score!.toFixed(2));
    expect(gradeCsv.row).not.toContain("已驳回");
    expect(gradeCsv.row).not.toContain(retryLineage.parentFeedback);
  });

  test("学生完成全新重做并评阅通过后混合班趋势图与分布图同步更新", async ({
    browser,
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const mixedClassId = managedClasses.get(CLASS_NAMES.mixedState);
    expect(mixedClassId).toBeDefined();

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.mixedState);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247017");
    const initialRejectedRow = await expectSearchResultRow(page, "20247017");
    await expect(initialRejectedRow).toContainText("混合班学生己");
    await expect(initialRejectedRow).toContainText(ExperimentReportSelectors.statusRejected);

    await runRejectedStudentResubmissionFlow(
      browser,
      "20247017",
      LIVE_STUDENT.password,
      "混合班学生己",
    );

    await page.reload();
    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.mixedState);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, "20247017");
    const pendingRow = await expectSearchResultRow(page, "20247017");
    await expect(pendingRow).toContainText(ExperimentReportSelectors.statusSubmitted);

    const reviewModal = await openReportReviewModal(pendingRow);
    await fillReportReviewForm(reviewModal, {
      reportScore: "84",
      modelScore: "82",
      feedback: "E2E rejected student resubmission chart refresh.",
    });
    await reviewModal
      .getByRole(ExperimentReportSelectors.saveReviewBtn.role, {
        name: ExperimentReportSelectors.saveReviewBtn.name,
      })
      .click();
    await expectSuccessMessage(page, "评阅结果保存成功");

    const gradeRows = await getClassGradeRows(page, mixedClassId!);
    const recoveredGradeRow = gradeRows.find((row) => row.username === "20247017");
    expect(recoveredGradeRow).toBeDefined();
    expect(recoveredGradeRow!.report_status).toBe("graded");
    expect(recoveredGradeRow!.final_score).not.toBeNull();

    const expectedTrendScores = [...gradeRows]
      .filter(
        (row): row is GradeSummaryRow & { final_score: number } =>
          row.report_status === "graded" && row.final_score !== null,
      )
      .map((row) => Number(row.final_score))
      .sort((left, right) => right - left);
    const expectedHistogramBinCount = computeHistogramNonEmptyBinCount(gradeRows);

    await openGradeOverviewPage(page);
    await openGradeOverviewClassDetail(page, CLASS_NAMES.mixedState);

    await searchStudents(page, GradeOverviewSelectors.searchInput.placeholder, "20247017");
    const recoveredOverviewRow = await expectSearchResultRow(page, "20247017");
    await expect(recoveredOverviewRow).toContainText("混合班学生己");
    await expect(recoveredOverviewRow).toContainText("已评分");
    await expect(recoveredOverviewRow).toContainText(
      recoveredGradeRow!.final_score!.toFixed(2),
    );

    const renderedTrendTooltips: string[] = [];
    const trendDots = getChartWrapper(page, 0).locator(".recharts-line .recharts-dot");
    const trendCount = await trendDots.count();
    expect(trendCount).toBe(expectedTrendScores.length);
    expect(trendCount).toBeGreaterThanOrEqual(3);

    for (let index = 0; index < trendCount; index += 1) {
      await hoverLocatorCenter(page, trendDots.nth(index));
      await page.waitForTimeout(150);
      renderedTrendTooltips.push(await readChartTooltipText(page, 0));
    }

    expect(renderedTrendTooltips).toEqual(
      expectedTrendScores.map(
        (score, index) => `排名 ${index + 1}总分 : ${score.toFixed(2)}`.replace(/\s+/g, " ").trim(),
      ),
    );

    const histogramBars = getChartWrapper(page, 1).locator(".recharts-bar-rectangle");
    let nonEmptyHistogramBars = 0;
    for (let index = 0; index < (await histogramBars.count()); index += 1) {
      const box = await histogramBars.nth(index).boundingBox();
      if (box && box.width > 0 && box.height > 0) {
        nonEmptyHistogramBars += 1;
      }
    }
    expect(nonEmptyHistogramBars).toBe(expectedHistogramBinCount);

  });

  test("学生端真实提交后教师端多班级统计与表格同步更新", async ({
    browser,
    page,
  }) => {
    await loginAsTeacher(page);

    const managedClasses = await getManagedClassesByName(page);
    const linkedClassId = managedClasses.get(CLASS_NAMES.linkedFlow);
    expect(linkedClassId).toBeDefined();

    const beforeSummaries = await getTeacherGradeSummaries(page);
    const beforeSummary = beforeSummaries.find(
      (summary) => summary.class_name === CLASS_NAMES.linkedFlow,
    );
    expect(beforeSummary).toBeDefined();

    const beforeReports = computeReportStats(
      await getClassReports(page, linkedClassId!),
    );
    const beforeProgress = computeProgressStats(
      await getClassProgress(page, linkedClassId!),
    );

    await runLinkedStudentFullFlow(browser);

    const afterSummaries = await getTeacherGradeSummaries(page);
    const afterSummary = afterSummaries.find(
      (summary) => summary.class_name === CLASS_NAMES.linkedFlow,
    );
    expect(afterSummary).toBeDefined();
    expect(afterSummary!.submitted_count).toBe(beforeSummary!.submitted_count + 1);
    expect(afterSummary!.not_submitted_count).toBe(
      beforeSummary!.not_submitted_count - 1,
    );
    expect(afterSummary!.graded_count).toBe(beforeSummary!.graded_count);

    const afterReports = computeReportStats(
      await getClassReports(page, linkedClassId!),
    );
    expect(afterReports.submitted).toBe(beforeReports.submitted + 1);
    expect(afterReports.pendingReview).toBe(beforeReports.pendingReview + 1);
    expect(afterReports.reviewed).toBe(beforeReports.reviewed);

    const afterProgress = computeProgressStats(
      await getClassProgress(page, linkedClassId!),
    );
    expect(afterProgress.completed).toBe(beforeProgress.completed + 1);
    expect(afterProgress.notStarted).toBe(beforeProgress.notStarted - 1);
    expect(afterProgress.inProgress).toBe(beforeProgress.inProgress);

    await openGradeOverviewPage(page);
    await expectClassCardMatchesSummary(page, afterSummary!);

    await openExperimentReportsPage(page);
    await chooseClass(page, CLASS_NAMES.linkedFlow);
    await expectStatisticNumber(page, "当前有效提交", afterReports.submitted);
    await searchStudents(page, ExperimentReportSelectors.searchInput.placeholder, LIVE_STUDENT.username);
    const submittedRow = await expectSearchResultRow(page, LIVE_STUDENT.username);
    await expect(submittedRow).toContainText(LIVE_STUDENT.fullName);
    await expect(submittedRow).toContainText(ExperimentReportSelectors.statusSubmitted);

    await openExperimentProgressPage(page);
    await chooseClass(page, CLASS_NAMES.linkedFlow);
    await expectStatisticNumber(page, ExperimentProgressSelectors.completedStat, afterProgress.completed);
    await searchStudents(page, ExperimentProgressSelectors.searchInput.placeholder, LIVE_STUDENT.username);
    const liveProgressRow = await expectSearchResultRow(page, LIVE_STUDENT.username);
    await expect(liveProgressRow).toContainText("已完成");
  });
});
