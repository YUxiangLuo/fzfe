import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { apiClient } from "../utils/apiClient";
import { loadReportPreviewEvidence } from "../views/shiyan/services/reportPreviewEvidence";
import { createJsonRequester, type JsonRequestInput } from "../../tests/e2e/api-concurrency/request";

const originalFetch = globalThis.fetch;
const originalSetTimeout = globalThis.setTimeout;
const originalClearTimeout = globalThis.clearTimeout;
const timers: Array<{ callback: () => void; timeoutMs: number | undefined }> = [];
const fetchMock = mock<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
const clearTimeoutMock = mock(() => {});
const onTiming = mock(() => {});
const request = createJsonRequester({
  origin: "http://localhost",
  // An operator increasing the protocol budget must not weaken classroom acceptance.
  defaultTimeoutMs: 1_800_000,
  browserTimeouts: true,
  onTiming,
});

beforeEach(() => {
  timers.length = 0;
  fetchMock.mockReset().mockImplementation(async (url) => new Response(JSON.stringify(
    String(url).includes("/observability") ? { models: { ma: { method_name: "MA" } } } : [],
  )));
  clearTimeoutMock.mockClear();
  onTiming.mockClear();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  globalThis.setTimeout = ((callback: () => void, timeoutMs?: number) => {
    timers.push({ callback, timeoutMs });
    return timers.length;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = clearTimeoutMock as unknown as typeof clearTimeout;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.setTimeout = originalSetTimeout;
  globalThis.clearTimeout = originalClearTimeout;
});

test.each([
  ["POST", "/students/me/experiment-runs"],
  ["POST", "/sessions"],
  ["POST", "/quizzes/answers"],
  ["GET", "/students/me/experiment-runs"],
  ["GET", "/quizzes/model/questions"],
  ["GET", "/quizzes/plan/questions"],
  ["GET", "/quizzes/model/results?experiment_id=17"],
  ["GET", "/quizzes/plan/results?experiment_id=17"],
] as const)("classroom %s %s has the same 10s deadline as the browser", async (method, pathname) => {
  const body = method === "POST" ? {} : undefined;
  await request({ pathname: `/api/v1${pathname}`, method, body, token: "student-token" });
  if (method === "POST") await apiClient.post(pathname, body);
  else await apiClient.get(pathname);

  expect(timers.map(timer => timer.timeoutMs)).toEqual([10_000, 10_000]);
  expect(clearTimeoutMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
    method, headers: { Authorization: "Bearer student-token" },
    ...(body === undefined ? {} : { body: "{}" }),
  });
});

const readEvidence = async <T>(pathname: string, options?: { timeoutMs: number }): Promise<T> => {
  const response = await request({ pathname: `/api/v1${pathname}`, ...options });
  if (!response.ok) throw new Error(`Evidence HTTP ${response.status}`);
  return response.payload as T;
};

test("both preview readers use 10s for each quiz and the explicit 5s observability override", async () => {
  const classroomPreview = await loadReportPreviewEvidence(17, readEvidence);
  const browserPreview = await loadReportPreviewEvidence(17, apiClient.get);

  expect(classroomPreview).toEqual(browserPreview);
  expect(classroomPreview.modelObservability).toEqual({ ma: { method_name: "MA" } });
  expect(timers.map(timer => timer.timeoutMs)).toEqual([10_000, 10_000, 5_000, 10_000, 10_000, 5_000]);
});

test.each(["headers", "body"])("an evidence %s timeout fails the preview instead of continuing to the next quiz", async (phase) => {
  fetchMock.mockImplementation((_url, init) => {
    const signal = init!.signal!;
    if (phase === "headers") {
      return new Promise<Response>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
    return Promise.resolve(new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
      },
    })));
  });

  const preview = loadReportPreviewEvidence(17, readEvidence);
  await Promise.resolve(); // Let the body reader attach before aborting it.
  expect(timers[0]?.timeoutMs).toBe(10_000);
  timers[0]!.callback();
  await expect(preview).rejects.toMatchObject({ name: "AbortError" });

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(onTiming).toHaveBeenCalledWith({
    pathname: "/api/v1/quizzes/model/results?experiment_id=17", httpStatus: 0, elapsedMs: expect.any(Number),
  });
  expect(clearTimeoutMock).toHaveBeenCalledTimes(1);
});

test.each([
  { pathname: "/api/v1/models/ma/predict" },
  { pathname: "/api/v1/experiment-runs/17/report", method: "POST", body: {} },
] satisfies JsonRequestInput[])("protocol and mixed-load requests keep the configurable long budget: %j", async (input) => {
  const protocolRequest = createJsonRequester({
    origin: "http://localhost", defaultTimeoutMs: 180_000, browserTimeouts: false,
  });
  await protocolRequest(input);
  await protocolRequest({ ...input, timeoutMs: 5_000 });

  expect(timers.map(timer => timer.timeoutMs)).toEqual([180_000, 5_000]);
});
