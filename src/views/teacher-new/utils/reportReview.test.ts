import { describe, expect, it } from 'bun:test';
import {
    buildReportRejectionPayload,
    calculateOfficialReportAverage,
    getFeedbackMutation,
    getOptionalScoreMutation,
    getOfficialReportGrade,
    getCurrentReportFeedback,
    getCurrentReportGrader,
    getReportActionLabel,
    getReportModalTitle,
    getReportReviewTarget,
    isReportStatusConflict,
    mergeReviewedReportRow,
    REJECTION_CONFIRM_COLOR,
} from './reportReview';

const OPENED_REVIEW_REVISION = 'a'.repeat(64);
const UPDATED_REVIEW_REVISION = 'b'.repeat(64);

describe('report review domain rules', () => {
    it('rejects by status and reason without manufacturing numeric grades', () => {
        const payload = buildReportRejectionPayload('  缺少关键图表  ', OPENED_REVIEW_REVISION);

        expect(payload).toEqual({
            expected_status: 'submitted',
            expected_review_revision: OPENED_REVIEW_REVISION,
            status: 'rejected',
            feedback: '缺少关键图表',
        });
        expect(Object.keys(payload)).not.toContain('grade');
        expect(Object.keys(payload)).not.toContain('experiment_grade');
    });

    it('preserves explicit clear operations for optional scores and feedback', () => {
        expect(getOptionalScoreMutation(88, '')).toBeNull();
        expect(getOptionalScoreMutation(null, '')).toBeUndefined();
        expect(getOptionalScoreMutation(88, '0')).toBe(0);
        expect(getFeedbackMutation('旧评语', '')).toBe('');
        expect(getFeedbackMutation(null, '   ')).toBeUndefined();
        expect(getFeedbackMutation('旧评语', '  新评语  ')).toBe('新评语');
    });

    it('exposes report grades only after an accepted review', () => {
        expect(getOfficialReportGrade('graded', 0)).toBe(0);
        expect(getOfficialReportGrade('graded', 88)).toBe(88);
        expect(getOfficialReportGrade('submitted', 88)).toBeNull();
        expect(getOfficialReportGrade('rejected', 0)).toBeNull();
        expect(getOfficialReportGrade('redo_in_progress', 88)).toBeNull();
    });

    it('averages only non-null official grades and retains a real zero', () => {
        expect(calculateOfficialReportAverage([
            { status: 'graded', grade: null },
            { status: 'graded', grade: 0 },
            { status: 'graded', grade: 80 },
            { status: 'rejected', grade: 100 },
        ])).toBe(40);
        expect(calculateOfficialReportAverage([
            { status: 'graded', grade: null },
            { status: 'rejected', grade: 100 },
        ])).toBeNull();
    });

    it('identifies stale report mutations without matching unrelated errors', () => {
        expect(isReportStatusConflict(Object.assign(new Error('stale'), { status: 409 }))).toBeTrue();
        expect(isReportStatusConflict(Object.assign(new Error('failed'), { status: 500 }))).toBeFalse();
        expect(isReportStatusConflict('HTTP 409')).toBeFalse();
    });

    it('uses the accessible dark red for destructive confirmations', () => {
        expect(REJECTION_CONFIRM_COLOR).toBe('#a8071a');
    });

    it('opens the archived parent report for a redo row without promoting it to a current report', () => {
        const redoRow = {
            user_id: 8,
            username: '20260008',
            full_name: '重做学生',
            report_id: null,
            experiment_id: 777,
            status: 'redo_in_progress' as const,
            retry_of_experiment_id: 123,
            submitted_at: null,
            pdf_file_path: null,
            grade: null,
            feedback: null,
            grader_name: null,
            review_revision: null,
            rejected_report: {
                report_id: 9,
                experiment_id: 123,
                status: 'rejected' as const,
                feedback: '补齐误差分析',
                grader_name: '教师甲',
                submitted_at: '2026-03-01T11:30:00Z',
                pdf_file_path: '/reports/parent-9.pdf',
                pdf_file_available: true,
            },
        };

        expect(getReportActionLabel(redoRow)).toBe('查看原报告');
        expect(getReportReviewTarget(redoRow)).toMatchObject({
            report_id: 9,
            experiment_id: 123,
            status: 'redo_in_progress',
            feedback: '补齐误差分析',
            pdf_file_path: '/reports/parent-9.pdf',
            username: '20260008',
            full_name: '重做学生',
        });
        expect(redoRow.report_id).toBeNull();
        expect(redoRow.experiment_id).toBe(777);
        expect(getReportModalTitle('redo_in_progress', '重做学生'))
            .toBe('查看重做前原报告 - 重做学生');
        expect(getReportModalTitle('rejected', '重做学生'))
            .toBe('查看已驳回报告 - 重做学生');
        expect(getReportModalTitle('submitted', '重做学生'))
            .toBe('评阅报告 - 重做学生');
    });

    it('retains retry lineage and the parent archive when a review PUT response omits list-only fields', () => {
        const current = {
            user_id: 8,
            username: '20260008',
            full_name: '重做学生',
            report_id: 19,
            experiment_id: 777,
            status: 'submitted' as const,
            retry_of_experiment_id: 123,
            submitted_at: '2026-03-02T11:30:00Z',
            pdf_file_path: '/reports/current-19.pdf',
            grade: null,
            feedback: null,
            grader_name: null,
            review_revision: OPENED_REVIEW_REVISION,
            rejected_report: {
                report_id: 9,
                experiment_id: 123,
                status: 'rejected' as const,
                feedback: '补齐误差分析',
                grader_name: '教师甲',
                submitted_at: '2026-03-01T11:30:00Z',
                pdf_file_path: '/reports/parent-9.pdf',
                pdf_file_available: true,
            },
        };
        const updateResponse = {
            user_id: 8,
            username: '20260008',
            full_name: '重做学生',
            report_id: 19,
            experiment_id: 777,
            status: 'graded' as const,
            submitted_at: '2026-03-02T11:30:00Z',
            pdf_file_path: '/reports/current-19.pdf',
            grade: 88,
            feedback: '已修正',
            grader_name: '教师乙',
            review_revision: UPDATED_REVIEW_REVISION,
        };

        expect(mergeReviewedReportRow(current, updateResponse)).toMatchObject({
            status: 'graded',
            grade: 88,
            review_revision: UPDATED_REVIEW_REVISION,
            retry_of_experiment_id: 123,
            rejected_report: {
                report_id: 9,
                feedback: '补齐误差分析',
            },
        });

        expect(getCurrentReportFeedback(current)).toBe('—');
        expect(getCurrentReportGrader(current)).toBe('—');
        expect(current.rejected_report?.feedback).toBe('补齐误差分析');
        expect(current.rejected_report?.grader_name).toBe('教师甲');
    });
});
