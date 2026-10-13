import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  CommonSelectors,
  ExperimentLogSelectors,
  ExperimentProgressSelectors,
  ExperimentReportSelectors,
  GradeOverviewSelectors,
  TEST_DATA,
  getStatisticValue,
  loginAsTeacherAccount,
  openExperimentLogsPage,
  openExperimentProgressPage,
  openExperimentReportsPage,
  openGradeOverviewClassDetail,
  openGradeOverviewPage,
  selectTopFilterOption,
  tableRowByText,
} from "../helpers";
import {
  runE2EDatabaseStatements,
  type E2EDatabaseStatement,
} from "../helpers/database-oracle";

const EXP_FLOW_FIELDS = [
  "exp_flow_demand_data_preparation",
  "exp_flow_demand_descriptive_stats",
  "exp_flow_demand_model_selection",
  "exp_flow_demand_generate_results",
  "exp_flow_production_inventory_calc",
  "exp_flow_production_service_level",
  "exp_flow_production_variable_calc",
  "exp_flow_production_plan_creation",
  "exp_flow_report_submission",
] as const;

type ExpFlowField = (typeof EXP_FLOW_FIELDS)[number];
type NullableDatabaseValue = string | number | null;

interface StudentRow extends Record<string, unknown> {
  user_id: number;
  username: string;
  full_name: string;
}

interface ExperimentStatusRow extends Record<string, unknown> {
  student_id: number;
  experiment_id: number;
  retry_of_experiment_id: number | null;
  status: string;
  highest_completed_step: NullableDatabaseValue;
  total_active_duration_seconds: NullableDatabaseValue;
  start_time: string | null;
  last_activity_at: string | null;
  completion_time: string | null;
}

interface ReportRow extends Record<string, unknown> {
  report_id: number | null;
  student_id: number;
  experiment_id: number;
  status: "submitted" | "graded" | "rejected" | "redo_in_progress";
  submitted_at: string | null;
  submitted_at_epoch: number | string | null;
  grade: NullableDatabaseValue;
  feedback: string | null;
  grader_name: string | null;
}

interface GradeRow extends Record<ExpFlowField, NullableDatabaseValue>, Record<string, unknown> {
  student_id: number;
  experiment_id: number;
  knowledge_test: NullableDatabaseValue;
  model_quality: NullableDatabaseValue;
  report_quality: NullableDatabaseValue;
}

interface WeightRow extends Record<ExpFlowField, NullableDatabaseValue>, Record<string, unknown> {
  exp_flow_weight: NullableDatabaseValue;
  knowledge_test_weight: NullableDatabaseValue;
  model_quality_weight: NullableDatabaseValue;
  report_quality_weight: NullableDatabaseValue;
}

interface GradeTruth {
  student: StudentRow;
  experimentId: number | null;
  report: ReportRow | null;
  grade: GradeRow | null;
  expFlowScore: number | null;
  finalScore: number | null;
  flowScores: Record<ExpFlowField, number | null>;
}

interface ClassDatabaseTruth {
  students: StudentRow[];
  statuses: ExperimentStatusRow[];
  reports: ReportRow[];
  weights: WeightRow;
  latestStatusByStudent: Map<number, ExperimentStatusRow>;
  latestProgressByStudent: Map<number, ExperimentStatusRow>;
  gradeSummaries: GradeTruth[];
}

const CLASS_STATEMENTS: E2EDatabaseStatement[] = [
  {
    sql: `SELECT u.user_id, u.username, u.full_name
            FROM enrollments e
            JOIN users u ON u.user_id = e.student_id
           WHERE e.class_id = ?
           ORDER BY u.username ASC`,
    params: [TEST_DATA.teacherClassId],
  },
  {
    sql: `SELECT es.student_id, es.experiment_id, es.retry_of_experiment_id, es.status,
                 es.highest_completed_step, es.total_active_duration_seconds,
                 es.start_time, es.last_activity_at, es.completion_time
            FROM experiment_status es
            JOIN enrollments e ON e.student_id = es.student_id
           WHERE e.class_id = ?
           ORDER BY es.student_id ASC, es.experiment_id ASC`,
    params: [TEST_DATA.teacherClassId],
  },
  {
    sql: `SELECT er.report_id, er.student_id, er.experiment_id, er.status,
                 er.submitted_at,
                 UNIX_TIMESTAMP(er.submitted_at) AS submitted_at_epoch,
                 er.grade, er.feedback,
                 grader.full_name AS grader_name
            FROM experiment_reports er
            JOIN enrollments e ON e.student_id = er.student_id
       LEFT JOIN users grader ON grader.user_id = er.graded_by
           WHERE e.class_id = ?
           ORDER BY er.student_id ASC, er.experiment_id ASC`,
    params: [TEST_DATA.teacherClassId],
  },
  {
    sql: `SELECT eg.student_id, eg.experiment_id,
                 eg.exp_flow_demand_data_preparation,
                 eg.exp_flow_demand_descriptive_stats,
                 eg.exp_flow_demand_model_selection,
                 eg.exp_flow_demand_generate_results,
                 eg.exp_flow_production_inventory_calc,
                 eg.exp_flow_production_service_level,
                 eg.exp_flow_production_variable_calc,
                 eg.exp_flow_production_plan_creation,
                 eg.exp_flow_report_submission,
                 eg.knowledge_test, eg.model_quality, eg.report_quality
            FROM experiment_grade eg
            JOIN enrollments e ON e.student_id = eg.student_id
           WHERE e.class_id = ?
           ORDER BY eg.student_id ASC, eg.experiment_id ASC`,
    params: [TEST_DATA.teacherClassId],
  },
  {
    sql: `SELECT * FROM grade_weights WHERE class_id = ? LIMIT 1`,
    params: [TEST_DATA.teacherClassId],
  },
];

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function roundScore(value: number): number {
  return Number(value.toFixed(2));
}

function rowKey(studentId: number, experimentId: number): string {
  return `${studentId}:${experimentId}`;
}

function latestByExperimentId(rows: ExperimentStatusRow[]): Map<number, ExperimentStatusRow> {
  const latestRows = new Map<number, ExperimentStatusRow>();
  for (const row of rows) {
    const current = latestRows.get(row.student_id);
    if (!current || row.experiment_id > current.experiment_id) {
      latestRows.set(row.student_id, row);
    }
  }
  return latestRows;
}

function activityTimestamp(row: ExperimentStatusRow): number {
  const value = row.last_activity_at ?? row.completion_time ?? row.start_time;
  if (!value) return Number.NEGATIVE_INFINITY;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
}

function latestByActivity(rows: ExperimentStatusRow[]): Map<number, ExperimentStatusRow> {
  const latestRows = new Map<number, ExperimentStatusRow>();
  for (const row of rows) {
    const current = latestRows.get(row.student_id);
    if (
      !current
      || activityTimestamp(row) > activityTimestamp(current)
      || (
        activityTimestamp(row) === activityTimestamp(current)
        && row.experiment_id > current.experiment_id
      )
    ) {
      latestRows.set(row.student_id, row);
    }
  }
  return latestRows;
}

function calculateGradeTruth(
  student: StudentRow,
  latestStatus: ExperimentStatusRow | undefined,
  grade: GradeRow | undefined,
  report: ReportRow | undefined,
  weights: WeightRow,
): GradeTruth {
  const hasExperiment = Boolean(latestStatus);
  const flowScores = Object.fromEntries(
    EXP_FLOW_FIELDS.map((field) => [field, hasExperiment ? numberOrNull(grade?.[field]) : null]),
  ) as Record<ExpFlowField, number | null>;
  const weightedFlowParts = EXP_FLOW_FIELDS.map((field) => {
    const score = flowScores[field];
    const weight = numberOrNull(weights[field]) ?? 0;
    return score === null ? null : score * weight / 100;
  });
  const expFlowScore = hasExperiment && weightedFlowParts.some((value) => value !== null)
    ? weightedFlowParts.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;

  const finalInputs = [
    [expFlowScore, numberOrNull(weights.exp_flow_weight) ?? 0],
    [numberOrNull(grade?.knowledge_test), numberOrNull(weights.knowledge_test_weight) ?? 0],
    [numberOrNull(grade?.model_quality), numberOrNull(weights.model_quality_weight) ?? 0],
    [report?.status === "graded" ? numberOrNull(grade?.report_quality) : null, numberOrNull(weights.report_quality_weight) ?? 0],
  ] as const;
  const weightedFinalParts = finalInputs.map(([score, weight]) =>
    score === null ? null : score * weight / 100,
  );
  const calculatedFinalScore = hasExperiment && weightedFinalParts.some((value) => value !== null)
    ? weightedFinalParts.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;

  return {
    student,
    experimentId: latestStatus?.experiment_id ?? null,
    report: report ?? null,
    grade: grade ?? null,
    expFlowScore: expFlowScore === null ? null : roundScore(expFlowScore),
    finalScore: report?.status === "graded" && calculatedFinalScore !== null
      ? roundScore(calculatedFinalScore)
      : null,
    flowScores,
  };
}

function loadClassDatabaseTruth(): ClassDatabaseTruth {
  const [students, statuses, reports, grades, weightRows] = runE2EDatabaseStatements<[
    StudentRow[],
    ExperimentStatusRow[],
    ReportRow[],
    GradeRow[],
    WeightRow[],
  ]>(CLASS_STATEMENTS);
  const weights = weightRows[0];
  if (!weights) throw new Error(`Missing grade weights for class ${TEST_DATA.teacherClassId}`);

  const latestStatusByStudent = latestByExperimentId(statuses);
  const latestProgressByStudent = latestByActivity(statuses);
  const reportsByExperiment = new Map(
    reports.map((report) => [rowKey(report.student_id, report.experiment_id), report]),
  );
  const gradesByExperiment = new Map(
    grades.map((grade) => [rowKey(grade.student_id, grade.experiment_id), grade]),
  );
  const gradeSummaries = students.map((student) => {
    const latestStatus = latestStatusByStudent.get(student.user_id);
    const key = latestStatus ? rowKey(student.user_id, latestStatus.experiment_id) : null;
    const directReport = key ? reportsByExperiment.get(key) : undefined;
    const parentReport = latestStatus?.retry_of_experiment_id
      ? reportsByExperiment.get(rowKey(student.user_id, latestStatus.retry_of_experiment_id))
      : undefined;
    const projectedReport = directReport ?? (
      latestStatus && parentReport?.status === "rejected"
        ? {
            ...parentReport,
            report_id: null,
            experiment_id: latestStatus.experiment_id,
            status: "redo_in_progress" as const,
            submitted_at: null,
            submitted_at_epoch: null,
            grade: null,
          }
        : undefined
    );
    return calculateGradeTruth(
      student,
      latestStatus,
      key ? gradesByExperiment.get(key) : undefined,
      projectedReport,
      weights,
    );
  });

  return {
    students,
    statuses,
    reports,
    weights,
    latestStatusByStudent,
    latestProgressByStudent,
    gradeSummaries,
  };
}

async function statistic(page: Page, title: string): Promise<Locator> {
  const locator = page
    .locator(CommonSelectors.statistic)
    .filter({ has: page.locator(CommonSelectors.statisticTitle, { hasText: title }) })
    .first();
  await expect(locator).toBeVisible();
  return locator;
}

function formatNumeric(value: unknown): string {
  const numericValue = numberOrNull(value);
  return numericValue === null ? "" : numericValue.toFixed(2);
}

function expectedDurationText(value: number): string {
  const totalSeconds = Math.round(value);
  if (totalSeconds <= 0) return "—";

  const hours = Math.trunc(totalSeconds / 3600);
  const minutes = Math.trunc((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return minutes > 0 ? `${hours}小时${minutes}分钟` : `${hours}小时`;
  if (minutes > 0) return seconds > 0 ? `${minutes}分钟${seconds}秒` : `${minutes}分钟`;
  return `${seconds}秒`;
}

function reportStatusLabel(status: ReportRow["status"] | null): string {
  if (status === "submitted") return "待评分";
  if (status === "graded") return "已评分";
  if (status === "rejected") return "已驳回";
  if (status === "redo_in_progress") return "重做中";
  return "未提交";
}

const FORMULA_PREFIX = /^(?:[\t\r\n\u0000]|\s*[=+\-@＝＋－＠])/u;

function expectedSpreadsheetText(value: string | null | undefined): string {
  const text = value ?? "";
  return FORMULA_PREFIX.test(text) ? `\t${text}` : text;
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

function csvRowByUsername(rows: string[][], username: string): string[] {
  const row = rows.find((candidate) => candidate[0] === username);
  if (!row) throw new Error(`Cannot find CSV row for ${username}`);
  return row;
}

function expectedReportCsvRow(gradeTruth: GradeTruth): string[] {
  const report = gradeTruth.report;
  return [
    expectedSpreadsheetText(gradeTruth.student.username),
    expectedSpreadsheetText(gradeTruth.student.full_name),
    gradeTruth.experimentId === null ? "" : String(gradeTruth.experimentId),
    report?.report_id === null || report?.report_id === undefined ? "" : String(report.report_id),
    reportStatusLabel(report?.status ?? null),
    report?.submitted_at_epoch == null ? "" : new Date(Number(report.submitted_at_epoch) * 1000).toISOString(),
    report?.status === "graded" ? formatNumeric(report.grade) : "",
    expectedSpreadsheetText(report?.grader_name),
    expectedSpreadsheetText(report?.feedback),
  ];
}

function expectedGradeCsvRow(gradeTruth: GradeTruth): string[] {
  const reportStatus = gradeTruth.report?.status ?? null;
  const isGraded = reportStatus === "graded";
  const visibleWhenGraded = (value: string) => isGraded ? value : "";

  return [
    expectedSpreadsheetText(gradeTruth.student.username),
    expectedSpreadsheetText(gradeTruth.student.full_name),
    gradeTruth.experimentId === null ? "" : String(gradeTruth.experimentId),
    ...EXP_FLOW_FIELDS.map((field) =>
      visibleWhenGraded(formatNumeric(gradeTruth.flowScores[field])),
    ),
    visibleWhenGraded(formatNumeric(gradeTruth.expFlowScore)),
    visibleWhenGraded(formatNumeric(gradeTruth.grade?.knowledge_test)),
    visibleWhenGraded(formatNumeric(gradeTruth.grade?.model_quality)),
    isGraded ? formatNumeric(gradeTruth.grade?.report_quality) : "",
    reportStatusLabel(reportStatus),
    expectedSpreadsheetText(gradeTruth.report?.feedback),
    isGraded ? formatNumeric(gradeTruth.finalScore) : "",
  ];
}

test.describe("@teacher @table-integrity 教师端统计与表格正确性专项", () => {
  test("数据库真值工具完整返回超过 stdout 管道缓冲区的结果", () => {
    const payloadSize = 128 * 1024;
    const [rows] = runE2EDatabaseStatements<[{ payload: string }[]]>([
      { sql: "SELECT REPEAT('x', ?) AS payload", params: [payloadSize] },
    ]);

    expect(rows[0]?.payload).toHaveLength(payloadSize);
  });

  test("进度、日志、报告和成绩统计均与数据库原始记录一致", async ({ page }) => {
    const truth = loadClassDatabaseTruth();
    const progressRows = [...truth.latestProgressByStudent.values()];
    const completedCount = progressRows.filter((row) => row.status === "Completed").length;
    const inProgressCount = progressRows.filter((row) => row.status === "In Progress").length;
    const completionPercentages = truth.students.map((student) => {
      const rawStep = numberOrNull(truth.latestProgressByStudent.get(student.user_id)?.highest_completed_step) ?? 0;
      const completedSteps = Math.min(Math.max(Math.floor(rawStep), 0), 7);
      return Math.round(completedSteps / 7 * 100);
    });
    const averageCompletion = truth.students.length > 0
      ? Math.round(completionPercentages.reduce((sum, value) => sum + value, 0) / truth.students.length)
      : 0;

    const totalDuration = truth.statuses.reduce(
      (sum, row) => sum + (numberOrNull(row.total_active_duration_seconds) ?? 0),
      0,
    );
    const averageDuration = truth.statuses.length > 0
      ? Math.round(totalDuration / truth.statuses.length)
      : 0;

    const latestReports = truth.gradeSummaries.map((summary) => summary.report);
    const submittedReports = latestReports.filter((report) =>
      report && ["submitted", "graded"].includes(report.status),
    );
    const pendingReports = latestReports.filter((report) => report?.status === "submitted");
    const retryRequiredReports = latestReports.filter((report) =>
      report?.status === "rejected" || report?.status === "redo_in_progress",
    );
    const gradedReportScores = latestReports
      .filter((report) => report?.status === "graded" && numberOrNull(report.grade) !== null)
      .map((report) => numberOrNull(report!.grade)!);
    const averageReportScore = gradedReportScores.length > 0
      ? Number((gradedReportScores.reduce((sum, value) => sum + value, 0) / gradedReportScores.length).toFixed(1))
      : 0;

    const officialGrades = truth.gradeSummaries.filter((summary) => summary.finalScore !== null);
    const finalScores = officialGrades.map((summary) => summary.finalScore!);
    const averageFinalScore = finalScores.length > 0
      ? Number((finalScores.reduce((sum, value) => sum + value, 0) / finalScores.length).toFixed(1))
      : 0;

    await loginAsTeacherAccount(page);

    await openExperimentProgressPage(page);
    await selectTopFilterOption(page, TEST_DATA.teacherClassName);
    await expect(page.getByText(`共 ${truth.students.length} 名学生`).last()).toBeVisible();
    expect(await getStatisticValue(page, ExperimentProgressSelectors.totalStudentsStat)).toBe(truth.students.length);
    expect(await getStatisticValue(page, ExperimentProgressSelectors.completedStat)).toBe(completedCount);
    expect(await getStatisticValue(page, ExperimentProgressSelectors.inProgressStat)).toBe(inProgressCount);
    expect(await getStatisticValue(page, ExperimentProgressSelectors.notStartedStat)).toBe(
      truth.students.length - completedCount - inProgressCount,
    );
    expect(await getStatisticValue(page, ExperimentProgressSelectors.avgCompletionStat)).toBe(averageCompletion);

    await openExperimentLogsPage(page);
    await selectTopFilterOption(page, TEST_DATA.teacherClassName);
    await expect(page.getByText(`共 ${truth.students.length} 名学生`).last()).toBeVisible();
    expect(await getStatisticValue(page, ExperimentLogSelectors.totalStudentsStat)).toBe(truth.students.length);
    expect(await getStatisticValue(page, ExperimentLogSelectors.totalExperimentsStat)).toBe(truth.statuses.length);
    await expect((await statistic(page, ExperimentLogSelectors.totalDurationStat)).locator(CommonSelectors.statisticValue)).toHaveText(
      expectedDurationText(totalDuration),
    );
    await expect((await statistic(page, ExperimentLogSelectors.avgDurationStat)).locator(CommonSelectors.statisticValue)).toHaveText(
      expectedDurationText(averageDuration),
    );

    await openExperimentReportsPage(page);
    await selectTopFilterOption(page, TEST_DATA.teacherClassName);
    await expect(page.getByText(`共 ${truth.students.length} 份报告`).last()).toBeVisible();
    expect(await getStatisticValue(page, "学生总数")).toBe(truth.students.length);
    expect(await getStatisticValue(page, "当前有效提交")).toBe(submittedReports.length);
    expect(await getStatisticValue(page, "待评分")).toBe(pendingReports.length);
    if (gradedReportScores.length > 0) {
      expect(await getStatisticValue(page, "报告平均得分")).toBe(averageReportScore);
    } else {
      await expect((await statistic(page, "报告平均得分")).locator(CommonSelectors.statisticValue))
        .toHaveText("—");
    }
    if (retryRequiredReports.length > 0) {
      await expect(await statistic(page, "当前有效提交")).toContainText(
        `另有 ${retryRequiredReports.length} 人待重做或重做中`,
      );
    }

    await openGradeOverviewPage(page);
    await openGradeOverviewClassDetail(page, TEST_DATA.teacherClassName);
    await expect(page.getByText(`共 ${truth.students.length} 名学生`).last()).toBeVisible();
    expect(await getStatisticValue(page, GradeOverviewSelectors.totalStudentsStat)).toBe(truth.students.length);
    expect(await getStatisticValue(page, GradeOverviewSelectors.gradedCountStat)).toBe(officialGrades.length);
    if (finalScores.length > 0) {
      expect(await getStatisticValue(page, GradeOverviewSelectors.averageScoreStat)).toBe(averageFinalScore);
      expect(await getStatisticValue(page, GradeOverviewSelectors.maxScoreStat)).toBe(
        Number(Math.max(...finalScores).toFixed(1)),
      );
      expect(await getStatisticValue(page, GradeOverviewSelectors.minScoreStat)).toBe(
        Number(Math.min(...finalScores).toFixed(1)),
      );
    } else {
      for (const title of [
        GradeOverviewSelectors.averageScoreStat,
        GradeOverviewSelectors.maxScoreStat,
        GradeOverviewSelectors.minScoreStat,
      ]) {
        await expect((await statistic(page, title)).locator(CommonSelectors.statisticValue))
          .toHaveText("—");
      }
    }
  });

  test("成绩表筛选分页、正式分数展示和展开操作保持一致", async ({ page }) => {
    const truth = loadClassDatabaseTruth();
    const rejected = truth.gradeSummaries.find((summary) => summary.report?.status === "rejected");
    const unexpandable = truth.gradeSummaries.find((summary) =>
      summary.report === null && summary.finalScore === null,
    );
    const graded = truth.gradeSummaries.find((summary) =>
      summary.report?.status === "graded" && summary.finalScore !== null,
    );
    expect(rejected, "a rejected grade fixture").toBeDefined();
    expect(unexpandable, "an unsubmitted/unscored grade fixture").toBeDefined();
    expect(graded, "a graded fixture").toBeDefined();

    await loginAsTeacherAccount(page);
    await openGradeOverviewPage(page);
    await openGradeOverviewClassDetail(page, TEST_DATA.teacherClassName);
    const searchInput = page.getByPlaceholder(GradeOverviewSelectors.searchInput.placeholder);

    await searchInput.fill(rejected!.student.username);
    const rejectedRow = tableRowByText(page, rejected!.student.username);
    await expect(rejectedRow).toBeVisible();
    const rejectedCells = rejectedRow.locator(":scope > td");
    for (const cellIndex of [2, 3, 4, 5, 6]) {
      await expect(rejectedCells.nth(cellIndex)).toHaveText("—");
    }
    await expect(rejectedCells.nth(7)).toContainText("已驳回");

    await rejectedRow.getByRole("button", { name: "详情" }).click();
    const rejectedExpandedRow = rejectedRow.locator(
      "xpath=following-sibling::tr[contains(@class, 'ant-table-expanded-row')][1]",
    );
    await expect(rejectedExpandedRow).toBeVisible();
    await expect(rejectedExpandedRow.getByText("最终得分构成", { exact: true })).toBeVisible();
    const rejectedBreakdownRows = rejectedExpandedRow.locator(".ant-table-wrapper").first().locator("tbody > tr");
    for (let rowIndex = 0; rowIndex < await rejectedBreakdownRows.count(); rowIndex += 1) {
      const values = await rejectedBreakdownRows.nth(rowIndex).locator(":scope > td").allInnerTexts();
      expect(values.slice(1)).toEqual(["—", "—", "—"]);
    }

    await searchInput.fill(graded!.student.username);
    const gradedRow = tableRowByText(page, graded!.student.username);
    await expect(gradedRow).toBeVisible();
    const gradedCells = gradedRow.locator(":scope > td");
    await expect(gradedCells.nth(2)).toHaveText(graded!.expFlowScore!.toFixed(2));
    await expect(gradedCells.nth(3)).toHaveText(numberOrNull(graded!.grade?.model_quality)!.toFixed(2));
    await expect(gradedCells.nth(4)).toHaveText(numberOrNull(graded!.grade?.knowledge_test)!.toFixed(2));
    await expect(gradedCells.nth(5)).toHaveText(numberOrNull(graded!.grade?.report_quality)!.toFixed(2));
    await expect(gradedCells.nth(6)).toHaveText(graded!.finalScore!.toFixed(2));

    await gradedRow.getByRole("button", { name: "详情" }).click();
    const gradedExpandedRow = gradedRow.locator(
      "xpath=following-sibling::tr[contains(@class, 'ant-table-expanded-row')][1]",
    );
    const flowBreakdownRow = gradedExpandedRow
      .locator(".ant-table-wrapper")
      .first()
      .locator("tbody > tr")
      .filter({ hasText: "实验流程" })
      .first();
    const flowWeight = numberOrNull(truth.weights.exp_flow_weight) ?? 0;
    expect(await flowBreakdownRow.locator(":scope > td").allInnerTexts()).toEqual([
      "实验流程",
      graded!.expFlowScore!.toFixed(2),
      `${flowWeight}%`,
      (graded!.expFlowScore! * flowWeight / 100).toFixed(2),
    ]);

    await searchInput.clear();
    const lastPage = Math.ceil(truth.students.length / 15);
    if (lastPage > 1) {
      await page.locator(`.ant-pagination-item-${lastPage}`).click();
      await expect(page.locator(".ant-pagination-item-active")).toHaveText(String(lastPage));
    }
    await searchInput.fill(unexpandable!.student.username);
    const unexpandableRow = tableRowByText(page, unexpandable!.student.username);
    await expect(unexpandableRow).toBeVisible();
    await expect(page.locator(".ant-pagination-item-active")).toHaveText("1");
    await expect(unexpandableRow.getByRole("button", { name: /详情|收起/ })).toHaveCount(0);
    await expect(unexpandableRow.locator(":scope > td").last()).toHaveText("—");

    await searchInput.clear();
    await expect(page.getByText(`共 ${truth.students.length} 名学生`).last()).toBeVisible();
    const firstPageItem = page.locator(".ant-pagination-item-1");
    if (!(await firstPageItem.evaluate((element) => element.classList.contains("ant-pagination-item-active")))) {
      await firstPageItem.click();
    }
    await page.getByRole("columnheader", { name: "实验流程" }).click();
    const ascendingFlowValues = await page
      .locator(".ant-table-tbody > tr.ant-table-row")
      .locator(":scope > td:nth-child(3)")
      .allInnerTexts();
    expect(ascendingFlowValues).toContain("—");
    const ascendingScores = ascendingFlowValues
      .filter((value) => value !== "—")
      .map(Number);
    expect(ascendingScores).toEqual([...ascendingScores].sort((a, b) => a - b));
    expect(
      ascendingFlowValues.slice(ascendingScores.length).every((value) => value === "—"),
    ).toBe(true);

    await page.getByRole("columnheader", { name: "实验流程" }).click();
    const descendingFlowValues = await page
      .locator(".ant-table-tbody > tr.ant-table-row")
      .locator(":scope > td:nth-child(3)")
      .allInnerTexts();
    expect(descendingFlowValues).toContain("—");
    const descendingScores = descendingFlowValues
      .filter((value) => value !== "—")
      .map(Number);
    expect(descendingScores).toEqual([...descendingScores].sort((a, b) => b - a));
    expect(
      descendingFlowValues.slice(descendingScores.length).every((value) => value === "—"),
    ).toBe(true);
  });

  test("零分是正式成绩而不是缺失值，并进入统计分母", async ({ page }) => {
    const initialTruth = loadClassDatabaseTruth();
    const target = initialTruth.gradeSummaries.find((summary) =>
      summary.report?.status === "graded"
      && summary.report.report_id
      && summary.grade,
    );
    expect(target, "a graded fixture used for the zero-score boundary").toBeDefined();
    const scoreFields = [
      ...EXP_FLOW_FIELDS,
      "knowledge_test",
      "model_quality",
      "report_quality",
    ] as const;
    const originalScores = scoreFields.map((field) => target!.grade![field]);
    const originalReportGrade = target!.report!.grade;
    const assignments = scoreFields.map((field) => `\`${field}\` = ?`).join(", ");

    try {
      runE2EDatabaseStatements([
        {
          sql: `UPDATE experiment_grade SET ${assignments}
                 WHERE student_id = ? AND experiment_id = ?`,
          params: [
            ...scoreFields.map(() => 0),
            target!.student.user_id,
            target!.experimentId,
          ],
        },
        {
          sql: "UPDATE experiment_reports SET grade = 0 WHERE report_id = ?",
          params: [target!.report!.report_id],
        },
      ]);

      const mutatedTruth = loadClassDatabaseTruth();
      const zeroScoreTarget = mutatedTruth.gradeSummaries.find(
        (summary) => summary.student.user_id === target!.student.user_id,
      );
      expect(zeroScoreTarget?.expFlowScore).toBe(0);
      expect(zeroScoreTarget?.finalScore).toBe(0);
      const officialScores = mutatedTruth.gradeSummaries
        .map((summary) => summary.finalScore)
        .filter((score): score is number => score !== null);
      const expectedAverage = officialScores.length > 0
        ? Number((officialScores.reduce((sum, score) => sum + score, 0) / officialScores.length).toFixed(1))
        : 0;

      await loginAsTeacherAccount(page);
      await openGradeOverviewPage(page);
      await openGradeOverviewClassDetail(page, TEST_DATA.teacherClassName);
      await page.getByPlaceholder(GradeOverviewSelectors.searchInput.placeholder)
        .fill(target!.student.username);
      const row = tableRowByText(page, target!.student.username);
      await expect(row).toBeVisible();
      const cells = row.locator(":scope > td");
      for (const cellIndex of [2, 3, 4, 5, 6]) {
        await expect(cells.nth(cellIndex)).toHaveText("0.00");
      }
      await expect(cells.nth(7)).toContainText("已评分");

      await page.getByPlaceholder(GradeOverviewSelectors.searchInput.placeholder).clear();
      expect(await getStatisticValue(page, GradeOverviewSelectors.gradedCountStat))
        .toBe(officialScores.length);
      expect(await getStatisticValue(page, GradeOverviewSelectors.averageScoreStat))
        .toBe(expectedAverage);
      expect(await getStatisticValue(page, GradeOverviewSelectors.minScoreStat)).toBe(0);
    } finally {
      runE2EDatabaseStatements([
        {
          sql: `UPDATE experiment_grade SET ${assignments}
                 WHERE student_id = ? AND experiment_id = ?`,
          params: [
            ...originalScores,
            target!.student.user_id,
            target!.experimentId,
          ],
        },
        {
          sql: "UPDATE experiment_reports SET grade = ? WHERE report_id = ?",
          params: [originalReportGrade, target!.report!.report_id],
        },
      ]);
    }
  });

  test("报告与成绩导出逐字段匹配数据库且公式文本不会执行", async ({ page }) => {
    const initialTruth = loadClassDatabaseTruth();
    const target = initialTruth.gradeSummaries.find((summary) =>
      summary.report?.status === "graded" && summary.report.report_id,
    );
    expect(target, "a graded report used for formula export testing").toBeDefined();

    const originalName = target!.student.full_name;
    const originalFeedback = target!.report!.feedback;
    const dangerousName = "=1+1";
    const dangerousFeedback = "@SUM(1,1)";

    try {
      runE2EDatabaseStatements([
        {
          sql: "UPDATE users SET full_name = ? WHERE user_id = ?",
          params: [dangerousName, target!.student.user_id],
        },
        {
          sql: "UPDATE experiment_reports SET feedback = ? WHERE report_id = ?",
          params: [dangerousFeedback, target!.report!.report_id],
        },
      ]);

      const mutatedTruth = loadClassDatabaseTruth();
      const mutatedTarget = mutatedTruth.gradeSummaries.find(
        (summary) => summary.student.user_id === target!.student.user_id,
      );
      expect(mutatedTarget).toBeDefined();

      await loginAsTeacherAccount(page);
      await openExperimentReportsPage(page);
      await selectTopFilterOption(page, TEST_DATA.teacherClassName);
      await page.getByRole(ExperimentReportSelectors.exportCsvBtn.role, {
        name: ExperimentReportSelectors.exportCsvBtn.name,
      }).click();
      const reportCsvLink = page.getByRole(ExperimentReportSelectors.downloadCsvLink.role, {
        name: ExperimentReportSelectors.downloadCsvLink.name,
      });
      await expect(reportCsvLink).toBeVisible();
      const reportCsvBytes = await readBlobBytes(page, reportCsvLink);
      expect(reportCsvBytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
      const reportCsvText = reportCsvBytes.toString("utf8");
      expect(reportCsvText).toContain('"\t=1+1"');
      expect(reportCsvText).toContain('"\t@SUM(1,1)"');
      const reportRows = parseCsv(reportCsvText);
      expect(reportRows.slice(1)).toHaveLength(mutatedTruth.students.length);
      expect(csvRowByUsername(reportRows, mutatedTarget!.student.username)).toEqual(
        expectedReportCsvRow(mutatedTarget!),
      );

      await openGradeOverviewPage(page);
      await openGradeOverviewClassDetail(page, TEST_DATA.teacherClassName);
      await page.getByRole(GradeOverviewSelectors.exportBtn.role, {
        name: GradeOverviewSelectors.exportBtn.name,
      }).click();
      const exportAlert = page.locator(CommonSelectors.alertMessage).filter({ hasText: "导出成功" }).last();
      await expect(exportAlert).toBeVisible();
      const gradeCsvBytes = await readBlobBytes(page, exportAlert.getByRole("link").first());
      expect(gradeCsvBytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
      const gradeCsvText = gradeCsvBytes.toString("utf8");
      expect(gradeCsvText).toContain('"\t=1+1"');
      expect(gradeCsvText).toContain('"\t@SUM(1,1)"');
      const gradeRows = parseCsv(gradeCsvText);
      expect(gradeRows.slice(1)).toHaveLength(mutatedTruth.students.length);
      expect(csvRowByUsername(gradeRows, mutatedTarget!.student.username)).toEqual(
        expectedGradeCsvRow(mutatedTarget!),
      );
    } finally {
      runE2EDatabaseStatements([
        {
          sql: "UPDATE users SET full_name = ? WHERE user_id = ?",
          params: [originalName, target!.student.user_id],
        },
        {
          sql: "UPDATE experiment_reports SET feedback = ? WHERE report_id = ?",
          params: [originalFeedback, target!.report!.report_id],
        },
      ]);
    }
  });
});
