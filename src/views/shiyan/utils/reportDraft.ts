import type { ReportAnalysisValues } from './reportBuilder';

export const emptyReportDraft = (): ReportAnalysisValues => ({
  data: '', comparison: '', selection: '', params: '', decision: '',
});

export const REPORT_DRAFT_FIELDS = ['data', 'comparison', 'selection', 'params', 'decision'] as const;
export type ReportDraftField = typeof REPORT_DRAFT_FIELDS[number];
export const reportDraftFieldKey = (key: string, field: ReportDraftField): string => `${key}:v2:${field}`;
export const isReportDraftStorageKey = (key: string, changedKey: string | null): boolean =>
  changedKey === null || changedKey === key || REPORT_DRAFT_FIELDS.some(field => changedKey === reportDraftFieldKey(key, field));

export const reportDraftKey = (studentId: number | null, experimentId: number | null): string | null =>
  Number.isSafeInteger(studentId) && Number(studentId) > 0
    && Number.isSafeInteger(experimentId) && Number(experimentId) > 0
    ? `fz-report-draft:v1:${studentId}:${experimentId}`
    : null;

function readLegacyDraft(key: string | null): ReportAnalysisValues {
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

export function readReportDraft(key: string | null): ReportAnalysisValues {
  const values = readLegacyDraft(key);
  if (!key) return values;
  for (const field of REPORT_DRAFT_FIELDS) {
    try {
      const raw = localStorage.getItem(reportDraftFieldKey(key, field));
      if (raw !== null) {
        const value: unknown = JSON.parse(raw);
        if (typeof value === 'string') values[field] = value;
      }
    } catch {
      // A corrupt field must not prevent the other saved paragraphs from loading.
    }
  }
  return values;
}

// Separate keys make edits to different paragraphs independent atomic writes.
// Merging and rewriting a whole JSON object would still race across tabs.
export function writeReportDraftField(key: string | null, field: ReportDraftField, value: string): boolean {
  if (!key) return false;
  try {
    localStorage.setItem(reportDraftFieldKey(key, field), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeReportDraft(key: string | null): void {
  if (!key) return;
  for (const storedKey of [key, ...REPORT_DRAFT_FIELDS.map(field => reportDraftFieldKey(key, field))]) {
    try {
      localStorage.removeItem(storedKey);
    } catch {
      // Storage availability must not turn a successful submission into a failure.
    }
  }
}
