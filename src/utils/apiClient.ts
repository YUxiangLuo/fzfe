import { MODEL_HTTP_TIMEOUT_CONTRACT } from "../generated/model-http-timeouts";
import {
  clearSessionAndRedirect,
  getStoredToken,
} from "./session";

export const API_BASE_URL = import.meta.env.VITE_API_URL?.trim() || "/api/v1";

export interface ApiRequestOptions extends RequestInit {
  /**
   * Override the endpoint-derived timeout. Use null to disable frontend timeout
   * for a specific request while still preserving external AbortSignal support.
   */
  timeoutMs?: number | null;
}

export const MODEL_API_TIMEOUTS = {
  METADATA: MODEL_HTTP_TIMEOUT_CONTRACT.model.metadataBrowserRequestTimeoutMs,
  EXECUTION: MODEL_HTTP_TIMEOUT_CONTRACT.model.browserRequestTimeoutMs,
  // Prediction has the same per-call backend deadline even though its Python
  // process normally uses the shorter configured prediction timeout.
  PREDICTION: MODEL_HTTP_TIMEOUT_CONTRACT.model.browserRequestTimeoutMs,
  ADF: MODEL_HTTP_TIMEOUT_CONTRACT.adf.browserRequestTimeoutMs,
} as const;

export class ApiTimeoutError extends Error {
  readonly code = 'CLIENT_TIMEOUT';

  constructor(public readonly timeoutMs: number) {
    super(`请求超时（${timeoutMs / 1000}秒），请检查网络连接后重试`);
    this.name = 'ApiTimeoutError';
  }
}

export class ApiNetworkError extends Error {
  readonly code = 'CLIENT_NETWORK_ERROR';

  constructor() {
    super('网络连接失败，请检查网络连接后重试');
    this.name = 'ApiNetworkError';
  }
}

export interface ApiResponseError extends Error {
  status: number;
  payload: unknown;
  /** Correlates the browser failure with nginx and backend structured logs. */
  requestId?: string;
}

const RESPONSE_REQUEST_ID_PATTERN =
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i;

const getResponseRequestId = (response: Response): string | undefined => {
  const candidate = response.headers.get("X-Request-ID")?.trim();
  return candidate && RESPONSE_REQUEST_ID_PATTERN.test(candidate)
    ? candidate.toLowerCase()
    : undefined;
};

const createApiResponseError = (
  message: string,
  status: number,
  payload: unknown,
  requestId?: string,
): ApiResponseError => {
  const diagnosticMessage = requestId
    ? `${message}（请求编号：${requestId}）`
    : message;
  const error = new Error(diagnosticMessage) as ApiResponseError;
  error.status = status;
  error.payload = payload;
  if (requestId) error.requestId = requestId;
  return error;
};

const BASE_URL = API_BASE_URL;

const normalizeRequestError = (error: unknown): unknown => {
  if (
    error instanceof TypeError
    && /failed to fetch|networkerror|network request failed|load failed/i.test(error.message)
  ) {
    return new ApiNetworkError();
  }
  return error;
};

/**
 * 根据API端点自动确定超时时间
 * @param endpoint - API端点路径
 * 同时供 API 级课堂回归使用，避免测试预算比实际浏览器宽松。
 * @returns 超时时间（毫秒）；禁用超时须由调用方显式传入 null。
 */
export const getTimeoutForEndpoint = (endpoint: string): number => {
  const lowerEndpoint = endpoint.toLowerCase();

  // 模型元数据请求、长执行请求和预测分别使用明确的有限预算。
  if (lowerEndpoint.includes('/models/')) {
    if (
      /\/production-preparation\/sessions$/.test(lowerEndpoint)
      || /\/production-preparation\/sessions\/[^/]+\/steps\/[^/]+\/run$/.test(lowerEndpoint)
      // Guided session creation loads/serializes the full dataset and shares the
      // same long backend deadline as a training step; keep it off the shorter
      // generated metadata budget even if a caller forgets an explicit timeout.
      || /\/guided-training\/sessions$/.test(lowerEndpoint)
      || /\/guided-training\/sessions\/[^/]+\/steps\/[^/]+\/run$/.test(lowerEndpoint)
    ) {
      return MODEL_API_TIMEOUTS.EXECUTION;
    }
    if (lowerEndpoint.includes('/predict')) {
      return MODEL_API_TIMEOUTS.PREDICTION;
    }
    return MODEL_API_TIMEOUTS.METADATA;
  }

  // ADF检验会拉起 Python 进程，真实数据集下可能超过默认 CRUD 超时
  if (lowerEndpoint.includes('/tools/adf')) {
    return MODEL_API_TIMEOUTS.ADF;
  }

  // 模型预测 - 后端 60 秒预算外保留网络与响应解析余量
  if (lowerEndpoint.includes('/predict') || lowerEndpoint.includes('/forecast')) {
    return 75000;
  }

  // 生产计划计算 - 60秒（复杂的优化算法）
  if (lowerEndpoint.includes('/production/') && lowerEndpoint.includes('/calculate')) {
    return 60000;
  }

  // 报告提交 - 需要后端生成 PDF，可能排队等待
  if (/\/experiment-runs\/\d+\/report$/.test(lowerEndpoint)) {
    return 120000;
  }

  // 文件上传（CSV导入等）- 30秒
  if (lowerEndpoint.includes('/upload') || lowerEndpoint.includes('/import')) {
    return 30000;
  }

  // 数据加载（历史数据、销售数据等）- 15秒
  if (
    lowerEndpoint.includes('/datasets/') ||
    lowerEndpoint.includes('/sales') ||
    lowerEndpoint.includes('/historical')
  ) {
    return 15000;
  }

  // 普通CRUD操作 - 10秒
  return 10000;
};

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const createBaseUrl = (): URL => {
  if (/^https?:\/\//i.test(BASE_URL)) {
    return new URL(BASE_URL);
  }

  const origin = typeof window !== "undefined" && window.location.origin
    ? window.location.origin
    : "http://localhost";

  return new URL(BASE_URL, `${origin.replace(/\/+$/, "")}/`);
};

const buildUrl = (endpoint: string): string => {
  const base = createBaseUrl();
  const [rawPath = "", ...queryParts] = endpoint.split("?");
  const rawQuery = queryParts.length > 0 ? queryParts.join("?") : "";

  const encodedPath = rawPath
    .split("/")
    .map((segment, index) => {
      if (segment === "" && index === 0) return ""; // keep leading slash
      const decoded = safeDecode(segment);
      return decoded === "" ? "" : encodeURIComponent(decoded);
    })
    .join("/");

  const normalizedPath = encodedPath.replace(/^\/+/, "");
  if (normalizedPath.length > 0) {
    const basePath = base.pathname.replace(/\/+$/, "");
    base.pathname = `${basePath}/${normalizedPath}`;
  } else {
    base.pathname = base.pathname.replace(/\/+$/, "");
  }

  if (rawQuery) {
    base.search = rawQuery.startsWith("?") ? rawQuery : `?${rawQuery}`;
  } else {
    base.search = "";
  }

  return base.toString();
};

interface RequestAbortContext {
  signal: AbortSignal;
  cleanup: () => void;
  getTimeoutError: () => ApiTimeoutError | null;
}

const createRequestAbortContext = (timeout: number, externalSignal?: AbortSignal): RequestAbortContext => {
  const controller = new AbortController();
  let timeoutError: ApiTimeoutError | null = null;

  const abortFromExternalSignal = () => {
    if (controller.signal.aborted) return;
    controller.abort(externalSignal?.reason);
  };

  const timeoutId = setTimeout(() => {
    if (controller.signal.aborted) return;
    timeoutError = new ApiTimeoutError(timeout);
    controller.abort(timeoutError);
  }, timeout);

  if (externalSignal) {
    if (externalSignal.aborted) {
      abortFromExternalSignal();
    } else {
      externalSignal.addEventListener("abort", abortFromExternalSignal, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", abortFromExternalSignal);
    },
    getTimeoutError: () => timeoutError,
  };
};

const unwrapSuccessPayload = <T = unknown>(payload: unknown): T => {
  if (payload !== null && typeof payload === "object") {
    const payloadRecord = payload as Record<string, unknown>;
    const keys = Object.keys(payloadRecord);

    // Only auto-unwrap when the payload is exactly { data: ... }.
    // Preserve envelopes like { data, pagination } to avoid losing metadata.
    if (keys.length === 1 && keys[0] === "data") {
      return payloadRecord.data as T;
    }
  }
  return payload as T;
};

const parseZodIssueMessages = (message: string): string | null => {
  try {
    const parsed = JSON.parse(message);
    if (!Array.isArray(parsed)) return null;

    const messages = parsed
      .map((issue) => {
        if (issue && typeof issue === "object") {
          const maybeMessage = (issue as Record<string, unknown>).message;
          return typeof maybeMessage === "string" ? maybeMessage.trim() : "";
        }
        return "";
      })
      .filter((text): text is string => text.length > 0);

    return messages.length > 0 ? [...new Set(messages)].join("；") : null;
  } catch {
    return null;
  }
};

const getNestedErrorMessage = (value: unknown): string | null => {
  if (typeof value === "string") return value;
  if (value === null || typeof value !== "object") return null;

  const message = (value as Record<string, unknown>).message;
  if (typeof message !== "string") return null;

  return parseZodIssueMessages(message) ?? message;
};

const CURRENT_PASSWORD_MISMATCH_MESSAGE = "当前密码错误";

const isCurrentPasswordMismatchResponse = (
  response: Response,
  endpoint: string,
  parsedBody: unknown,
): boolean => {
  if (response.status !== 401 || endpoint.split("?", 1)[0] !== "/users/me/password") {
    return false;
  }

  if (response.headers.has("WWW-Authenticate")) {
    return false;
  }

  // The authenticated change-password route uses this exact structured error
  // only after JWT verification succeeds. Hono's JWT middleware instead returns
  // a plain "Unauthorized" response with a WWW-Authenticate header. Preserve the
  // session only for the narrow, documented business error and fail closed for
  // every other 401 so an expired/invalid token still signs the user out.
  return (
    parsedBody !== null
    && typeof parsedBody === "object"
    && (parsedBody as Record<string, unknown>).error === CURRENT_PASSWORD_MISMATCH_MESSAGE
  );
};

const handleResponse = async <T = unknown>(response: Response, endpoint: string): Promise<T> => {
  const rawBody = await response.text();
  let parsedBody: unknown = null;

  if (rawBody) {
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      parsedBody = rawBody;
    }
  }

  const requestId = getResponseRequestId(response);

  if (
    response.status === 401
    && !isCurrentPasswordMismatchResponse(response, endpoint, parsedBody)
  ) {
    clearSessionAndRedirect();
    throw createApiResponseError(
      "会话已过期，请重新登录",
      response.status,
      parsedBody,
      requestId,
    );
  }

  if (!response.ok) {
    const parsedBodyObject =
      parsedBody !== null && typeof parsedBody === "object"
        ? (parsedBody as Record<string, unknown>)
        : null;
    const nestedErrorMessage = getNestedErrorMessage(parsedBodyObject?.error);
    const detail =
      typeof parsedBody === 'string'
        ? parsedBody
        : nestedErrorMessage
          ? nestedErrorMessage
          : typeof parsedBodyObject?.message === "string"
            ? parsedBodyObject.message
            : parsedBody !== null && parsedBody !== undefined
          ? JSON.stringify(parsedBody)
          : rawBody || '无响应内容';
    const statusLabel = response.statusText
      ? `HTTP ${response.status} ${response.statusText}`
      : `HTTP ${response.status}`;
    throw createApiResponseError(
      detail ? `${statusLabel} - ${detail}` : statusLabel,
      response.status,
      parsedBody,
      requestId,
    );
  }

  return unwrapSuccessPayload<T>(parsedBody) ?? (null as T);
};

const request = async <T = unknown>(
  endpoint: string,
  options: ApiRequestOptions = {},
  isFormData = false,
): Promise<T> => {
  const token = getStoredToken();
  const headers: HeadersInit = isFormData
    ? {}
    : { "Content-Type": "application/json" };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const { timeoutMs, ...fetchOptions } = options;
  const config: RequestInit = {
    ...fetchOptions,
    headers: {
      ...headers,
      ...(options.headers ?? {}),
    },
  };

  // 自动确定超时时间，允许调用方对长队列接口按运行时配置覆盖
  const timeout = timeoutMs === null
    ? undefined
    : timeoutMs ?? getTimeoutForEndpoint(endpoint);

  // 如果需要超时控制
  if (timeout !== undefined) {
    const abortContext = createRequestAbortContext(timeout, options.signal ?? undefined);

    try {
      const response = await fetch(buildUrl(endpoint), {
        ...config,
        signal: abortContext.signal,
      });
      return await handleResponse<T>(response, endpoint);
    } catch (err: unknown) {
      const timeoutError = abortContext.getTimeoutError();
      if (timeoutError) {
        throw timeoutError;
      }

      throw normalizeRequestError(err);
    } finally {
      abortContext.cleanup();
    }
  }

  // 调用方显式传入 null 时才禁用超时。
  try {
    const response = await fetch(buildUrl(endpoint), config);
    return await handleResponse<T>(response, endpoint);
  } catch (error) {
    throw normalizeRequestError(error);
  }
};

export const apiClient = {
  get: <T = unknown>(endpoint: string, options?: ApiRequestOptions) =>
    request<T>(endpoint, { ...options, method: "GET" }),

  post: <T = unknown>(endpoint: string, body: unknown, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "POST",
      body: JSON.stringify(body),
    }),

  postFormData: <T = unknown>(
    endpoint: string,
    formData: FormData,
    options?: ApiRequestOptions,
  ) => request<T>(endpoint, { ...options, method: "POST", body: formData }, true),

  put: <T = unknown>(endpoint: string, body: unknown, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: JSON.stringify(body),
    }),

  patch: <T = unknown>(endpoint: string, body: unknown, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  delete: <T = unknown>(endpoint: string, options?: ApiRequestOptions) =>
    request<T>(endpoint, { ...options, method: "DELETE" }),
};
