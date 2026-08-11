import type { components } from "@/generated/api-schema";
import { apiClient } from "@/utils/apiClient";

type ApiRequestError = Error & {
  status?: number;
  payload?: unknown;
  code?: string;
};

type ReportSubmissionErrorKind = "service_busy" | "generation_timeout" | "unknown";

type ClientConfig = components["schemas"]["ClientConfigResponse"]["data"];

export interface SubmitReportResult {
  message: string;
  report_id: number;
  pdf_path: string;
}

export class ReportSubmissionError extends Error {
  readonly status?: number;
  readonly kind: ReportSubmissionErrorKind;
  readonly originalError: unknown;

  constructor(
    message: string,
    options: {
      status?: number;
      kind: ReportSubmissionErrorKind;
      originalError: unknown;
    },
  ) {
    super(message);
    this.name = "ReportSubmissionError";
    this.status = options.status;
    this.kind = options.kind;
    this.originalError = options.originalError;
  }
}

const REPORT_SUBMISSION_MIN_TIMEOUT_MS = 120000;
const REPORT_SUBMISSION_TIMEOUT_BUFFER_MS = 30000;

const toPositiveNumber = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const calculateReportSubmissionTimeoutMs = (clientConfig: ClientConfig | null): number => {
  const pdfQueueMs = toPositiveNumber(clientConfig?.reportSubmission?.pdfQueueMs);
  const pdfGenerationMs = toPositiveNumber(clientConfig?.reportSubmission?.pdfGenerationMs);

  if (!pdfQueueMs || !pdfGenerationMs) {
    return REPORT_SUBMISSION_MIN_TIMEOUT_MS;
  }

  return Math.max(
    REPORT_SUBMISSION_MIN_TIMEOUT_MS,
    pdfQueueMs + pdfGenerationMs + REPORT_SUBMISSION_TIMEOUT_BUFFER_MS,
  );
};

const resolveReportSubmissionTimeoutMs = async (): Promise<number> => {
  try {
    const clientConfig = await apiClient.get<ClientConfig>("/client-config");
    return calculateReportSubmissionTimeoutMs(clientConfig);
  } catch (error) {
    console.warn("Failed to load backend client config for report timeout; using fallback.", error);
    return REPORT_SUBMISSION_MIN_TIMEOUT_MS;
  }
};

const extractPayloadErrorMessage = (payload: unknown): string | null => {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }

  const maybePayload = payload as Record<string, unknown>;
  if (typeof maybePayload.error === "string" && maybePayload.error.trim().length > 0) {
    return maybePayload.error.trim();
  }
  if (typeof maybePayload.message === "string" && maybePayload.message.trim().length > 0) {
    return maybePayload.message.trim();
  }
  return null;
};

const stripHttpPrefix = (message: string): string | null => {
  const trimmed = message.trim();
  if (!trimmed) {
    return null;
  }

  if (!trimmed.startsWith("HTTP ")) {
    return trimmed;
  }

  const detailSeparatorIndex = trimmed.indexOf(" - ");
  if (detailSeparatorIndex === -1) {
    return trimmed;
  }

  const detail = trimmed.slice(detailSeparatorIndex + 3).trim();
  return detail.length > 0 ? detail : null;
};

const extractErrorDetail = (error: ApiRequestError): string | null =>
  extractPayloadErrorMessage(error.payload) ?? stripHttpPrefix(error.message);

const appendErrorDetail = (baseMessage: string, detail: string | null): string => {
  if (!detail || baseMessage.includes(detail)) {
    return baseMessage;
  }
  return `${baseMessage} 具体原因：${detail}`;
};

const getErrorKind = (error: ApiRequestError): ReportSubmissionErrorKind => {
  if (error.status === 503) return "service_busy";
  if (error.status === 504 || error.code === "CLIENT_TIMEOUT") {
    return "generation_timeout";
  }
  return "unknown";
};

const buildErrorMessage = (error: ApiRequestError): string => {
  const detail = extractErrorDetail(error);

  switch (error.status) {
    case 503:
      return appendErrorDetail(
        "PDF 生成服务当前繁忙，排队等待超时。请稍后重新提交报告。",
        detail,
      );
    case 504:
      return appendErrorDetail(
        "PDF 生成超时。请稍后重新提交报告。",
        detail,
      );
    default:
      if (error.code === "CLIENT_TIMEOUT") {
        return appendErrorDetail("等待 PDF 生成响应超时。请稍后检查报告状态后重试。", detail);
      }
      return detail ?? "提交报告失败，请稍后重试。";
  }
};

export const submitExperimentReport = async (
  experimentId: number,
  reportContent: string,
): Promise<SubmitReportResult> => {
  const timeoutMs = await resolveReportSubmissionTimeoutMs();

  try {
    return await apiClient.post<SubmitReportResult>(
      `/experiment-runs/${experimentId}/report`,
      { report_content: reportContent },
      { timeoutMs },
    );
  } catch (error) {
    const requestError = error instanceof Error
      ? (error as ApiRequestError)
      : (new Error("未知错误") as ApiRequestError);

    throw new ReportSubmissionError(buildErrorMessage(requestError), {
      status: requestError.status,
      kind: getErrorKind(requestError),
      originalError: error,
    });
  }
};
