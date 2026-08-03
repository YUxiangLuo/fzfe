import type { StudentGradeOverview } from '../types';

export type ProgressStatus = 'not-started' | 'in-progress' | 'waiting-evaluation' | 'rejected' | 'completed';

export const REPORT_STATUS_COLORS = {
    submitted: '#0958d9',
    graded: '#237804',
    rejected: '#a8071a',
    redoInProgress: '#874d00',
    notSubmitted: '#595959',
} as const;

/**
 * Determines the progress status of a student's experiment based on scores and explicit status.
 */
export const getProgressStatus = (grade: StudentGradeOverview): ProgressStatus => {
    if (!grade.experiment_id) {
        return 'not-started';
    }

    // Strict check based on report_status
    if (grade.report_status === 'graded') {
        return 'completed';
    }
    if (grade.report_status === 'submitted') {
        return 'waiting-evaluation';
    }
    if (grade.report_status === 'rejected') {
        return 'rejected';
    }
    if (grade.report_status === 'redo_in_progress') {
        return 'in-progress';
    }

    // If experiment_id exists but no specific report status, consider it in progress
    return 'in-progress';
};

/**
 * Returns the badge configuration (text and color) for a given status.
 */
export const getEvaluationBadge = (grade: StudentGradeOverview) => {
    switch (grade.report_status) {
        case 'submitted':
            return { text: '待评分', color: REPORT_STATUS_COLORS.submitted };
        case 'graded':
            return { text: '已评分', color: REPORT_STATUS_COLORS.graded };
        case 'rejected':
            return { text: '已驳回', color: REPORT_STATUS_COLORS.rejected };
        case 'redo_in_progress':
            return { text: '重做中', color: REPORT_STATUS_COLORS.redoInProgress };
        default:
            return { text: '未提交', color: 'default' };
    }
};

/**
 * Returns the status variant key for UI components (like StatusChip).
 */
export type StatusVariant = 'completed' | 'waiting' | 'progress' | 'idle' | 'rejected';

export const getStatusVariant = (status: ProgressStatus): StatusVariant => {
    switch (status) {
        case 'completed':
            return 'completed';
        case 'waiting-evaluation':
            return 'waiting';
        case 'in-progress':
            return 'progress';
        case 'not-started':
            return 'idle';
        case 'rejected':
            return 'rejected';
    }
};

/**
 * Returns score level for coloring
 */
export type ScoreLevel = 'excellent' | 'good' | 'average' | 'pass' | 'fail' | 'none';
export type GradedScoreLevel = Exclude<ScoreLevel, 'none'>;

export const GRADED_SCORE_LEVELS = [
    'excellent',
    'good',
    'average',
    'pass',
    'fail',
] as const satisfies readonly GradedScoreLevel[];

export const getScoreLevel = (score: number | null): ScoreLevel => {
    if (score === null) return 'none';
    if (score >= 90) return 'excellent';
    if (score >= 80) return 'good';
    if (score >= 70) return 'average';
    if (score >= 60) return 'pass';
    return 'fail';
};

/**
 * Score colors mapping
 */
export const SCORE_COLORS: Record<ScoreLevel, { color: string; label: string }> = {
    excellent: { color: '#237804', label: '优秀' },
    good: { color: '#0958d9', label: '良好' },
    average: { color: '#006d75', label: '中等' },
    pass: { color: '#874d00', label: '及格' },
    fail: { color: '#a8071a', label: '不及格' },
    none: { color: 'default', label: '—' },
};
