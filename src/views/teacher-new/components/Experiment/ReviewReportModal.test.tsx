/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { message } from 'antd';
import type { ExperimentReport } from '../../types';
import { getReportReviewTarget, mergeReviewedReportRow } from '../../utils/reportReview';

mock.restore();

const r = (path: string) => resolve(import.meta.dir, path);
const apiPut = mock(async (_path: string, _payload?: unknown): Promise<any> => null);
const openFileWithAuth = mock(async (): Promise<void> => {});
const warning = mock((_content: unknown) => undefined);
const originalWarning = message.warning;
const OPENED_REVIEW_REVISION = 'a'.repeat(64);
const UPDATED_REVIEW_REVISION = 'b'.repeat(64);

mock.module(r('../../../../utils/apiClient.ts'), () => ({
    apiClient: { put: apiPut },
}));

mock.module(r('../../../../hooks/useAuthObjectUrl.ts'), () => ({
    useAuthObjectUrl: () => null,
}));

mock.module(r('../../../../utils/authFile.ts'), () => ({
    openFileWithAuth,
}));

const submittedReport: ExperimentReport = {
    user_id: 8,
    username: '20260008',
    full_name: '并发评阅学生',
    report_id: 9,
    experiment_id: 123,
    status: 'submitted',
    submitted_at: '2026-03-01T11:30:00Z',
    pdf_file_path: null,
    pdf_file_available: false,
    grade: null,
    feedback: '已有评语',
    grader_name: null,
    review_revision: OPENED_REVIEW_REVISION,
};

describe('ReviewReportModal stale mutation recovery', () => {
    beforeEach(() => {
        apiPut.mockReset();
        warning.mockReset();
        openFileWithAuth.mockReset();
        openFileWithAuth.mockResolvedValue(undefined);
        message.warning = warning as unknown as typeof message.warning;
    });

    afterEach(() => {
        message.warning = originalWarning;
        document.body.innerHTML = '';
        mock.clearAllMocks();
    });

    it('delegates stale-modal closure and list refresh to the real parent callback exactly once', async () => {
        apiPut.mockRejectedValueOnce(Object.assign(new Error('stale report'), { status: 409 }));
        const fallbackClose = mock(() => {});
        const parentClose = mock(() => {});
        const parentRefresh = mock(() => {});
        const onStatusConflict = mock(() => {
            parentClose();
            parentRefresh();
        });
        const onSuccess = mock((_report: ExperimentReport) => {});
        const { default: ReviewReportModal } = await import('./ReviewReportModal');

        const view = render(
            <ReviewReportModal
                open
                report={submittedReport}
                onClose={fallbackClose}
                onSuccess={onSuccess}
                onStatusConflict={onStatusConflict}
            />,
        );

        await waitFor(() => {
            expect((view.getByLabelText('评语') as HTMLTextAreaElement).value).toBe('已有评语');
        });
        await act(async () => {
            fireEvent.click(view.getByRole('button', { name: '保存评阅结果' }));
        });

        await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(1));
        expect(apiPut.mock.calls[0]?.[1]).toMatchObject({
            expected_status: 'submitted',
            expected_review_revision: OPENED_REVIEW_REVISION,
        });
        await waitFor(() => expect(onStatusConflict).toHaveBeenCalledTimes(1));
        expect(parentClose).toHaveBeenCalledTimes(1);
        expect(parentRefresh).toHaveBeenCalledTimes(1);
        expect(fallbackClose).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
        expect(warning).toHaveBeenCalledWith('报告评阅内容已被其他评阅操作更新，正在刷新列表，请重新查看。');
    });

    it('falls back to closing itself on a stale mutation when no parent conflict callback exists', async () => {
        apiPut.mockRejectedValueOnce(Object.assign(new Error('stale report'), { status: 409 }));
        const onClose = mock(() => {});
        const { default: ReviewReportModal } = await import('./ReviewReportModal');
        const view = render(
            <ReviewReportModal
                open
                report={submittedReport}
                onClose={onClose}
                onSuccess={mock((_report: ExperimentReport) => {})}
            />,
        );

        await waitFor(() => {
            expect((view.getByLabelText('评语') as HTMLTextAreaElement).value).toBe('已有评语');
        });
        await act(async () => {
            fireEvent.click(view.getByRole('button', { name: '保存评阅结果' }));
        });

        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });

    it('shows the immediate parent rejection as read-only context while grading only the current retry report', async () => {
        const currentRetryReport: ExperimentReport = {
            ...submittedReport,
            report_id: 19,
            experiment_id: 777,
            retry_of_experiment_id: 123,
            feedback: '本轮重做报告评语',
            rejected_report: {
                report_id: 9,
                experiment_id: 123,
                status: 'rejected',
                feedback: '补齐误差分析后重新完成全部步骤',
                grader_name: '教师甲',
                submitted_at: '2026-03-01T11:30:00Z',
                pdf_file_path: '/reports/parent-9.pdf',
                pdf_file_available: true,
            },
        };
        const {
            rejected_report: _omittedParent,
            retry_of_experiment_id: _omittedLineage,
            ...putResponse
        } = {
            ...currentRetryReport,
            status: 'graded' as const,
            grade: 88,
            review_revision: UPDATED_REVIEW_REVISION,
        };
        apiPut.mockResolvedValueOnce(putResponse);
        const onClose = mock(() => {});
        let reportAfterParentMerge: ExperimentReport | null = null;
        const onSuccess = mock((updated: ExperimentReport) => {
            reportAfterParentMerge = mergeReviewedReportRow(currentRetryReport, updated);
        });
        const { default: ReviewReportModal } = await import('./ReviewReportModal');

        const view = render(
            <ReviewReportModal
                open
                report={currentRetryReport}
                onClose={onClose}
                onSuccess={onSuccess}
            />,
        );

        expect(view.getByText('原驳回要求（只读）')).toBeDefined();
        expect(view.getByText('补齐误差分析后重新完成全部步骤')).toBeDefined();
        expect(view.getByLabelText('实验报告得分')).toBeDefined();

        const archivedReportButton = view.getByRole('button', { name: '查看重做前原报告' });
        expect((archivedReportButton as HTMLElement).style.color).toBe('#0958d9');
        await act(async () => {
            fireEvent.click(archivedReportButton);
        });
        expect(openFileWithAuth).toHaveBeenCalledWith('/reports/parent-9.pdf');

        await waitFor(() => {
            expect((view.getByLabelText('评语') as HTMLTextAreaElement).value)
                .toBe('本轮重做报告评语');
        });
        await act(async () => {
            fireEvent.click(view.getByRole('button', { name: '保存评阅结果' }));
        });

        await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(1));
        expect(apiPut.mock.calls[0]?.[0]).toBe('/reports/19');
        expect(apiPut.mock.calls[0]?.[0]).not.toBe('/reports/9');
        expect(reportAfterParentMerge).not.toBeNull();
        expect((reportAfterParentMerge as ExperimentReport | null)?.review_revision)
            .toBe(UPDATED_REVIEW_REVISION);

        view.rerender(
            <ReviewReportModal
                open
                report={reportAfterParentMerge}
                onClose={onClose}
                onSuccess={onSuccess}
            />,
        );
        expect(view.getByText('原驳回要求（只读）')).toBeDefined();
        expect(view.getByText('补齐误差分析后重新完成全部步骤')).toBeDefined();
        expect(view.queryByRole('button', { name: '驳回并要求重做' })).toBeNull();
    });

    it('shows both the current and immediate-parent reasons when a retry is rejected again', async () => {
        const twiceRejectedReport: ExperimentReport = {
            ...submittedReport,
            report_id: 29,
            experiment_id: 888,
            retry_of_experiment_id: 777,
            status: 'rejected',
            feedback: '第二轮报告仍缺少修正依据',
            rejected_report: {
                report_id: 19,
                experiment_id: 777,
                status: 'rejected',
                feedback: '第一轮要求补齐误差分析',
                grader_name: '教师甲',
                submitted_at: '2026-03-02T11:30:00Z',
                pdf_file_path: '/reports/parent-19.pdf',
                pdf_file_available: true,
            },
        };
        const { default: ReviewReportModal } = await import('./ReviewReportModal');
        const view = render(
            <ReviewReportModal
                open
                report={twiceRejectedReport}
                onClose={mock(() => {})}
                onSuccess={mock((_report: ExperimentReport) => {})}
            />,
        );

        expect(view.getByText('报告已驳回')).toBeDefined();
        expect(view.getByRole('heading', { level: 2, name: '报告已驳回' })).toBeDefined();
        expect(view.getByText('第二轮报告仍缺少修正依据')).toBeDefined();
        expect(view.getByText('上一轮驳回要求（只读）')).toBeDefined();
        expect(view.getByText('第一轮要求补齐误差分析')).toBeDefined();
        expect(view.queryByLabelText('实验报告得分')).toBeNull();

        await act(async () => {
            fireEvent.click(view.getByRole('button', { name: '查看重做前原报告' }));
        });
        expect(openFileWithAuth).toHaveBeenCalledWith('/reports/parent-19.pdf');
    });

    it('does not duplicate the archived report inside a redo-in-progress projection', async () => {
        const projectedRedo = getReportReviewTarget({
            ...submittedReport,
            report_id: null,
            experiment_id: 777,
            status: 'redo_in_progress',
            feedback: null,
            rejected_report: {
                report_id: 9,
                experiment_id: 123,
                status: 'rejected',
                feedback: '只应显示一次的原驳回原因',
                grader_name: '教师甲',
                submitted_at: '2026-03-01T11:30:00Z',
                pdf_file_path: '/reports/parent-9.pdf',
                pdf_file_available: true,
            },
        });
        const { default: ReviewReportModal } = await import('./ReviewReportModal');
        const view = render(
            <ReviewReportModal
                open
                report={projectedRedo}
                onClose={mock(() => {})}
                onSuccess={mock((_report: ExperimentReport) => {})}
            />,
        );

        expect(view.getAllByText('只应显示一次的原驳回原因')).toHaveLength(1);
        expect(view.getByRole('heading', { level: 2, name: '学生正在完整重做' })).toBeDefined();
        expect(view.queryByText('上一轮驳回要求（只读）')).toBeNull();
        expect(view.queryByText('原驳回要求（只读）')).toBeNull();
    });
});
