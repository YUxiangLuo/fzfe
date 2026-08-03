import type { ExperimentReport } from '../types';

export type ReportReviewStatus = 'submitted' | 'graded' | 'rejected' | 'redo_in_progress' | null | undefined;

export const REJECTION_CONFIRM_COLOR = '#a8071a';

export const buildReportRejectionPayload = (reason: string, expectedReviewRevision: string) => ({
    expected_status: 'submitted' as const,
    expected_review_revision: expectedReviewRevision,
    status: 'rejected' as const,
    feedback: reason.trim(),
});

export const getOptionalScoreMutation = (
    originalValue: number | null | undefined,
    inputValue: string,
): number | null | undefined => {
    const normalized = inputValue.trim();
    if (normalized) return Number(normalized);
    return originalValue == null ? undefined : null;
};

export const getFeedbackMutation = (
    originalValue: string | null | undefined,
    inputValue: string,
): string | undefined => {
    const normalized = inputValue.trim();
    return normalized || originalValue ? normalized : undefined;
};

export const getOfficialReportGrade = (
    status: ReportReviewStatus,
    grade: number | null | undefined,
): number | null => status === 'graded' && grade !== null && grade !== undefined ? grade : null;

export const calculateOfficialReportAverage = (
    reports: ReadonlyArray<{ status?: ReportReviewStatus; grade?: number | null }>,
): number | null => {
    const scores = reports
        .map((report) => getOfficialReportGrade(report.status, report.grade))
        .filter((score): score is number => score !== null);

    return scores.length > 0
        ? scores.reduce((sum, score) => sum + score, 0) / scores.length
        : null;
};

export const isReportStatusConflict = (error: unknown): boolean => (
    error instanceof Error
    && (error as Error & { status?: number }).status === 409
);

export const mergeReviewedReportRow = (
    current: ExperimentReport,
    updated: ExperimentReport,
): ExperimentReport => ({
    ...current,
    ...updated,
    rejected_report: updated.rejected_report === undefined
        ? current.rejected_report
        : updated.rejected_report,
});

export const getCurrentReportFeedback = (
    report: Pick<ExperimentReport, 'feedback'>,
): string => report.feedback || '—';

export const getCurrentReportGrader = (
    report: Pick<ExperimentReport, 'grader_name'>,
): string => report.grader_name || '—';

export const getReportReviewTarget = (
    report: ExperimentReport,
): ExperimentReport | null => {
    if (report.status !== 'redo_in_progress') {
        return report.report_id ? report : null;
    }

    const archived = report.rejected_report;
    if (!archived) return null;

    return {
        ...report,
        report_id: archived.report_id,
        experiment_id: archived.experiment_id,
        status: 'redo_in_progress',
        submitted_at: archived.submitted_at,
        pdf_file_path: archived.pdf_file_path,
        pdf_file_available: archived.pdf_file_available,
        grade: null,
        feedback: archived.feedback,
        grader_name: archived.grader_name,
        experiment_grade: undefined,
    };
};

export const getReportActionLabel = (
    report: ExperimentReport,
): '评阅' | '查看' | '查看原报告' => {
    if (report.status === 'redo_in_progress') return '查看原报告';
    if (report.status === 'rejected') return '查看';
    return '评阅';
};

export const getReportModalTitle = (
    status: ReportReviewStatus,
    studentName: string,
): string => {
    if (status === 'redo_in_progress') return `查看重做前原报告 - ${studentName}`;
    if (status === 'rejected') return `查看已驳回报告 - ${studentName}`;
    return `评阅报告 - ${studentName}`;
};
