import type { ReportQuizResults } from '../utils/reportBuilder';

export type ModelObservabilityMap = Record<string, Record<string, unknown>>;
export const REPORT_OBSERVABILITY_TIMEOUT_MS = 5_000;

type EvidenceReader = <T>(
  path: string,
  options?: { timeoutMs: number },
) => Promise<T>;

export async function loadReportPreviewEvidence(
  experimentId: number,
  get: EvidenceReader,
  fallbackObservability: ModelObservabilityMap = {},
  onObservabilityError?: (error: unknown) => void,
): Promise<{ quizResults: ReportQuizResults; modelObservability: ModelObservabilityMap }> {
  const query = `experiment_id=${encodeURIComponent(String(experimentId))}`;
  // Keep one evidence request per student in flight: a synchronized class of
  // 50 otherwise turns this preview into 150 pool borrowers at once.
  const model = await get<ReportQuizResults['model']>(`/quizzes/model/results?${query}`);
  const plan = await get<ReportQuizResults['plan']>(`/quizzes/plan/results?${query}`);
  let modelObservability = fallbackObservability;
  try {
    const response = await get<{ models?: ModelObservabilityMap }>(
      `/models/experiments/${experimentId}/observability`,
      { timeoutMs: REPORT_OBSERVABILITY_TIMEOUT_MS },
    );
    modelObservability = response?.models ?? {};
  } catch (error) {
    onObservabilityError?.(error);
  }
  return { quizResults: { model, plan }, modelObservability };
}
