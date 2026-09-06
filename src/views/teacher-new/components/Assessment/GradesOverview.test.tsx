/// <reference lib="dom" />
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { components } from '../../../../generated/api-schema';

type Summary = components['schemas']['ClassGradeSummary'];
const identity = (id: number) => ({ class_id: id, class_name: `班级${id}`, term_id: 1,
    academic_year: '2026-2027', semester: 1 as const, term_label: '2026-2027 第1学期', is_current_term: true });
const ready = (id: number): components['schemas']['ReadyClassGradeSummary'] => ({ ...identity(id), load_status: 'ready', load_error: null,
    total_students: 8, graded_count: 5, submitted_count: 2, rejected_count: 0, not_submitted_count: 1, average_score: 85 });
const unavailable = (id: number, policyMissing = false): Summary => ({ ...identity(id), load_status: 'error',
    load_error: policyMissing ? 'missing_grading_policy' : 'query_failed', total_students: null,
    graded_count: null, submitted_count: null, rejected_count: null, not_submitted_count: null, average_score: null });
const classes = [1, 2, 3].map(id => ({ ...identity(id), class_code: String(id), teacher_id: 7 }));
const summaries = mock(async (): Promise<Summary[]> => []);
mock.module(resolve(import.meta.dir, '../../utils/portalApi.ts'), () => ({ listManagedClassGradeSummaries: summaries }));
mock.module(resolve(import.meta.dir, '../../utils/useTermManagedClasses.ts'), () => ({
    formatAcademicTermLabel: (term: { term_label: string }) => term.term_label,
    useTermManagedClasses: () => ({
        terms: [{ ...identity(1), is_active: true, created_at: '2026-01-01T00:00:00Z' }],
        selectedTermId: 1, setSelectedTermId: () => {}, classes,
        isLoading: false, isLoadingTerms: false, error: null,
    }),
}));
mock.module(resolve(import.meta.dir, './ClassCompletionStatusChart.tsx'), () => ({
    default: ({ data }: { data: unknown }) => <div data-testid="completion-chart">{JSON.stringify(data)}</div>,
}));
mock.module(resolve(import.meta.dir, './ClassAverageScoreChart.tsx'), () => ({
    default: ({ data }: { data: unknown }) => <div data-testid="average-chart">{JSON.stringify(data)}</div>,
}));
const { default: GradesOverview } = await import('./GradesOverview');

describe('class summary partial failures', () => {
    beforeEach(() => summaries.mockReset());
    afterEach(cleanup);
    it('keeps successful summaries, excludes failures from charts, and retries', async () => {
        summaries.mockResolvedValueOnce([ready(1), unavailable(2), unavailable(3, true)])
            .mockResolvedValueOnce([ready(1), ready(2), ready(3)]);
        const view = render(<GradesOverview />);
        const retry = await view.findByRole('button', { name: '重试班级2成绩汇总' });
        expect(view.getByText('部分班级成绩暂不可用，下方图表仅包含成功加载的班级。')).toBeTruthy();
        expect(view.getByText('尚未配置评分权重，无法计算成绩汇总。请先完成评分配置。')).toBeTruthy();
        expect(view.getByRole('button', { name: '查看班级1成绩详情' })).toBeTruthy();
        expect(view.queryByRole('button', { name: '查看班级2成绩详情' })).toBeNull();
        for (const chart of ['completion-chart', 'average-chart']) {
            expect(view.getByTestId(chart).textContent).toContain('班级1');
            expect(view.getByTestId(chart).textContent).not.toContain('班级2');
            expect(view.getByTestId(chart).textContent).not.toContain('班级3');
        }
        expect(view.queryByText('总人数: 0')).toBeNull();
        fireEvent.click(retry);
        await view.findByRole('button', { name: '查看班级2成绩详情' });
        expect(summaries).toHaveBeenCalledTimes(2);
        expect(view.queryByText('部分班级成绩暂不可用，下方图表仅包含成功加载的班级。')).toBeNull();
        expect(view.getByTestId('completion-chart').textContent).toContain('班级2');
    });
    it('renders a real empty class as zero, with no failure alert', async () => {
        summaries.mockResolvedValue([{ ...ready(1), total_students: 0, graded_count: 0,
            submitted_count: 0, rejected_count: 0, not_submitted_count: 0, average_score: null }]);
        const view = render(<GradesOverview />);
        const card = await view.findByRole('button', { name: '查看班级1成绩详情' });
        expect(within(card).getByText('总人数: 0')).toBeTruthy();
        expect(view.queryByRole('alert')).toBeNull();
    });
    it('accepts successful responses from the previous backend during deployment', async () => {
        const legacy = { ...ready(1) } as Partial<Summary>;
        delete legacy.load_status; delete legacy.load_error;
        summaries.mockResolvedValue([legacy as Summary]);
        const view = render(<GradesOverview />);
        await waitFor(() => expect(view.getByTestId('completion-chart').textContent).toContain('班级1'));
        expect(view.queryByRole('alert')).toBeNull();
    });
});
