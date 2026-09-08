import { createProcessTreeSampler, latencySummary } from './classroom-metrics';
import {
  spawn,
  type ChildProcessByStdio,
} from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import process from "node:process";
import type { Readable } from "node:stream";
import { resolveE2EBackendDir } from "../helpers/backend-dir";
import { assertSafeE2EDatabaseMutation } from "../helpers/database-safety";
import { loadReportPreviewEvidence } from "../../../src/views/shiyan/services/reportPreviewEvidence";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FE_DIR = path.resolve(__dirname, "../../..");
const BE_DIR = resolveE2EBackendDir(FE_DIR);
const STARTUP_TIMEOUT_MS = 120_000;

type SuiteName = "protocols" | "classroom" | "capacity" | "model" | "pdf" | "mixed";
const IS_CLASSROOM = process.argv.includes("mixed");
type OutcomeKind = "success" | "busy429" | "busy503" | "conflict409" | "unexpected";
type GuidedConcurrencyModelType = "ma" | "es" | "weighted_avg" | "lstm";

const BACKEND_ORIGIN =
  process.env.E2E_CONCURRENCY_BACKEND_ORIGIN ??
  `http://127.0.0.1:${process.env.E2E_CONCURRENCY_BACKEND_PORT ?? "24108"}`;
const STUDENT_PASSWORD =
  process.env.E2E_CONCURRENCY_STUDENT_PASSWORD ??
  process.env.E2E_PARALLEL_STUDENT_PASSWORD ??
  "StudentParallel!123";
const MODEL_CONCURRENCY = parsePositiveInteger(
  process.env.E2E_CONCURRENCY_MODEL_JOBS ?? (IS_CLASSROOM ? "6" : "2"),
  "E2E_CONCURRENCY_MODEL_JOBS",
);
const MODEL_CAPACITY_REQUESTS = parsePositiveInteger(
  process.env.E2E_CONCURRENCY_MODEL_CAPACITY_REQUESTS ??
    String(Math.min(MODEL_CONCURRENCY + 2, 100)),
  "E2E_CONCURRENCY_MODEL_CAPACITY_REQUESTS",
);
const MODEL_CAPACITY_HOLD_MS = parsePositiveInteger(
  process.env.E2E_CONCURRENCY_MODEL_CAPACITY_HOLD_MS ?? "3000",
  "E2E_CONCURRENCY_MODEL_CAPACITY_HOLD_MS",
);
const DB_CONNECTION_LIMIT = parsePositiveInteger(
  process.env.DB_CONNECTION_LIMIT ?? "40",
  "DB_CONNECTION_LIMIT",
);
const PDF_CONCURRENCY = parsePositiveInteger(
  process.env.E2E_CONCURRENCY_PDF_JOBS ?? (IS_CLASSROOM ? "2" : "1"),
  "E2E_CONCURRENCY_PDF_JOBS",
);
const PDF_STUDENT_COUNT = parsePositiveInteger(
  process.env.E2E_CONCURRENCY_PDF_STUDENTS ?? "4",
  "E2E_CONCURRENCY_PDF_STUDENTS",
);
const PDF_QUEUE_TIMEOUT_MS = parsePositiveInteger(
  process.env.E2E_CONCURRENCY_PDF_QUEUE_TIMEOUT_MS ?? (IS_CLASSROOM ? "60000" : "1"),
  "E2E_CONCURRENCY_PDF_QUEUE_TIMEOUT_MS",
);
const PDF_GENERATION_TIMEOUT_MS = parsePositiveInteger(
  process.env.E2E_CONCURRENCY_PDF_GENERATION_TIMEOUT_MS ?? "30000",
  "E2E_CONCURRENCY_PDF_GENERATION_TIMEOUT_MS",
);
const REQUEST_TIMEOUT_MS = parsePositiveInteger(
  process.env.E2E_CONCURRENCY_REQUEST_TIMEOUT_MS ?? "180000",
  "E2E_CONCURRENCY_REQUEST_TIMEOUT_MS",
);
const AUTO_PREPARE = process.env.E2E_CONCURRENCY_AUTO_PREPARE !== "0";
const AUTO_START_BACKEND = process.env.E2E_CONCURRENCY_AUTO_START_BACKEND !== "0";
const EXPECT_PDF_503 = process.env.E2E_CONCURRENCY_EXPECT_PDF_503 !== "0";
const ARTIFACTS_DIR = path.resolve(process.env.E2E_CONCURRENCY_ARTIFACTS_DIR ?? path.join(process.cwd(), "test-results", "shiyan-concurrency"));
let classroomRequestTimings: Array<{ pathname: string; httpStatus: number; elapsedMs: number }> | null = null;
const TRAINING_STUDENT_USERNAME = "20246001";
const PRODUCTION_STUDENT_USERNAME =
  process.env.E2E_CONCURRENCY_PRODUCTION_STUDENT_USERNAME ?? "20246031";

interface RuntimeInfo {
  app?: string;
  deploymentMode?: unknown;
  coordinationScope?: unknown;
  e2eServer?: unknown;
  database?: string;
  concurrency?: {
    systemParallelism?: unknown;
    maxConcurrentModelJobs?: unknown;
    maxConcurrentPdfJobs?: unknown;
    dbConnectionLimit?: unknown;
    dbMinimumConnectionLimit?: unknown;
    pythonModelProcessThreads?: unknown;
    pythonTensorflowInterOpThreads?: unknown;
  };
  timeouts?: {
    pdfQueueMs?: unknown;
    pdfGenerationMs?: unknown;
  };
  modelOperations?: {
    admission?: {
      active?: unknown;
      pending?: unknown;
    };
    activeLeases?: unknown;
  };
  pdfQueue?: { activeJobs?: number; pendingJobs?: number };
  modelExecutionLocks?: {
    active?: unknown;
  };
}

type BackendChildProcess = ChildProcessByStdio<null, Readable, Readable>;

interface LoginResponse {
  token?: string;
  data?: {
    token?: string;
  };
}

interface ExperimentRecord {
  experiment_id: number;
  status: string | null;
  current_step: number | null;
  highest_completed_step: number | null;
  production_forecast_results?: unknown;
  production_mps_table?: unknown;
}

interface RequestOutcome {
  username: string;
  experimentId: number;
  httpStatus: number;
  outcome: OutcomeKind;
  elapsedMs: number;
  payload: unknown;
}

interface GuidedTrainingSessionState {
  session_id: string;
  status: string;
  next_step_id: string | null;
}

interface ProductionPreparationSessionState {
  sessionId: string;
  status: string;
  nextStepId: string | null;
  preparationToken?: string;
}

interface ModelCapacityHoldHandle {
  release: () => Promise<void>;
}

function parsePositiveInteger(value: string, envName: string): number {
  const normalizedValue = value.trim();
  if (!/^[1-9]\d*$/.test(normalizedValue)) {
    throw new Error(`${envName} must be a positive integer, got: ${value}`);
  }

  const parsed = Number(normalizedValue);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`${envName} must be a positive integer, got: ${value}`);
  }
  return parsed;
}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function unwrapDataEnvelope<T>(payload: unknown): T {
  if (
    payload &&
    typeof payload === "object" &&
    "data" in payload &&
    Object.keys(payload as Record<string, unknown>).length === 1
  ) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function classifyHttpOutcome(status: number, ok: boolean): OutcomeKind {
  if (ok) {
    return "success";
  }
  if (status === 429) {
    return "busy429";
  }
  if (status === 503) {
    return "busy503";
  }
  if (status === 409) {
    return "conflict409";
  }
  return "unexpected";
}

function parseGuidedTrainingSession(payload: unknown): GuidedTrainingSessionState | null {
  const session = unwrapDataEnvelope<unknown>(payload);
  if (
    !isRecord(session)
    || typeof session.session_id !== "string"
    || typeof session.status !== "string"
    || (session.next_step_id !== null && typeof session.next_step_id !== "string")
  ) {
    return null;
  }

  return {
    session_id: session.session_id,
    status: session.status,
    next_step_id: session.next_step_id,
  };
}

function parseProductionPreparationSession(
  payload: unknown,
): ProductionPreparationSessionState | null {
  const response = unwrapDataEnvelope<unknown>(payload);
  if (!isRecord(response) || response.status !== "success" || !isRecord(response.results)) {
    return null;
  }

  const sessionId = response.results.session_id;
  const status = response.results.session_status;
  const nextStep = response.results.next_step;
  const preparationToken = response.results.preparation_token;
  if (
    typeof sessionId !== "string"
    || typeof status !== "string"
    || (
      nextStep !== null
      && (
        !isRecord(nextStep)
        || typeof nextStep.id !== "string"
      )
    )
    || (
      preparationToken !== undefined
      && typeof preparationToken !== "string"
    )
  ) {
    return null;
  }

  return {
    sessionId,
    status,
    nextStepId: nextStep === null ? null : nextStep.id as string,
    ...(typeof preparationToken === "string" ? { preparationToken } : {}),
  };
}

function appendLog(buffer: string, chunk: Buffer | string) {
  const next = `${buffer}${chunk.toString()}`;
  return next.length > 8000 ? next.slice(-8000) : next;
}

function parseSuiteName(): SuiteName {
  const rawValue = process.argv
    .slice(2)
    .find((value) => value !== "--" && !value.startsWith("--"))
    ?.trim();

  if (!rawValue) {
    return "protocols";
  }

  if (rawValue === "protocols" || rawValue === "classroom" || rawValue === "capacity" || rawValue === "model" || rawValue === "pdf" || rawValue === "mixed") {
    return rawValue;
  }

  throw new Error(`Unknown concurrency suite "${rawValue}". Expected protocols, classroom, capacity, model, pdf, or mixed. The former all suite is named protocols; mixed load is a separate measurement.`);
}

async function runSubcommand(input: {
  label: string;
  cwd: string;
  args: string[];
  env?: Record<string, string>;
}) {
  console.log(`[concurrency] ${input.label}: bun ${input.args.join(" ")} (cwd=${input.cwd})`);
  const child = spawn("bun", input.args, {
    cwd: input.cwd,
    env: {
      ...process.env,
      ...input.env,
    },
    stdio: "inherit",
  });

  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`${input.label} failed (code=${String(code)}, signal=${String(signal)})`));
    });
  });
}

async function isReachable(url: URL) {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(3000) }).catch(() => null);
  return Boolean(response);
}

async function fetchJson(url: URL): Promise<unknown | null> {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (!response?.ok) {
    return null;
  }
  return await response.json().catch(() => null);
}

async function fetchRuntimeInfo(): Promise<RuntimeInfo | null> {
  const payload = await fetchJson(new URL("/api/v1/runtime-info", BACKEND_ORIGIN));
  if (!payload) {
    return null;
  }
  return unwrapDataEnvelope<RuntimeInfo>(payload);
}

async function waitForBackend(logs?: () => string) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < STARTUP_TIMEOUT_MS) {
    const runtimeInfo = await fetchRuntimeInfo();
    if (runtimeInfo?.app === "fangzhen-be") {
      return runtimeInfo;
    }
    await delay(500);
  }

  const detail = logs?.().trim();
  throw new Error(
    `Backend did not become ready within ${STARTUP_TIMEOUT_MS}ms at ${BACKEND_ORIGIN}${detail ? `\n${detail}` : ""}`,
  );
}

function expectedBackendEnv() {
  return {
    E2E_SERVER: "1",
    MAX_CONCURRENT_MODEL_JOBS: String(MODEL_CONCURRENCY),
    MAX_CONCURRENT_PDF_JOBS: String(PDF_CONCURRENCY),
    PDF_QUEUE_TIMEOUT_MS: String(PDF_QUEUE_TIMEOUT_MS),
    PDF_GENERATION_TIMEOUT_MS: String(PDF_GENERATION_TIMEOUT_MS),
    DB_CONNECTION_LIMIT: String(DB_CONNECTION_LIMIT),
    PYTHON_MODEL_THREADS: process.env.PYTHON_MODEL_THREADS ?? "1",
    TF_NUM_INTEROP_THREADS: process.env.TF_NUM_INTEROP_THREADS ?? "1",
  };
}

function validateRuntimeInfo(runtimeInfo: RuntimeInfo, suite: SuiteName) {
  const expectedDatabase = assertSafeE2EDatabaseMutation();
  ensure(
    runtimeInfo.deploymentMode === "single_instance"
      && runtimeInfo.coordinationScope === "process",
    `Expected a process-coordinated single backend instance, got deploymentMode=${String(runtimeInfo.deploymentMode)} coordinationScope=${String(runtimeInfo.coordinationScope)}`,
  );
  ensure(
    runtimeInfo.e2eServer === true,
    `${suite} concurrency suites require a backend started with E2E_SERVER=1; refusing to reuse a normal backend`,
  );
  ensure(
    runtimeInfo.database === expectedDatabase,
    `Expected backend database=${expectedDatabase}, got ${String(runtimeInfo.database)}`,
  );
  ensure(
    Number(runtimeInfo.concurrency?.maxConcurrentModelJobs) === MODEL_CONCURRENCY,
    `Expected backend maxConcurrentModelJobs=${MODEL_CONCURRENCY}, got ${String(runtimeInfo.concurrency?.maxConcurrentModelJobs)}`,
  );
  ensure(
    Number(runtimeInfo.concurrency?.maxConcurrentPdfJobs) === PDF_CONCURRENCY,
    `Expected backend maxConcurrentPdfJobs=${PDF_CONCURRENCY}, got ${String(runtimeInfo.concurrency?.maxConcurrentPdfJobs)}`,
  );
  ensure(
    Number(runtimeInfo.timeouts?.pdfQueueMs) === PDF_QUEUE_TIMEOUT_MS,
    `Expected backend pdfQueueMs=${PDF_QUEUE_TIMEOUT_MS}, got ${String(runtimeInfo.timeouts?.pdfQueueMs)}`,
  );
  ensure(
    Number(runtimeInfo.timeouts?.pdfGenerationMs) === PDF_GENERATION_TIMEOUT_MS,
    `Expected backend pdfGenerationMs=${PDF_GENERATION_TIMEOUT_MS}, got ${String(runtimeInfo.timeouts?.pdfGenerationMs)}`,
  );
  ensure(
    Number(runtimeInfo.concurrency?.dbConnectionLimit) === DB_CONNECTION_LIMIT,
    `Expected backend dbConnectionLimit=${DB_CONNECTION_LIMIT}, got ${String(runtimeInfo.concurrency?.dbConnectionLimit)}`,
  );
  ensure(
    Number(runtimeInfo.concurrency?.dbMinimumConnectionLimit) <= DB_CONNECTION_LIMIT,
    `Expected dbConnectionLimit=${DB_CONNECTION_LIMIT} to cover minimum=${String(runtimeInfo.concurrency?.dbMinimumConnectionLimit)}`,
  );
  ensure(
    Number(runtimeInfo.concurrency?.pythonModelProcessThreads) >= 1,
    `Expected backend pythonModelProcessThreads to be positive, got ${String(runtimeInfo.concurrency?.pythonModelProcessThreads)}`,
  );
}

async function startBackend(suite: SuiteName): Promise<BackendChildProcess | null> {
  if (!AUTO_START_BACKEND) {
    const runtimeInfo = await waitForBackend();
    validateRuntimeInfo(runtimeInfo, suite);
    return null;
  }

  const rootUrl = new URL("/", BACKEND_ORIGIN);
  if (await isReachable(rootUrl)) {
    const runtimeInfo = await fetchRuntimeInfo();
    if (runtimeInfo?.app === "fangzhen-be") {
      validateRuntimeInfo(runtimeInfo, suite);
      console.log(`[concurrency] reusing backend ${BACKEND_ORIGIN}`);
      return null;
    }
    throw new Error(`Refusing to use ${BACKEND_ORIGIN}: runtime identity mismatch`);
  }

  let recentLogs = "";
  const backendPort = new URL(BACKEND_ORIGIN).port || "24108";
  const child = spawn("bun", ["run", "src/e2e-server.ts"], {
    cwd: BE_DIR,
    env: {
      ...process.env,
      PORT: backendPort,
      ...expectedBackendEnv(),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stdout.on("data", (chunk) => {
    recentLogs = appendLog(recentLogs, chunk);
  });
  child.stderr.on("data", (chunk) => {
    recentLogs = appendLog(recentLogs, chunk);
  });

  const exitPromise = new Promise<never>((_, reject) => {
    child.once("exit", (code, signal) => {
      reject(
        new Error(
          `Backend exited before ready (code=${String(code)}, signal=${String(signal)})${recentLogs ? `\n${recentLogs}` : ""}`,
        ),
      );
    });
    child.once("error", reject);
  });

  const runtimeInfo = await Promise.race([waitForBackend(() => recentLogs), exitPromise]);
  validateRuntimeInfo(runtimeInfo, suite);
  console.log(`[concurrency] started backend ${BACKEND_ORIGIN}`);
  return child;
}

async function stopBackend(child: BackendChildProcess | null) {
  if (!child || child.exitCode !== null) {
    return;
  }

  child.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 5_000);
    child.once("exit", () => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

async function requestJson(input: {
  pathname: string;
  method?: "GET" | "POST";
  token?: string;
  body?: unknown;
  timeoutMs?: number;
}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const response = await fetch(new URL(input.pathname, BACKEND_ORIGIN), {
      method: input.method ?? "GET",
      headers: {
        "content-type": "application/json",
        ...(input.token ? { Authorization: `Bearer ${input.token}` } : {}),
      },
      body: input.body === undefined ? undefined : JSON.stringify(input.body),
      signal: controller.signal,
    });

    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }

    const elapsedMs = Date.now() - startedAt;
    classroomRequestTimings?.push({ pathname: input.pathname, httpStatus: response.status, elapsedMs });
    return { status: response.status, ok: response.ok, payload, elapsedMs };
  } catch (error) {
    classroomRequestTimings?.push({ pathname: input.pathname, httpStatus: 0, elapsedMs: Date.now() - startedAt });
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

const studentTokenCache = new Map<string, string>();

async function loginStudent(username: string) {
  const cachedToken = studentTokenCache.get(username);
  if (cachedToken) return cachedToken;

  const response = await requestJson({
    pathname: "/api/v1/sessions",
    method: "POST",
    body: {
      username,
      password: STUDENT_PASSWORD,
      role: "Student",
    },
  });

  if (!response.ok) {
    throw new Error(`Login failed for ${username}: ${response.status} ${JSON.stringify(response.payload)}`);
  }

  const payload = unwrapDataEnvelope<LoginResponse>(response.payload);
  const token = payload.token ?? payload.data?.token;
  ensure(token, `Login response for ${username} did not include a token`);
  studentTokenCache.set(username, token);
  return token;
}

async function listExperiments(token: string) {
  const response = await requestJson({
    pathname: "/api/v1/students/me/experiment-runs",
    token,
  });

  if (!response.ok) {
    throw new Error(`List experiments failed: ${response.status} ${JSON.stringify(response.payload)}`);
  }

  return unwrapDataEnvelope<ExperimentRecord[]>(response.payload);
}

async function getLatestExperiment(username: string) {
  const token = await loginStudent(username);
  const experiments = await listExperiments(token);
  const experiment = experiments[0];
  ensure(experiment, `No seeded experiment found for ${username}`);
  return {
    username,
    token,
    experimentId: experiment.experiment_id,
    experiment,
  };
}

async function prepareParallelScenario(scenario: "start-only" | "training-burst" | "mixed-load") {
  if (!AUTO_PREPARE) {
    return;
  }

  assertSafeE2EDatabaseMutation();
  await runSubcommand({
    label: `prepare-parallel:${scenario}`,
    cwd: BE_DIR,
    args: ["run", "scripts/prepare-parallel.ts", scenario, "--force"],
  });
}

async function prepareReportBurstScenario() {
  if (!AUTO_PREPARE) {
    return;
  }

  await prepareParallelScenario("start-only");
  await runSubcommand({
    label: "seed-parallel-report-burst",
    cwd: BE_DIR,
    args: ["run", "seed:parallel:report-burst", "--force"],
    env: {
      E2E_PDF_BURST_STUDENT_COUNT: String(PDF_STUDENT_COUNT),
    },
  });
}

function modelTrainingBody(experimentId: number) {
  return {
    experiment_id: experimentId,
    moving_average_window: 6,
  };
}

async function submitGuidedTraining(input: {
  username: string;
  token: string;
  experimentId: number;
  modelType: GuidedConcurrencyModelType;
  body: Record<string, unknown>;
}): Promise<RequestOutcome> {
  const startedAt = Date.now();
  let response = await requestJson({
    pathname: `/api/v1/models/${input.modelType}/guided-training/sessions`,
    method: "POST",
    token: input.token,
    body: input.body,
  });

  for (let stepCount = 0; stepCount < 64; stepCount += 1) {
    if (!response.ok) {
      return {
        username: input.username,
        experimentId: input.experimentId,
        httpStatus: response.status,
        outcome: classifyHttpOutcome(response.status, response.ok),
        elapsedMs: Date.now() - startedAt,
        payload: response.payload,
      };
    }

    const session = parseGuidedTrainingSession(response.payload);
    if (session?.status === "completed") {
      return {
        username: input.username,
        experimentId: input.experimentId,
        httpStatus: response.status,
        outcome: "success",
        elapsedMs: Date.now() - startedAt,
        payload: response.payload,
      };
    }

    if (
      !session
      || session.status === "failed"
      || session.status === "superseded"
      || !session.next_step_id
    ) {
      return {
        username: input.username,
        experimentId: input.experimentId,
        httpStatus: response.status,
        outcome: "unexpected",
        elapsedMs: Date.now() - startedAt,
        payload: response.payload,
      };
    }

    response = await requestJson({
      pathname:
        `/api/v1/models/${input.modelType}/guided-training/sessions/`
        + `${encodeURIComponent(session.session_id)}/steps/`
        + `${encodeURIComponent(session.next_step_id)}/run`,
      method: "POST",
      token: input.token,
      body: {},
    });
  }

  return {
    username: input.username,
    experimentId: input.experimentId,
    httpStatus: response.status,
    outcome: "unexpected",
    elapsedMs: Date.now() - startedAt,
    payload: response.payload,
  };
}

async function submitMovingAverageTraining(input: {
  username: string;
  token: string;
  experimentId: number;
}): Promise<RequestOutcome> {
  return await submitGuidedTraining({
    ...input,
    modelType: "ma",
    body: modelTrainingBody(input.experimentId),
  });
}

async function holdModelOperationLease(input: {
  username: string;
  token: string;
  experimentId: number;
  executionExperimentId?: number;
  holdMs?: number;
}): Promise<RequestOutcome> {
  const holdMs = input.holdMs ?? MODEL_CAPACITY_HOLD_MS;
  const response = await requestJson({
    pathname: "/api/v1/e2e/model-lease/hold",
    method: "POST",
    token: input.token,
    body: {
      hold_ms: holdMs,
      ...(input.executionExperimentId === undefined
        ? {}
        : { experiment_id: input.executionExperimentId }),
    },
    timeoutMs: holdMs + 30_000,
  });

  return {
    username: input.username,
    experimentId: input.experimentId,
    httpStatus: response.status,
    outcome: classifyHttpOutcome(response.status, response.ok),
    elapsedMs: response.elapsedMs,
    payload: response.payload,
  };
}

async function waitForModelRuntime(
  predicate: (runtime: RuntimeInfo) => boolean,
  description: string,
): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const runtime = await fetchRuntimeInfo();
    if (runtime && predicate(runtime)) return;
    await Bun.sleep(50);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

function ensureSuccessfulHolds(outcomes: RequestOutcome[], description: string) {
  const failed = outcomes.filter((outcome) => outcome.outcome !== "success");
  ensure(failed.length === 0, `${description} failed: ${JSON.stringify(failed)}`);
}

async function acquireModelCapacity(
  holdMs: number = MODEL_CAPACITY_HOLD_MS,
): Promise<ModelCapacityHoldHandle> {
  const firstUsername = 20_246_101 - MODEL_CONCURRENCY;
  const sessions = await Promise.all(
    Array.from({ length: MODEL_CONCURRENCY }, async (_, index) => {
      const username = String(firstUsername + index);
      return {
        username,
        token: await loginStudent(username),
        experimentId: Number(username),
      };
    }),
  );
  const pendingHolds = sessions.map((session) =>
    holdModelOperationLease({ ...session, holdMs }));

  try {
    await waitForModelRuntime(
      (runtime) => Number(runtime.modelOperations?.admission?.active) === MODEL_CONCURRENCY,
      `${MODEL_CONCURRENCY} process-local model permits`,
    );
  } catch (error) {
    ensureSuccessfulHolds(await Promise.all(pendingHolds), "capacity setup");
    throw error;
  }

  return {
    release: async () => {
      ensureSuccessfulHolds(await Promise.all(pendingHolds), "capacity hold");
    },
  };
}

async function acquireModelExecutionHold(input: {
  username: string;
  token: string;
  experimentId: number;
}): Promise<ModelCapacityHoldHandle> {
  const pendingHold = holdModelOperationLease({
    ...input,
    executionExperimentId: input.experimentId,
  });

  try {
    await waitForModelRuntime(
      (runtime) => Number(runtime.modelExecutionLocks?.active) >= 1,
      "process-local model execution mutex",
    );
  } catch (error) {
    ensureSuccessfulHolds([await pendingHold], "execution hold setup");
    throw error;
  }

  return {
    release: async () => {
      ensureSuccessfulHolds([await pendingHold], "execution hold");
    },
  };
}

async function ensureMovingAverageTrainingRun(input: {
  username: string;
  token: string;
  experimentId: number;
}) {
  const outcome = await submitMovingAverageTraining(input);
  logOutcome("production-prerequisite-training", outcome);
  ensure(
    outcome.outcome === "success",
    `Expected production fixture training to succeed, got ${outcome.httpStatus}: ${JSON.stringify(outcome.payload)}`,
  );
}

async function ensureWeightedAverageTrainingRun(input: {
  username: string;
  token: string;
  experimentId: number;
}) {
  const exponentialSmoothing = await submitGuidedTraining({
    ...input,
    modelType: "es",
    body: {
      experiment_id: input.experimentId,
      exponential_smoothing_alpha: 0.3,
    },
  });
  logOutcome("ensemble-prerequisite-es-training", exponentialSmoothing);
  ensure(
    exponentialSmoothing.outcome === "success",
    `Expected ES prerequisite training to succeed, got ${exponentialSmoothing.httpStatus}: ${JSON.stringify(exponentialSmoothing.payload)}`,
  );

  const weightedAverage = await submitGuidedTraining({
    ...input,
    modelType: "weighted_avg",
    body: {
      experiment_id: input.experimentId,
      models: "ma,es",
    },
  });
  logOutcome("ensemble-prerequisite-weighted-training", weightedAverage);
  ensure(
    weightedAverage.outcome === "success",
    `Expected weighted-average prerequisite training to succeed, got ${weightedAverage.httpStatus}: ${JSON.stringify(weightedAverage.payload)}`,
  );
}

async function prepareProductionModel(input: {
  username: string;
  token: string;
  experimentId: number;
  modelType?: "ma" | "weighted_avg";
}): Promise<RequestOutcome> {
  const modelType = input.modelType ?? "ma";
  let response = await requestJson({
    pathname: `/api/v1/models/${modelType}/production-preparation/sessions`,
    method: "POST",
    token: input.token,
    body: {
      experiment_id: input.experimentId,
      forecast_steps: 6,
    },
  });
  let elapsedMs = response.elapsedMs;

  for (let attempt = 0; response.ok && attempt < 32; attempt += 1) {
    const session = parseProductionPreparationSession(response.payload);
    ensure(
      session,
      `Production preparation returned an invalid session: ${JSON.stringify(response.payload)}`,
    );
    if (session.status === "completed") {
      ensure(
        session.preparationToken,
        `Completed production preparation omitted its token: ${JSON.stringify(response.payload)}`,
      );
      break;
    }
    ensure(
      session.nextStepId,
      `Production preparation cannot make progress: ${JSON.stringify(response.payload)}`,
    );

    response = await requestJson({
      pathname:
        `/api/v1/models/${modelType}/production-preparation/sessions/`
        + `${encodeURIComponent(session.sessionId)}/steps/`
        + `${encodeURIComponent(session.nextStepId)}/run`,
      method: "POST",
      token: input.token,
    });
    elapsedMs += response.elapsedMs;
  }

  if (response.ok) {
    const completed = parseProductionPreparationSession(response.payload);
    ensure(
      completed?.status === "completed" && completed.preparationToken,
      `Production preparation exceeded its step limit: ${JSON.stringify(response.payload)}`,
    );
  }

  return {
    username: input.username,
    experimentId: input.experimentId,
    httpStatus: response.status,
    outcome: classifyHttpOutcome(response.status, response.ok),
    elapsedMs,
    payload: response.payload,
  };
}

async function predictWithProductionModel(input: {
  username: string;
  token: string;
  experimentId: number;
  preparationToken: string;
}): Promise<RequestOutcome> {
  const response = await requestJson({
    pathname: "/api/v1/models/ma/predict",
    method: "POST",
    token: input.token,
    body: {
      experiment_id: input.experimentId,
      forecast_steps: 6,
      preparation_token: input.preparationToken,
    },
  });

  return {
    username: input.username,
    experimentId: input.experimentId,
    httpStatus: response.status,
    outcome: classifyHttpOutcome(response.status, response.ok),
    elapsedMs: response.elapsedMs,
    payload: response.payload,
  };
}

function buildReportMarkdown(username: string, experimentId: number) {
  return [
    `# PDF 并发复现报告 ${username}`,
    "",
    `实验编号：${experimentId}`,
    "",
    "## 需求预测",
    "已完成移动平均模型训练，并记录误差指标。",
    "",
    "## 生产计划",
    "已完成预测结果、MPS 表和产能配置。",
    "",
    "## 总结",
    "本报告用于验证 PDF 生成服务在并发达到上限后的排队、503 和重试行为。",
  ].join("\n");
}

async function submitReport(input: {
  username: string;
  token: string;
  experimentId: number;
}): Promise<RequestOutcome> {
  const response = await requestJson({
    pathname: `/api/v1/experiment-runs/${input.experimentId}/report`,
    method: "POST",
    token: input.token,
    body: {
      report_content: buildReportMarkdown(input.username, input.experimentId),
    },
  });

  const message =
    response.payload &&
    typeof response.payload === "object" &&
    typeof (response.payload as Record<string, unknown>).error === "string"
      ? String((response.payload as Record<string, unknown>).error)
      : "";

  return {
    username: input.username,
    experimentId: input.experimentId,
    httpStatus: response.status,
    outcome: response.ok
      ? "success"
      : response.status === 503 && /PDF 生成服务繁忙|排队等待超过/.test(message)
        ? "busy503"
        : "unexpected",
    elapsedMs: response.elapsedMs,
    payload: response.payload,
  };
}

function summarizeOutcomes(outcomes: ReadonlyArray<Pick<RequestOutcome, "outcome">>) {
  return {
    success: outcomes.filter((outcome) => outcome.outcome === "success").length,
    busy429: outcomes.filter((outcome) => outcome.outcome === "busy429").length,
    busy503: outcomes.filter((outcome) => outcome.outcome === "busy503").length,
    conflict409: outcomes.filter((outcome) => outcome.outcome === "conflict409").length,
    unexpected: outcomes.filter((outcome) => outcome.outcome === "unexpected").length,
  };
}

function assertNumberField(
  row: Record<string, unknown>,
  fieldName: string,
  context: string,
) {
  ensure(
    typeof row[fieldName] === "number" && Number.isFinite(row[fieldName]),
    `${context} missing numeric ${fieldName}`,
  );
}

function assertReportReadyExperimentShape(input: {
  username: string;
  experiment: ExperimentRecord;
}) {
  const forecastResults = input.experiment.production_forecast_results;
  ensure(
    Array.isArray(forecastResults) && forecastResults.length >= 2,
    `${input.username} report seed must include production_forecast_results`,
  );
  forecastResults.forEach((row, index) => {
    const context = `${input.username} production_forecast_results[${index}]`;
    ensure(isRecord(row), `${context} must be an object`);
    assertNumberField(row, "prediction", context);
    assertNumberField(row, "std_dev", context);
  });

  const mpsRows = input.experiment.production_mps_table;
  ensure(
    Array.isArray(mpsRows) && mpsRows.length >= 2,
    `${input.username} report seed must include production_mps_table`,
  );
  mpsRows.forEach((row, index) => {
    const context = `${input.username} production_mps_table[${index}]`;
    ensure(isRecord(row), `${context} must be an object`);
    ensure(typeof row.period_label === "string" && row.period_label.length > 0, `${context} missing period_label`);
    for (const fieldName of [
      "period",
      "demand_forecast",
      "safety_stock",
      "planned_production",
      "beginning_inventory",
      "production_output",
      "ending_inventory",
      "stockout",
      "service_level",
    ]) {
      assertNumberField(row, fieldName, context);
    }
  });
}

function logOutcome(prefix: string, outcome: RequestOutcome) {
  console.log(
    `[concurrency] ${prefix} ${outcome.username} exp=${outcome.experimentId} status=${outcome.httpStatus} outcome=${outcome.outcome} elapsed=${outcome.elapsedMs}ms`,
  );
}

async function runModelCapacityTest() {
  ensure(
    MODEL_CAPACITY_REQUESTS <= 100,
    "E2E_CONCURRENCY_MODEL_CAPACITY_REQUESTS cannot exceed the 100 seeded students",
  );
  ensure(
    MODEL_CAPACITY_HOLD_MS <= 30_000,
    "E2E_CONCURRENCY_MODEL_CAPACITY_HOLD_MS cannot exceed the E2E endpoint limit of 30000",
  );
  await prepareParallelScenario("start-only");
  const sessions = await Promise.all(
    Array.from({ length: MODEL_CAPACITY_REQUESTS }, async (_, index) => {
      const username = String(20246001 + index);
      return {
        username,
        token: await loginStudent(username),
        // The E2E endpoint fences by authenticated student id; retaining this
        // field keeps the common outcome format readable without requiring an
        // experiment row in the start-only scenario.
        experimentId: Number(username),
      };
    }),
  );

  const outcomes = await Promise.all(sessions.map((session) => holdModelOperationLease(session)));
  outcomes.forEach((outcome) => logOutcome("model-capacity", outcome));
  const counts = summarizeOutcomes(outcomes);
  const expectedSuccesses = Math.min(MODEL_CAPACITY_REQUESTS, MODEL_CONCURRENCY);
  const expectedBusy = Math.max(0, MODEL_CAPACITY_REQUESTS - MODEL_CONCURRENCY);

  ensure(counts.unexpected === 0, `Model capacity test had unexpected responses: ${counts.unexpected}`);
  ensure(counts.conflict409 === 0, `Model capacity test should use distinct execution locks`);
  ensure(counts.success === expectedSuccesses, `Expected ${expectedSuccesses} admitted model requests, got ${counts.success}`);
  ensure(counts.busy429 === expectedBusy, `Expected ${expectedBusy} fail-fast model 429 responses, got ${counts.busy429}`);

  const finalRuntimeInfo = await fetchRuntimeInfo();
  ensure(finalRuntimeInfo, "Model capacity test could not read final runtime stats");
  ensure(
    Number(finalRuntimeInfo.modelOperations?.admission?.active) === 0
      && Number(finalRuntimeInfo.modelOperations?.admission?.pending) === 0
      && Number(finalRuntimeInfo.modelOperations?.activeLeases) === 0,
    `Model admission did not drain after capacity test: ${JSON.stringify(finalRuntimeInfo.modelOperations)}`,
  );
  ensure(
    Number(finalRuntimeInfo.modelExecutionLocks?.active) === 0,
    `Model execution mutexes did not drain after capacity test: ${JSON.stringify(finalRuntimeInfo.modelExecutionLocks)}`,
  );

  return {
    name: "model-capacity-fail-fast",
    expected: {
      admitted: expectedSuccesses,
      busy429: expectedBusy,
      admissionPendingAfter: 0,
    },
    counts,
    outcomes,
  };
}

async function runTrainingCapacitySaturationTest() {
  await prepareParallelScenario("training-burst");
  const session = await getLatestExperiment(TRAINING_STUDENT_USERNAME);
  const locks = await acquireModelCapacity();

  try {
    const outcome = await submitMovingAverageTraining(session);
    logOutcome("training-capacity-saturation", outcome);
    ensure(outcome.outcome === "busy429", `Expected training capacity saturation to return 429, got ${outcome.httpStatus}`);

    return {
      name: "training-capacity-saturation",
      counts: summarizeOutcomes([outcome]),
      outcomes: [outcome],
    };
  } finally {
    await locks.release();
  }
}

async function runExecutionLockConflictTest() {
  ensure(
    MODEL_CONCURRENCY >= 2,
    "Execution-mutex conflict coverage requires E2E_CONCURRENCY_MODEL_JOBS >= 2 so admission does not reject first",
  );
  await prepareParallelScenario("training-burst");
  const session = await getLatestExperiment(TRAINING_STUDENT_USERNAME);
  const locks = await acquireModelExecutionHold(session);

  try {
    const outcome = await submitMovingAverageTraining(session);
    logOutcome("execution-lock-conflict", outcome);
    ensure(outcome.outcome === "conflict409", `Expected execution lock conflict to return 409, got ${outcome.httpStatus}`);

    return {
      name: "execution-lock-conflict",
      counts: summarizeOutcomes([outcome]),
      outcomes: [outcome],
    };
  } finally {
    await locks.release();
  }
}

async function runProductionPrepareCapacitySaturationTest() {
  await prepareParallelScenario("mixed-load");
  const session = await getLatestExperiment(PRODUCTION_STUDENT_USERNAME);
  await ensureMovingAverageTrainingRun(session);
  const locks = await acquireModelCapacity();

  try {
    const outcome = await prepareProductionModel(session);
    logOutcome("production-prepare-capacity-saturation", outcome);
    ensure(
      outcome.outcome === "busy429",
      `Expected production prepare to return 429 when process model capacity is saturated, got ${outcome.httpStatus}`,
    );

    return {
      name: "production-prepare-capacity-saturation",
      counts: summarizeOutcomes([outcome]),
      outcomes: [outcome],
    };
  } finally {
    await locks.release();
  }
}

async function runPredictionCapacitySaturationTest() {
  await prepareParallelScenario("mixed-load");
  const session = await getLatestExperiment(PRODUCTION_STUDENT_USERNAME);
  await ensureMovingAverageTrainingRun(session);
  const preparation = await prepareProductionModel(session);
  logOutcome("prediction-capacity-saturation-prepare", preparation);
  ensure(
    preparation.outcome === "success",
    `Expected prediction preparation to succeed before saturating capacity, got ${preparation.httpStatus}`,
  );
  const preparationPayload = unwrapDataEnvelope<unknown>(preparation.payload);
  ensure(
    isRecord(preparationPayload)
      && isRecord(preparationPayload.results)
      && typeof preparationPayload.results.preparation_token === "string",
    `Prediction preparation did not return a token: ${JSON.stringify(preparation.payload)}`,
  );
  const preparationToken = preparationPayload.results.preparation_token;
  const locks = await acquireModelCapacity();

  try {
    const outcome = await predictWithProductionModel({
      ...session,
      preparationToken,
    });
    logOutcome("prediction-capacity-saturation", outcome);
    ensure(outcome.outcome === "busy429", `Expected prediction capacity saturation to return 429, got ${outcome.httpStatus}`);

    return {
      name: "prediction-capacity-saturation",
      counts: summarizeOutcomes([outcome]),
      outcomes: [outcome],
    };
  } finally {
    await locks.release();
  }
}

async function runReusableBaseArtifactAdmissionTest() {
  await prepareParallelScenario("mixed-load");
  const session = await getLatestExperiment(PRODUCTION_STUDENT_USERNAME);
  await ensureMovingAverageTrainingRun(session);
  const initialPreparation = await prepareProductionModel(session);
  logOutcome("base-reusable-artifact-initial-prepare", initialPreparation);
  ensure(
    initialPreparation.outcome === "success",
    `Expected initial base production preparation to succeed, got ${initialPreparation.httpStatus}`,
  );
  const capacityHolds = await acquireModelCapacity(10_000);
  try {
    const outcome = await prepareProductionModel(session);
    logOutcome("base-reusable-completed-session", outcome);
    ensure(
      outcome.outcome === "success",
      `Expected completed-session metadata reuse to avoid new model work, got ${outcome.httpStatus}`,
    );
    const runtimeWhileReused = await fetchRuntimeInfo();
    ensure(
      Number(runtimeWhileReused?.modelOperations?.admission?.active) === MODEL_CONCURRENCY,
      "Completed-session reuse finished only after the capacity holds expired",
    );

    return {
      name: "base-reusable-completed-session",
      counts: summarizeOutcomes([outcome]),
      outcomes: [outcome],
    };
  } finally {
    await capacityHolds.release();
  }
}

async function runReusableEnsembleStillBehindCapacityTest() {
  await prepareParallelScenario("mixed-load");
  const session = await getLatestExperiment(PRODUCTION_STUDENT_USERNAME);
  await ensureWeightedAverageTrainingRun(session);
  const locks = await acquireModelCapacity();

  try {
    const outcome = await prepareProductionModel({
      ...session,
      modelType: "weighted_avg",
    });
    logOutcome("ensemble-reusable-artifact-behind-capacity", outcome);
    ensure(outcome.outcome === "busy429", `Expected ensemble production prepare to remain behind model capacity, got ${outcome.httpStatus}`);

    return {
      name: "ensemble-reusable-artifact-behind-capacity",
      counts: summarizeOutcomes([outcome]),
      outcomes: [outcome],
    };
  } finally {
    await locks.release();
  }
}

async function runPdfQueueTest() {
  await prepareReportBurstScenario();
  const sessions = await Promise.all(
    Array.from({ length: PDF_STUDENT_COUNT }, (_, index) =>
      getLatestExperiment(String(20246001 + index)),
    ),
  );
  sessions.forEach(({ username, experiment }) =>
    assertReportReadyExperimentShape({ username, experiment }),
  );

  const initialOutcomes = await Promise.all(sessions.map((session) => submitReport(session)));
  initialOutcomes.forEach((outcome) => logOutcome("pdf-initial", outcome));
  const initialCounts = summarizeOutcomes(initialOutcomes);
  const minBusy503 = Math.max(1, PDF_STUDENT_COUNT - PDF_CONCURRENCY);

  ensure(initialCounts.unexpected === 0, `PDF queue test had unexpected initial responses: ${initialCounts.unexpected}`);
  ensure(initialCounts.success >= 1, "PDF queue test expected at least one successful initial report");
  if (EXPECT_PDF_503) {
    ensure(
      initialCounts.busy503 >= minBusy503,
      `Expected at least ${minBusy503} initial PDF 503 responses, got ${initialCounts.busy503}`,
    );
  } else {
    ensure(
      initialCounts.success === PDF_STUDENT_COUNT && initialCounts.busy503 === 0,
      `Expected every PDF to succeed on its first attempt without 503, got ${JSON.stringify(initialCounts)}`,
    );
  }

  const retrySessions = sessions.filter((session) =>
    initialOutcomes.some(
      (outcome) => outcome.username === session.username && outcome.outcome === "busy503",
    ),
  );
  const retryOutcomes: RequestOutcome[] = [];
  for (const session of retrySessions) {
    const outcome = await submitReport(session);
    logOutcome("pdf-retry", outcome);
    retryOutcomes.push(outcome);
  }

  const retryCounts = summarizeOutcomes(retryOutcomes);
  ensure(retryCounts.unexpected === 0, `PDF queue test had unexpected retry responses: ${retryCounts.unexpected}`);
  ensure(retryCounts.busy503 === 0, `PDF queue retries should succeed sequentially`);
  ensure(retryCounts.success === retrySessions.length, `Expected all PDF retries to succeed`);

  return {
    name: EXPECT_PDF_503 ? "pdf-queue-503-and-retry" : "pdf-first-attempt-success",
    counts: {
      initial: initialCounts,
      retry: retryCounts,
    },
    outcomes: {
      initial: initialOutcomes,
      retry: retryOutcomes,
    },
  };
}

async function runFiftyStudentClassroomTest() {
  ensure(AUTO_PREPARE, "Classroom regression requires fresh students without seeded experiments");
  await prepareParallelScenario("start-only");
  const students = await Promise.all(Array.from({ length: 50 }, async (_, index) => {
    const username = String(20246001 + index);
    return { username, token: await loginStudent(username) };
  }));
  const created = await Promise.all(students.map(student => requestJson({
    pathname: "/api/v1/students/me/experiment-runs", method: "POST", token: student.token, body: {},
  })));
  ensure(created.every(result => result.status === 201),
    `Every student must create on the first attempt: ${JSON.stringify(created.filter(result => result.status !== 201))}`);
  const sessions = students.map((student, index) => ({
    ...student, experimentId: unwrapDataEnvelope<ExperimentRecord>(created[index]!.payload).experiment_id,
  }));
  ensure(new Set(sessions.map(session => session.experimentId)).size === 50, "Creation returned duplicate experiment IDs");

  const questionSets = await Promise.all((["model", "plan"] as const).map(async kind => {
    const response = await requestJson({ pathname: `/api/v1/quizzes/${kind}/questions`, token: students[0]!.token });
    const questions = unwrapDataEnvelope<Array<{ question_id: number }>>(response.payload);
    ensure(response.ok && Array.isArray(questions) && questions.length > 0, `Missing ${kind} quiz fixtures`);
    return { kind, questions };
  }));
  const answers = questionSets.flatMap(set => set.questions.map(question => ({
    question_id: question.question_id, submitted_answer: ["A"],
  })));
  const submitted = await Promise.all(sessions.map(session => requestJson({
    pathname: "/api/v1/quizzes/answers", method: "POST", token: session.token,
    body: { experiment_id: session.experimentId, answers },
  })));
  ensure(submitted.every(result => result.status === 201), "All 50 students must persist both quizzes before preview");

  // Import the production orchestration so this test cannot drift back to a
  // convenient request shape that bypasses the report page's actual fan-out.
  const reads: Array<{ status: number; pathname: string }> = [];
  const previews = await Promise.all(sessions.map(session => loadReportPreviewEvidence(
    session.experimentId,
    async <T>(pathname: string, options?: { timeoutMs: number }): Promise<T> => {
      const response = await requestJson({ pathname: `/api/v1${pathname}`, token: session.token, ...options });
      reads.push({ status: response.status, pathname });
      ensure(response.ok, `Preview read failed: ${response.status} ${pathname}`);
      return unwrapDataEnvelope<T>(response.payload);
    },
  )));
  // Observability is optional in the UI, but degradation must fail this success
  // regression instead of silently turning a DB capacity regression green.
  ensure(reads.length === 150 && reads.every(read => read.status === 200), `Preview failures: ${JSON.stringify(reads.filter(read => read.status !== 200))}`);
  for (const preview of previews) {
    for (const { kind, questions } of questionSets) {
      const results = preview.quizResults[kind];
      ensure(results.length === questions.length && questions.every(question =>
        results.some(result => result.question_id === question.question_id && result.submitted_answer.includes("A"))),
      `Preview lost submitted ${kind} quiz evidence`);
    }
  }

  const repeatedToken = await loginStudent("20246051");
  const repeated = await Promise.all(Array.from({ length: 50 }, () => requestJson({
    pathname: "/api/v1/students/me/experiment-runs", method: "POST", token: repeatedToken, body: {},
  })));
  ensure(repeated.filter(result => result.status === 201).length === 1
    && repeated.filter(result => result.status === 409).length === 49,
  "One student's 50 concurrent creates must have exactly one winner and 49 conflicts");
  const stored = await Promise.all([...students, { token: repeatedToken }].map(student => listExperiments(student.token)));
  ensure(stored.every(experiments => experiments.length === 1), "Every student must own exactly one experiment");

  const summary = { name: "classroom-50-create-and-preview", created: 50, submittedQuizzes: 100,
    previews: previews.length, evidenceReads: reads.length, firstAttemptReadFailures: 0,
    sameStudentCreates: { success201: 1, conflict409: 49 }, dbConnectionLimit: DB_CONNECTION_LIMIT };
  console.log(`[classroom] ${JSON.stringify(summary)}`);
  return summary;
}

async function runClassroomLoadTests(backend: BackendChildProcess | null) {
  ensure(AUTO_PREPARE && backend?.pid, 'Mixed load requires fresh fixtures and a backend owned by this runner.');
  ensure(PDF_STUDENT_COUNT <= 10, 'Mixed load reserves the first 10 students for PDF submissions.');
  const trainingCount = parsePositiveInteger(process.env.E2E_CLASSROOM_TRAINING_STUDENTS ?? '4', 'E2E_CLASSROOM_TRAINING_STUDENTS');
  const predictionCount = parsePositiveInteger(process.env.E2E_CLASSROOM_PREDICTION_STUDENTS ?? '2', 'E2E_CLASSROOM_PREDICTION_STUDENTS');
  ensure(trainingCount <= 20 && predictionCount <= 20, 'Mixed load has 20 training and 20 prediction fixtures.');
  const mysql = await import(pathToFileURL(path.join(BE_DIR, 'node_modules/mysql2/promise.js')).href);
  const { buildMigrationDatabaseOptions } = await import(pathToFileURL(path.join(BE_DIR, 'scripts/migration-database.ts')).href);
  const allowRejections = process.env.E2E_CLASSROOM_ALLOW_REJECTIONS === '1';
  const phaseResults = [];

  // Re-seed each phase: otherwise the second phase would mostly measure cached sessions.
  for (const mode of ['isolated-cohorts', 'mixed'] as const) {
    await prepareParallelScenario('mixed-load');
    await runSubcommand({ label: 'classroom-report-fixtures', cwd: BE_DIR,
      args: ['run', 'scripts/seed-parallel-report-burst.ts', '--force'],
      env: { E2E_PDF_BURST_STUDENT_COUNT: String(PDF_STUDENT_COUNT) } });
    const training = await Promise.all(Array.from({ length: trainingCount }, (_, i) => getLatestExperiment(String(20246011 + i))));
    const prediction = await Promise.all(Array.from({ length: predictionCount }, (_, i) => getLatestExperiment(String(20246031 + i))));
    const reports = await Promise.all(Array.from({ length: PDF_STUDENT_COUNT }, (_, i) => getLatestExperiment(String(20246001 + i))));
    const prepared = [];
    for (const session of prediction) {
      await ensureMovingAverageTrainingRun(session);
      const outcome = await prepareProductionModel(session);
      const preparation = parseProductionPreparationSession(outcome.payload);
      ensure(outcome.outcome === 'success' && preparation?.preparationToken, 'Prediction fixture could not be prepared');
      prepared.push({ ...session, preparationToken: preparation.preparationToken });
    }
    reports.forEach(session => assertReportReadyExperimentShape(session));
    const jobs = [
      ...training.map((session, i) => ({ kind: i % 2 === 0 ? 'train-ma' : 'train-lstm',
        run: () => submitGuidedTraining({ ...session, modelType: i % 2 === 0 ? 'ma' : 'lstm',
          body: i % 2 === 0 ? modelTrainingBody(session.experimentId) : {
            experiment_id: session.experimentId, lstmFeatures: '[]', lstmTargetFeature: '销售数量', lstmNormalization: 'minmax',
          } }) })),
      ...prepared.map(session => ({ kind: 'predict-ma', run: () => predictWithProductionModel(session) })),
      ...reports.map(session => ({ kind: 'pdf', run: () => submitReport(session) })),
    ];
    const sampleProcessTree = createProcessTreeSampler(backend.pid);
    const connection = await mysql.default.createConnection(buildMigrationDatabaseOptions());
    const samples: Array<{ elapsedMs: number; resources: Awaited<ReturnType<typeof sampleProcessTree>>; runtime: RuntimeInfo | null; database: unknown }> = [];
    const sampleErrors: string[] = [];
    const started = performance.now();
    let monitoring = true;
    const sample = async () => {
      try {
        const [resources, runtime, database] = await Promise.all([
          sampleProcessTree(), fetchRuntimeInfo(),
          connection.query({ sql: `SELECT COUNT(*) AS connections,
            COALESCE(SUM(COMMAND <> 'Sleep'), 0) AS active_connections,
            COALESCE(SUM(LOWER(COALESCE(STATE, '')) LIKE '%lock%'), 0) AS lock_wait_states
            FROM information_schema.PROCESSLIST WHERE DB = ? AND ID <> CONNECTION_ID()`,
            values: [process.env.DB_DATABASE], timeout: 2000 }).then(([rows]: [unknown]) => rows),
        ]);
        ensure(runtime, "Runtime telemetry was unavailable during sampling");
        samples.push({ elapsedMs: performance.now() - started, resources, runtime, database });
      } catch (error) { sampleErrors.push(error instanceof Error ? error.message : String(error)); }
    };
    await sample();
    const monitor = (async () => { while (monitoring) { await delay(250); if (monitoring) await sample(); } })();
    const outcomes: Array<{ kind: string; httpStatus: number; outcome: OutcomeKind; elapsedMs: number; error?: string }> = [];
    const requestTimings: NonNullable<typeof classroomRequestTimings> = [];
    classroomRequestTimings = requestTimings;
    const execute = async (job: typeof jobs[number]) => {
      const start = performance.now();
      try {
        const outcome = await job.run();
        outcomes.push({ kind: job.kind, httpStatus: outcome.httpStatus, outcome: outcome.outcome, elapsedMs: performance.now() - start,
          ...(outcome.outcome === 'unexpected' || outcome.outcome === 'conflict409' ? { error: JSON.stringify(outcome.payload) } : {}) });
      } catch (error) {
        outcomes.push({ kind: job.kind, httpStatus: 0, outcome: 'unexpected', elapsedMs: performance.now() - start,
          error: error instanceof Error ? error.message : String(error) });
      }
    };
    let phaseError: string | null = null;
    try {
      if (mode === 'mixed') {
        await Promise.all(jobs.map(execute));
      } else {
        for (const cohort of [['train-ma', 'train-lstm'], ['predict-ma'], ['pdf']]) {
          await Promise.all(jobs.filter(job => cohort.includes(job.kind)).map(execute));
        }
      }
      await waitForModelRuntime(runtime => Number(runtime.modelOperations?.admission?.active) === 0
        && Number(runtime.modelExecutionLocks?.active) === 0
        && Number(runtime.pdfQueue?.activeJobs) === 0 && Number(runtime.pdfQueue?.pendingJobs) === 0, 'all model and PDF work to drain');
      await sample();
    } catch (error) {
      phaseError = error instanceof Error ? error.message : String(error);
    } finally {
      classroomRequestTimings = null;
      monitoring = false;
      await monitor;
      await connection.end();
    }
    const elapsedMs = performance.now() - started;
    const statistics = Object.fromEntries([...new Set(jobs.map(job => job.kind))].map(kind => {
      const rows = outcomes.filter(outcome => outcome.kind === kind);
      return [kind, { counts: summarizeOutcomes(rows),
        successLatencyMs: latencySummary(rows.filter(row => row.outcome === 'success').map(row => row.elapsedMs)),
        rejectedLatencyMs: latencySummary(rows.filter(row => row.outcome !== 'success').map(row => row.elapsedMs)) }];
    }));
    const overlapSamples = samples.filter(sample => Number(sample.runtime?.modelOperations?.admission?.active) > 0
      && Number(sample.runtime?.pdfQueue?.activeJobs) > 0).length;
    const summary = { mode, elapsedMs, statistics, outcomes, requestTimings, samples, sampleErrors, overlapSamples, phaseError,
      peakTreeRssMiB: Math.max(...samples.map(sample => sample.resources.treeRssMiB)),
      peakObservedCpuCores: Math.max(...samples.map(sample => sample.resources.cpuCores ?? 0)),
      resourceNotes: 'Linux process-tree RSS sums include shared pages; CPU sampling can miss short-lived processes. Database connection/lock-state counts are sampled for the test schema, not lock-wait durations. Setup and prediction preparation are outside measured phases.' };
    await writeFile(path.join(ARTIFACTS_DIR, `classroom-${mode}.json`), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(`[classroom] ${mode} ${JSON.stringify({ elapsedMs, statistics, peakTreeRssMiB: summary.peakTreeRssMiB, overlapSamples })}`);
    ensure(phaseError === null, `Classroom phase did not drain: ${phaseError}`);
    ensure(sampleErrors.length === 0 && samples.length > 0, `Resource sampling failed: ${sampleErrors.join('; ')}`);
    ensure(outcomes.every(outcome => !['unexpected', 'conflict409'].includes(outcome.outcome)), `Unexpected mixed-load failures: ${JSON.stringify(outcomes)}`);
    ensure(allowRejections || outcomes.every(outcome => outcome.outcome === 'success'),
      'Classroom work was rejected; set E2E_CLASSROOM_ALLOW_REJECTIONS=1 only for deliberate overload measurements.');
    ensure(mode !== 'mixed' || overlapSamples > 0, 'No simultaneous model/PDF work was observed; this is not a valid mixed-load measurement.');
    phaseResults.push(summary);
  }
  return phaseResults;
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log(`
Usage:
  bun run test:e2e:concurrency
  bun run test:e2e:concurrency:protocols
  bun run test:e2e:concurrency:classroom
  bun run test:e2e:concurrency:capacity
  bun run test:e2e:concurrency:model
  bun run test:e2e:concurrency:pdf
  bun run test:e2e:concurrency:mixed

The default command runs protocols and the 50-student creation/preview regression.
The former misleading all mode is now called protocols. It checks controlled
rejection/recovery, not classroom capacity. classroom uses real HTTP creation,
submitted quiz evidence and the production report preview helper, with DB=40.
The opt-in mixed suite compares fresh isolated cohorts with concurrent MA/LSTM
training, MA prediction and PDF work. Linux /proc and an owned backend are required.
Mixed defaults: 6 model slots, 2 PDF slots, 60s PDF queue, 4 training / 2 prediction / 4 report students.
  E2E_CLASSROOM_TRAINING_STUDENTS=4 (maximum 20)
  E2E_CLASSROOM_PREDICTION_STUDENTS=2 (maximum 20)
  E2E_CLASSROOM_ALLOW_REJECTIONS=1 (opt in only for deliberate overload measurements)
  E2E_CONCURRENCY_ARTIFACTS_DIR=/path/to/run-artifacts

This API-level suite starts exactly one process-coordinated backend by default:
  E2E_CONCURRENCY_MODEL_JOBS=2
  E2E_CONCURRENCY_PDF_JOBS=1
  E2E_CONCURRENCY_PDF_QUEUE_TIMEOUT_MS=1
  E2E_CONCURRENCY_BACKEND_PORT=24108

Every mode writes test data and may rebuild fixtures. It requires:
  E2E_ALLOW_DB_RESET=1
  DB_DATABASE=fz_e2e_unique_id (or another allowed disposable test name)

The controlled limits keep the suite deterministic on both local development
machines and larger 64-core servers.

For 64-core server pressure runs, set:
  E2E_CONCURRENCY_MODEL_JOBS=50
  E2E_CONCURRENCY_MODEL_CAPACITY_REQUESTS=100
  E2E_CONCURRENCY_MODEL_CAPACITY_HOLD_MS=3000
  E2E_CONCURRENCY_PDF_JOBS=12
  E2E_CONCURRENCY_PDF_STUDENTS=50
  E2E_CONCURRENCY_PDF_QUEUE_TIMEOUT_MS=60000
  E2E_CONCURRENCY_EXPECT_PDF_503=0
  DB_CONNECTION_LIMIT=64
`);
    return;
  }

  const suite = parseSuiteName();
  assertSafeE2EDatabaseMutation();
  await mkdir(ARTIFACTS_DIR, { recursive: true });

  const backend = await startBackend(suite);
  try {
    const runtimeInfo = await waitForBackend();
    validateRuntimeInfo(runtimeInfo, suite);

    console.log(`[concurrency] suite=${suite}`);
    console.log(`[concurrency] backend=${BACKEND_ORIGIN}`);
    console.log(`[concurrency] systemParallelism=${String(runtimeInfo.concurrency?.systemParallelism)}`);
    console.log(`[concurrency] maxConcurrentModelJobs=${MODEL_CONCURRENCY}`);
    console.log(`[concurrency] modelCapacityRequests=${MODEL_CAPACITY_REQUESTS}`);
    console.log(`[concurrency] maxConcurrentPdfJobs=${PDF_CONCURRENCY}`);
    console.log(`[concurrency] pdfQueueTimeoutMs=${PDF_QUEUE_TIMEOUT_MS}`);

    const results = [];
    if (suite === "mixed") results.push(...await runClassroomLoadTests(backend));
    if (suite === "classroom") results.push(await runFiftyStudentClassroomTest());
    if (suite === "protocols" || suite === "model" || suite === "capacity") {
      results.push(await runModelCapacityTest());
    }
    if (suite === "protocols" || suite === "model") {
      results.push(await runTrainingCapacitySaturationTest());
      results.push(await runExecutionLockConflictTest());
      results.push(await runProductionPrepareCapacitySaturationTest());
      results.push(await runPredictionCapacitySaturationTest());
      results.push(await runReusableBaseArtifactAdmissionTest());
      results.push(await runReusableEnsembleStillBehindCapacityTest());
    }
    if (suite === "protocols" || suite === "pdf") {
      results.push(await runPdfQueueTest());
    }

    const summary = {
      generatedAt: new Date().toISOString(),
      suite,
      backendOrigin: BACKEND_ORIGIN,
      runtimeInfo,
      config: {
        modelConcurrency: MODEL_CONCURRENCY,
        modelCapacityRequests: MODEL_CAPACITY_REQUESTS,
        modelCapacityHoldMs: MODEL_CAPACITY_HOLD_MS,
        pdfConcurrency: PDF_CONCURRENCY,
        pdfStudentCount: PDF_STUDENT_COUNT,
        pdfQueueTimeoutMs: PDF_QUEUE_TIMEOUT_MS,
        pdfGenerationTimeoutMs: PDF_GENERATION_TIMEOUT_MS,
      },
      results,
    };

    await writeFile(
      path.join(ARTIFACTS_DIR, `${suite}-summary.json`),
      `${JSON.stringify(summary, null, 2)}\n`,
      "utf8",
    );

    console.log(`[concurrency] completed suite=${suite}`);
  } finally {
    await stopBackend(backend);
  }
}

await main();
