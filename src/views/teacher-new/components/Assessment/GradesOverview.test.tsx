/// <reference lib="dom" />
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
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
const apiGet = mock(async (): Promise<unknown[]> => []);
mock.module(resolve(import.meta.dir, '../../../../utils/apiClient.ts'), () => ({ apiClient: { get: apiGet } }));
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
    beforeEach(() => { summaries.mockReset(); apiGet.mockReset(); });
    afterEach(cleanup);
    it('lists complete class names and student counts, including zero, beside the distribution chart', async () => {
        const name = '智能制造与人工智能交叉学科联合实验超长班级名称';
        summaries.mockResolvedValue([
            { ...ready(1), class_name: name, total_students: 8 },
            { ...ready(2), total_students: 0 },
        ]);
        const view = render(<GradesOverview />);
        const legend = await view.findByRole('list', { name: '各班级人数' });
        expect(within(legend).getAllByRole('listitem').map(item => item.textContent)).toEqual([
            `${name}：8人`, '班级2：0人',
        ]);
    });

    it('shows 30 rows after changing page size and keeps full-class totals on page two', async () => {
        summaries.mockResolvedValue([{ ...ready(1), total_students: 61 }]);
        apiGet.mockResolvedValue(Array.from({ length: 61 }, (_, i) => ({
            student_id: i + 1, username: `student${i}`, full_name: `学生${i}`,
            report_status: null, final_score: null,
        })));
        const view = render(<GradesOverview />);
        const card = await view.findByRole('button', { name: '查看班级1成绩详情' });
        await act(async () => { fireEvent.click(card); });
        const visibleRows = () => view.container.querySelectorAll('.ant-table-tbody > tr.ant-table-row');
        await waitFor(() => expect(visibleRows().length).toBe(15));
        await act(async () => {
            fireEvent.mouseDown(view.container.querySelector('.ant-pagination-options [role="combobox"]')!);
        });
        const option = await view.findByText('30 / page', { selector: '.ant-select-item-option-content' });
        await act(async () => { fireEvent.click(option); });
        await waitFor(() => expect(visibleRows().length).toBe(30));
        await act(async () => { fireEvent.click(view.container.querySelector('.ant-pagination-next')!); });
        expect(visibleRows()[0]?.textContent).toContain('学生30');
        expect(view.container.querySelector('.ant-statistic-content-value')?.textContent).toBe('61');
        await act(async () => {
            const input = view.getByPlaceholderText('搜索学号或姓名');
            fireEvent.focusIn(input);
            fireEvent.input(input, { target: { value: ' STUDENT30 ' } });
            fireEvent.keyUp(input, { key: ' ' });
        });
        expect(visibleRows().length).toBe(1);
        expect(visibleRows()[0]?.textContent).toContain('学生30');
        expect(view.container.querySelector('.ant-statistic-content-value')?.textContent).toBe('61');
    });

    it('preserves average precision for chart geometry and two-decimal tooltips', async () => {
        summaries.mockResolvedValue([
            { ...ready(1), average_score: 83.18 },
            { ...ready(2), average_score: 0 },
            { ...ready(3), average_score: null },
        ]);
        const view = render(<GradesOverview />);
        await waitFor(() => expect(view.queryByTestId('average-chart') !== null).toBeTrue());
        expect(JSON.parse(view.getByTestId('average-chart').textContent!)).toEqual([
            { name: '班级1', avg: 83.18 }, { name: '班级2', avg: 0 },
        ]);
    });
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

    it('does not present a failed single-class request as an empty class', async () => {
        summaries.mockResolvedValue([ready(1)]);
        apiGet.mockRejectedValue(new Error('单班成绩读取失败'));
        const view = render(<GradesOverview />);
        const card = await view.findByRole('button', { name: '查看班级1成绩详情' });
        await act(async () => { fireEvent.click(card); });
        await view.findByText('单班成绩读取失败');
        expect(view.queryByText('总人数')).toBeNull();
        expect(view.queryByText('暂无成绩图表')).toBeNull();
    });

    it('keeps the newest all-class chart data when a previous single-class request fails late', async () => {
        let rejectOld!: (error: Error) => void;
        apiGet.mockReturnValue(new Promise((_, reject) => { rejectOld = reject; }));
        summaries.mockResolvedValueOnce([ready(1)])
            .mockResolvedValueOnce([{ ...ready(2), average_score: 42, graded_count: 2 }]);
        const view = render(<GradesOverview />);
        const card = await view.findByRole('button', { name: '查看班级1成绩详情' });
        await act(async () => { fireEvent.click(card); });
        expect(view.queryByTestId('average-chart')).toBeNull();
        await act(async () => { fireEvent.mouseDown(view.getByRole('combobox', { name: '选择班级' })); });
        const all = await view.findByText('全部班级', { selector: '.ant-select-item-option-content' });
        await act(async () => { fireEvent.click(all); });
        await waitFor(() => expect(view.getByTestId('average-chart').textContent).toContain('班级2'));
        await act(async () => { rejectOld(new Error('旧班级失败')); });
        expect(JSON.parse(view.getByTestId('average-chart').textContent!)).toEqual([{ name: '班级2', avg: 42 }]);
        expect(JSON.parse(view.getByTestId('completion-chart').textContent!)).toEqual([
            { name: '班级2', graded: 2, submitted: 2, rejected: 0, notSubmitted: 1 },
        ]);
        expect(view.queryByText('旧班级失败')).toBeNull();
    });
});
