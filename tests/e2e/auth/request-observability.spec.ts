import { expect, test, type APIRequestContext } from "@playwright/test";

const BACKEND_PORT = process.env.E2E_BACKEND_PORT ?? "54127";
const BACKEND_ORIGIN =
  process.env.E2E_BACKEND_ORIGIN ?? `http://127.0.0.1:${BACKEND_PORT}`;
const REQUEST_ID_PATTERN = /^(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/;

interface RequestMetrics {
  activeRequests: number;
  totalRequests: number;
  completedRequests: number;
  methods: Record<string, number> & { GET: number };
  statusClasses: Record<string, number> & {
    "2xx": number;
    "4xx": number;
    "5xx": number;
  };
  latencyMs: {
    count: number;
    total: number;
    average: number;
    max: number;
  };
}

async function loadRequestMetrics(request: APIRequestContext): Promise<RequestMetrics> {
  const response = await request.get(`${BACKEND_ORIGIN}/api/v1/runtime-info`);
  expect(response.ok()).toBeTruthy();
  const payload = await response.json() as { data: { requests: RequestMetrics } };
  return payload.data.requests;
}

function requestId(response: { headers(): Record<string, string> }): string {
  const value = response.headers()["x-request-id"];
  if (!value) throw new Error("Missing X-Request-ID response header");
  expect(value).toMatch(REQUEST_ID_PATTERN);
  return value;
}

test.describe("request observability e2e", () => {
  test("echoes trusted request ids and replaces malformed values", async ({ request }) => {
    const trustedUppercase = "ABCDEF0123456789ABCDEF0123456789";
    const trusted = await request.get(`${BACKEND_ORIGIN}/api/v1/health`, {
      headers: { "X-Request-ID": trustedUppercase },
    });
    expect(trusted.ok()).toBeTruthy();
    expect(requestId(trusted)).toBe(trustedUppercase.toLowerCase());

    const malformed = await request.get(`${BACKEND_ORIGIN}/api/v1/health`, {
      headers: { "X-Request-ID": "browser-controlled-request-id" },
    });
    const malformedReplacement = requestId(malformed);
    expect(malformedReplacement).not.toBe("browser-controlled-request-id");

    const generated = await request.get(`${BACKEND_ORIGIN}/api/v1/health`);
    expect(requestId(generated)).not.toBe(malformedReplacement);
  });

  test("keeps correlation and CORS exposure on authentication errors", async ({ request }) => {
    const response = await request.get(`${BACKEND_ORIGIN}/api/v1/client-config`, {
      headers: { Origin: "http://frontend.e2e.test" },
    });

    expect(response.status()).toBe(401);
    requestId(response);
    expect(response.headers()["access-control-allow-origin"]).toBe("http://frontend.e2e.test");
    expect(response.headers()["access-control-expose-headers"]?.toLowerCase())
      .toContain("x-request-id");
    await expect(response.json()).resolves.toMatchObject({ error: expect.any(String) });
  });

  test("runtime metrics account for successful and rejected requests", async ({ request }) => {
    const before = await loadRequestMetrics(request);

    const success = await request.get(`${BACKEND_ORIGIN}/api/v1/health`);
    expect(success.status()).toBe(200);
    requestId(success);

    const rejected = await request.get(`${BACKEND_ORIGIN}/api/v1/client-config`);
    expect(rejected.status()).toBe(401);
    requestId(rejected);

    const after = await loadRequestMetrics(request);

    // The second runtime-info request is active while taking its own snapshot.
    // The first snapshot and both probe requests must already be completed.
    expect(after.totalRequests - before.totalRequests).toBe(3);
    expect(after.completedRequests - before.completedRequests).toBe(3);
    expect(after.methods.GET - before.methods.GET).toBe(3);
    expect(after.statusClasses["2xx"] - before.statusClasses["2xx"]).toBe(2);
    expect(after.statusClasses["4xx"] - before.statusClasses["4xx"]).toBe(1);
    expect(after.statusClasses["5xx"] - before.statusClasses["5xx"]).toBe(0);
    expect(after.latencyMs.count).toBe(after.completedRequests);
    expect(after.latencyMs.total).toBeGreaterThanOrEqual(before.latencyMs.total);
    expect(after.latencyMs.max).toBeGreaterThanOrEqual(0);
    expect(after.activeRequests).toBeGreaterThanOrEqual(1);
  });
});
