import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Page,
} from "@playwright/test";
import {
  TEST_DATA,
  getAuthedJson,
  loginAsTeacherAccount,
  type ExperimentReport,
} from "../helpers";
import {
  queryE2EDatabase,
  runE2EDatabaseStatements,
} from "../helpers/database-oracle";
import { REQUEST_ID_PATTERN } from "../helpers/request-observability";

const BACKEND_PORT = process.env.E2E_BACKEND_PORT ?? "54102";
const BACKEND_ORIGIN =
  process.env.E2E_BACKEND_ORIGIN ?? `http://127.0.0.1:${BACKEND_PORT}`;

interface ReviewFixture {
  username: string;
  reportId: number;
  experimentId: number;
}

interface ReviewTruth extends Record<string, unknown> {
  status: "submitted" | "graded" | "rejected";
  grade: number | null;
  feedback: string | null;
  report_quality: number | null;
  reviewer_username: string | null;
}

interface ReviewResponse {
  data?: {
    status: "graded" | "rejected";
    grade: number | null;
    feedback: string | null;
    review_revision: string;
  };
  error?: string;
  current_status?: string;
}

function createReviewFixture(label: string): ReviewFixture {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
  const username = `e2e_review_${label}_${suffix}`;
  const email = `${username}@e2e.test`;
  const statements = runE2EDatabaseStatements<unknown[]>([
    {
      sql: `INSERT INTO users
              (username, password_hash, full_name, email, role)
            VALUES (?, 'unused-e2e-password-hash', ?, ?, 'Student')`,
      params: [username, `并发评阅学生-${label}`, email],
    },
    { sql: "SET @review_student_id = LAST_INSERT_ID()" },
    {
      sql: "INSERT INTO enrollments (student_id, class_id) VALUES (@review_student_id, ?)",
      params: [TEST_DATA.teacherClassId],
    },
    {
      sql: `INSERT INTO experiment_status
              (student_id, status, highest_completed_step, current_step, completion_time)
            VALUES (@review_student_id, 'Completed', 7, 7, CURRENT_TIMESTAMP)`,
    },
    { sql: "SET @review_experiment_id = LAST_INSERT_ID()" },
    {
      sql: `INSERT INTO experiment_grade
              (experiment_id, student_id, model_quality, knowledge_test, report_quality)
            VALUES (@review_experiment_id, @review_student_id, 76, 78, NULL)`,
    },
    {
      sql: `INSERT INTO experiment_reports
              (experiment_id, student_id, report_content, status, submitted_at)
            VALUES (@review_experiment_id, @review_student_id, '<p>E2E concurrent review</p>', 'submitted', CURRENT_TIMESTAMP)`,
    },
    {
      sql: `SELECT report_id AS reportId, experiment_id AS experimentId
              FROM experiment_reports
             WHERE student_id = @review_student_id
               AND experiment_id = @review_experiment_id`,
    },
  ]);
  const rows = statements.at(-1) as Array<{ reportId: number; experimentId: number }>;
  expect(rows).toHaveLength(1);
  return { username, reportId: rows[0]!.reportId, experimentId: rows[0]!.experimentId };
}

function removeReviewFixture(username: string): void {
  runE2EDatabaseStatements([
    { sql: "DELETE FROM users WHERE username = ?", params: [username] },
  ]);
}

async function openReviewSnapshot(page: Page, fixture: ReviewFixture): Promise<{
  token: string;
  report: ExperimentReport;
}> {
  await loginAsTeacherAccount(page);
  const token = await page.evaluate(() => localStorage.getItem("teacherToken"));
  expect(token).toBeTruthy();

  const reports = await getAuthedJson<ExperimentReport[]>(
    page,
    BACKEND_ORIGIN,
    `/api/v1/classes/${TEST_DATA.teacherClassId}/reports`,
  );
  const report = reports.find((candidate) => candidate.username === fixture.username);
  expect(report).toBeDefined();
  expect(report).toMatchObject({
    report_id: fixture.reportId,
    experiment_id: fixture.experimentId,
    status: "submitted",
  });
  expect(report!.review_revision).toMatch(/^[a-f0-9]{64}$/);
  return { token: token!, report: report! };
}

async function submitReview(
  request: APIRequestContext,
  token: string,
  reportId: number,
  data: Record<string, unknown>,
): Promise<APIResponse> {
  return request.put(`${BACKEND_ORIGIN}/api/v1/reports/${reportId}`, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
}

function loadReviewTruth(fixture: ReviewFixture): ReviewTruth {
  const rows = queryE2EDatabase<ReviewTruth>(
    `SELECT er.status, er.grade, er.feedback, eg.report_quality,
            reviewer.username AS reviewer_username
       FROM experiment_reports er
       JOIN experiment_grade eg
         ON eg.experiment_id = er.experiment_id
        AND eg.student_id = er.student_id
       LEFT JOIN users reviewer ON reviewer.user_id = er.graded_by
      WHERE er.report_id = ?`,
    [fixture.reportId],
  );
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

function expectCorrelated(response: APIResponse): string {
  const id = response.headers()["x-request-id"];
  if (!id) throw new Error("Missing X-Request-ID response header");
  expect(id).toMatch(REQUEST_ID_PATTERN);
  return id;
}

test.describe("@teacher report review concurrency", () => {
  test("two independent clients using one revision produce exactly one winner", async ({
    page,
    request,
  }) => {
    const fixture = createReviewFixture("grade_grade");
    try {
      const { token, report } = await openReviewSnapshot(page, fixture);
      const revision = report.review_revision!;
      const candidates = [
        { grade: 81, feedback: "并发评阅候选 A" },
        { grade: 92, feedback: "并发评阅候选 B" },
      ];

      // Browser-context and standalone request fixtures use independent HTTP
      // clients, so transport serialization cannot turn this into one client
      // issuing two requests sequentially.
      const clients = [page.request, request] as const;
      const responses = await Promise.all(candidates.map((candidate, index) =>
        submitReview(clients[index]!, token, fixture.reportId, {
          expected_status: "submitted",
          expected_review_revision: revision,
          status: "graded",
          ...candidate,
        }),
      ));

      expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
      expect(expectCorrelated(responses[0]!)).not.toBe(expectCorrelated(responses[1]!));

      const winnerIndex = responses.findIndex((response) => response.status() === 200);
      const loserIndex = winnerIndex === 0 ? 1 : 0;
      const winnerPayload = await responses[winnerIndex]!.json() as ReviewResponse;
      const loserPayload = await responses[loserIndex]!.json() as ReviewResponse;
      expect(winnerPayload.data).toMatchObject({
        status: "graded",
        grade: candidates[winnerIndex]!.grade,
        feedback: candidates[winnerIndex]!.feedback,
        review_revision: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      expect(winnerPayload.data!.review_revision).not.toBe(revision);
      expect(loserPayload).toMatchObject({
        error: "报告评阅内容已变化，请刷新后重试",
        current_status: "graded",
      });

      const truth = loadReviewTruth(fixture);
      expect(truth).toMatchObject({
        status: "graded",
        grade: candidates[winnerIndex]!.grade,
        feedback: candidates[winnerIndex]!.feedback,
        report_quality: candidates[winnerIndex]!.grade,
        reviewer_username: "teacher1",
      });

      const staleRetry = await submitReview(page.request, token, fixture.reportId, {
        expected_status: "submitted",
        expected_review_revision: revision,
        status: "graded",
        grade: 100,
        feedback: "不应覆盖赢家",
      });
      expect(staleRetry.status()).toBe(409);
      expect(loadReviewTruth(fixture)).toEqual(truth);
    } finally {
      removeReviewFixture(fixture.username);
    }
  });

  test("independent grading and rejection clients preserve one atomic terminal state", async ({
    page,
    request,
  }) => {
    const fixture = createReviewFixture("grade_reject");
    try {
      const { token, report } = await openReviewSnapshot(page, fixture);
      const revision = report.review_revision!;
      const responses = await Promise.all([
        submitReview(page.request, token, fixture.reportId, {
          expected_status: "submitted",
          expected_review_revision: revision,
          status: "graded",
          grade: 86,
          feedback: "评分操作获胜",
        }),
        submitReview(request, token, fixture.reportId, {
          expected_status: "submitted",
          expected_review_revision: revision,
          status: "rejected",
          feedback: "驳回操作获胜",
        }),
      ]);

      expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
      expect(expectCorrelated(responses[0]!)).not.toBe(expectCorrelated(responses[1]!));
      const winnerIndex = responses.findIndex((response) => response.status() === 200);
      const loser = responses[winnerIndex === 0 ? 1 : 0]!;
      const truth = loadReviewTruth(fixture);

      if (winnerIndex === 0) {
        expect(truth).toMatchObject({
          status: "graded",
          grade: 86,
          feedback: "评分操作获胜",
          report_quality: 86,
          reviewer_username: "teacher1",
        });
      } else {
        expect(truth).toMatchObject({
          status: "rejected",
          grade: null,
          feedback: "驳回操作获胜",
          report_quality: null,
          reviewer_username: "teacher1",
        });
      }

      const loserPayload = await loser.json() as ReviewResponse;
      expect(loserPayload).toMatchObject({
        error: "报告评阅内容已变化，请刷新后重试",
        current_status: truth.status,
      });
    } finally {
      removeReviewFixture(fixture.username);
    }
  });
});
