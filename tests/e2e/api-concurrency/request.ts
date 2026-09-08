import { getTimeoutForEndpoint } from "../../../src/utils/apiClient";

export interface JsonRequestInput {
  pathname: string;
  method?: "GET" | "POST";
  token?: string;
  body?: unknown;
  timeoutMs?: number;
}

export interface RequestTiming {
  pathname: string;
  httpStatus: number;
  elapsedMs: number;
}

export function createJsonRequester(options: {
  origin: string;
  defaultTimeoutMs: number;
  browserTimeouts: boolean;
  onTiming?: (timing: RequestTiming) => void;
}) {
  return async (input: JsonRequestInput) => {
    const controller = new AbortController();
    // Classroom success must fit the real page's per-endpoint budgets. The
    // configurable long default is only for protocol/mixed-load measurements;
    // explicit page overrides (e.g. observability's 5s) still take precedence.
    const timeoutMs = input.timeoutMs ?? (options.browserTimeouts
      ? getTimeoutForEndpoint(input.pathname)
      : options.defaultTimeoutMs);
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await fetch(new URL(input.pathname, options.origin), {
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
      options.onTiming?.({ pathname: input.pathname, httpStatus: response.status, elapsedMs });
      return { status: response.status, ok: response.ok, payload, elapsedMs };
    } catch (error) {
      options.onTiming?.({ pathname: input.pathname, httpStatus: 0, elapsedMs: Date.now() - startedAt });
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  };
}
