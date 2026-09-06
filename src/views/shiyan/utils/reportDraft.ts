import type { ReportAnalysisValues } from './reportBuilder';

export const emptyReportDraft = (): ReportAnalysisValues => ({
  data: '', comparison: '', selection: '', params: '', decision: '',
});

export const reportDraftKey = (studentId: number | null, experimentId: number | null): string | null =>
  Number.isSafeInteger(studentId) && Number(studentId) > 0
    && Number.isSafeInteger(experimentId) && Number(experimentId) > 0
    ? `fz-report-draft:v1:${studentId}:${experimentId}`
    : null;

export function readReportDraft(key: string | null): ReportAnalysisValues {
  const empty = emptyReportDraft();
  if (!key) return empty;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return empty;
    for (const field of Object.keys(empty) as Array<keyof ReportAnalysisValues>) {
      const value = (parsed as Record<string, unknown>)[field];
      if (typeof value !== 'string') return emptyReportDraft();
      empty[field] = value;
    }
    return empty;
  } catch {
    return empty;
  }
}

export function writeReportDraft(key: string | null, values: ReportAnalysisValues): boolean {
  if (!key) return false;
  try {
    localStorage.setItem(key, JSON.stringify(values));
    return true;
  } catch {
    return false;
  }
}

export function removeReportDraft(key: string | null): void {
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage availability must not turn a successful submission into a failure.
  }
}
