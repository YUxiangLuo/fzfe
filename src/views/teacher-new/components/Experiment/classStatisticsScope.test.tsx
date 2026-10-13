/// <reference lib="dom" />
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { Class } from '../../types';

const classes: Class[] = [11, 12].map((id) => ({
    class_id: id, class_name: id === 11 ? '甲班' : '乙班', class_code: String(id),
    term_id: 1, academic_year: '2026-2027', semester: 1, term_label: '第一学期',
    is_current_term: true, teacher_id: 7,
}));
let selectedTermId = 1;
let termClasses = classes;
let classLoadError: string | null = null;
const apiGet = mock(async (_path: string, _options?: RequestInit): Promise<unknown[]> => []);
mock.module(resolve(import.meta.dir, '../../../../utils/apiClient.ts'), () => ({ apiClient: { get: apiGet } }));
mock.module(resolve(import.meta.dir, '../../utils/useTermManagedClasses.ts'), () => ({
    formatAcademicTermLabel: () => '第一学期',
    useTermManagedClasses: () => ({
        terms: [], selectedTermId, setSelectedTermId: () => {}, classes: termClasses,
        isLoading: false, isLoadingTerms: false, error: classLoadError,
    }),
}));
const { default: ExperimentReports } = await import('./ExperimentReports');
const { default: ExperimentProgress } = await import('./ExperimentProgress');
const { default: ExperimentLogs } = await import('./ExperimentLogs');

const deferred = () => {
    let resolve!: (rows: unknown[]) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<unknown[]>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
};
// Deliberately asymmetric classes; the mock ignores AbortSignal so late-response
// protection must come from the component, not from the mocked transport.
const rows = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => ({
    user_id: i + 1, student_id: i + 1, username: `${prefix}${i}`, full_name: `${prefix}学生${i}`,
    experiment_id: null, report_id: null, status: null, grade: null,
    submitted_at: null, pdf_file_path: null, feedback: null, grader_name: null,
    review_revision: null, current_step: null, highest_completed_step: null,
    start_time: null, last_activity_at: null, completion_time: null,
    timeline: [], steps: [], experiments: [],
}));
const chooseClass = async (view: ReturnType<typeof render>, name: string) => {
    await act(async () => { fireEvent.mouseDown(view.getByRole('combobox', { name: '选择班级' })); });
    const option = await view.findByText(name, { selector: '.ant-select-item-option-content' });
    await act(async () => { fireEvent.click(option); });
};
const studentCount = (view: ReturnType<typeof render>) =>
    view.container.querySelector('.ant-statistic-content-value')?.textContent;

describe('class-scoped statistics and rows', () => {
    beforeEach(() => {
        apiGet.mockReset();
        selectedTermId = 1;
        termClasses = classes;
        classLoadError = null;
    });
    afterEach(cleanup);

    it('reports: averages only graded reports, preserving zero and excluding rejected scores', async () => {
        const reportRows = rows('报告', 4).map((row, i) => ({
            ...row, report_id: i + 1, experiment_id: i + 1,
            status: ['graded', 'graded', 'rejected', 'submitted'][i], grade: [0, 80, 99, 70][i],
        }));
        apiGet.mockResolvedValue(reportRows);
        const view = render(<ExperimentReports />);
        await waitFor(() => expect(studentCount(view)).toBe('4'));
        expect(Array.from(view.container.querySelectorAll('.ant-statistic-content-value'), x => x.textContent))
            .toEqual(['4', '3', '1', '40.0']);
        await act(async () => {
            const input = view.getByPlaceholderText('学号或姓名');
            fireEvent.focusIn(input);
            fireEvent.input(input, { target: { value: ' 报告0 ' } });
            fireEvent.keyUp(input, { key: '0' });
        });
        expect(view.queryByText('报告学生0') !== null).toBeTrue();
        expect(view.queryByText('报告学生1') === null).toBeTrue();
        // Search filters rows, not the whole-class statistics.
        expect(studentCount(view)).toBe('4');
    });

    it('progress: includes unstarted students and uses completed steps rather than event count', async () => {
        apiGet.mockResolvedValue(rows('进度', 3).map((row, i) => ({
            ...row, status: ['Completed', 'In Progress', null][i],
            highest_completed_step: [7, 3, 0][i],
        })));
        const view = render(<ExperimentProgress />);
        await waitFor(() => expect(studentCount(view)).toBe('3'));
        expect(Array.from(view.container.querySelectorAll('.ant-statistic-content-value'), x => x.textContent))
            .toEqual(['3', '1', '1', '1', '48']);
    });

    it('progress: rounds only the final class average, including unstarted students', async () => {
        apiGet.mockResolvedValue(rows('进度', 5).map((row, i) => ({
            ...row, highest_completed_step: [0, 0, 0, 2, 2][i],
        })));
        const view = render(<ExperimentProgress />);
        await waitFor(() => expect(studentCount(view)).toBe('5'));
        // Four completed steps out of 35 possible: 11.428…%, not
        // the 12% obtained by averaging rounded 0/0/0/29/29 percentages.
        expect(view.container.querySelectorAll('.ant-statistic-content-value')[4]?.textContent).toBe('11');
    });

    it('logs: divides duration by experiment count, not student count', async () => {
        apiGet.mockResolvedValue(rows('日志', 3).map((row, i) => ({
            ...row, experiments: i === 0 ? [60, 180].map((duration, index) => ({
                experiment_id: index + 1, status: 'Completed', total_active_duration_seconds: duration,
                current_step: 7, highest_completed_step: 7, start_time: null, last_activity_at: null,
                completion_time: null, selected_industry: null, selected_company: null, selected_product: null,
            })) : [],
        })));
        const view = render(<ExperimentLogs />);
        await waitFor(() => expect(studentCount(view)).toBe('3'));
        expect(Array.from(view.container.querySelectorAll('.ant-statistic-content-value'), x => x.textContent))
            .toEqual(['3', '2', '4分钟', '2分钟']);
    });

    for (const [name, Component] of [
        ['reports', ExperimentReports], ['progress', ExperimentProgress], ['logs', ExperimentLogs],
    ] as const) {
        it(`${name}: distinguishes no managed classes from a class-list failure and an empty class`, async () => {
            termClasses = [];
            const view = render(<Component />);
            await view.findByText('当前学期暂无可管理的班级，请联系教师或管理员');
            expect(view.queryByText('请先选择班级')).toBeNull();
            classLoadError = '网络错误';
            view.rerender(<Component />);
            await view.findByText('班级加载失败，请重试');
            expect(view.queryByText('当前学期暂无可管理的班级，请联系教师或管理员')).toBeNull();
            classLoadError = null;
            termClasses = classes;
            apiGet.mockResolvedValue([]);
            view.rerender(<Component />);
            await waitFor(() => expect(studentCount(view)).toBe('0'));
            await view.findByText('暂无数据');
        });

        it(`${name}: changes page size without changing class statistics and resets for a smaller class`, async () => {
            apiGet.mockResolvedValueOnce(rows('甲', 61)).mockResolvedValueOnce(rows('乙', 2));
            const view = render(<Component />);
            const visibleRows = () => view.container.querySelectorAll('.ant-table-tbody > tr.ant-table-row');
            await waitFor(() => expect(studentCount(view)).toBe('61'));
            expect(visibleRows().length).toBe(10);
            await act(async () => {
                fireEvent.mouseDown(view.container.querySelector('.ant-pagination-options [role="combobox"]')!);
            });
            const option = await view.findByText('20 / page', { selector: '.ant-select-item-option-content' });
            await act(async () => { fireEvent.click(option); });
            await waitFor(() => expect(visibleRows().length).toBe(20));
            await act(async () => { fireEvent.click(view.container.querySelector('.ant-pagination-next')!); });
            expect(visibleRows()[0]?.textContent).toContain('甲学生20');
            if (name === 'reports') expect(visibleRows()[0]?.querySelector('td')?.textContent).toBe('21');
            expect(studentCount(view)).toBe('61');
            await chooseClass(view, '乙班');
            await waitFor(() => expect(studentCount(view)).toBe('2'));
            expect(visibleRows().length).toBe(2);
            expect(visibleRows()[0]?.textContent).toContain('乙学生0');
        });

        it(`${name}: hides old statistics and rows during A → B → A and ignores late B`, async () => {
            const b = deferred();
            const secondA = deferred();
            apiGet.mockResolvedValueOnce(rows('旧甲', 2))
                .mockReturnValueOnce(b.promise).mockReturnValueOnce(secondA.promise);
            const view = render(<Component />);
            await waitFor(() => expect(studentCount(view)).toBe('2'));
            await chooseClass(view, '乙班');
            expect(studentCount(view)).toBe('—');
            expect(view.queryByText('旧甲学生0')).toBeNull();
            await chooseClass(view, '甲班');
            expect(studentCount(view)).toBe('—');
            await act(async () => { secondA.resolve(rows('新甲', 3)); });
            await waitFor(() => expect(studentCount(view)).toBe('3'));
            await act(async () => { b.resolve(rows('迟到乙', 5)); });
            expect(studentCount(view)).toBe('3');
            expect(view.queryByText('迟到乙学生0')).toBeNull();
        });

        it(`${name}: distinguishes a failed class load from a genuinely empty class`, async () => {
            const b = deferred();
            apiGet.mockResolvedValueOnce(rows('甲', 2)).mockReturnValueOnce(b.promise)
                .mockResolvedValueOnce([]);
            const view = render(<Component />);
            await waitFor(() => expect(studentCount(view)).toBe('2'));
            await chooseClass(view, '乙班');
            await act(async () => { b.reject(new Error('乙班读取失败')); });
            await view.findByText('乙班读取失败');
            expect(studentCount(view)).toBe('—');
            await chooseClass(view, '甲班');
            await waitFor(() => expect(studentCount(view)).toBe('0'));
        });

        it(`${name}: does not fetch or display the previous term's selected class`, async () => {
            const oldB = deferred();
            const newTerm = deferred();
            apiGet.mockResolvedValueOnce(rows('旧甲', 2))
                .mockReturnValueOnce(oldB.promise).mockReturnValueOnce(newTerm.promise);
            const view = render(<Component />);
            await waitFor(() => expect(studentCount(view)).toBe('2'));
            await chooseClass(view, '乙班');
            selectedTermId = 2;
            view.rerender(<Component />);
            // The new term's class list has not arrived yet.
            expect(apiGet).toHaveBeenCalledTimes(2);
            await act(async () => { oldB.resolve(rows('旧乙', 5)); });
            expect(studentCount(view)).toBe('—');
            termClasses = [{ ...classes[0]!, class_id: 21, term_id: 2, class_name: '新学期班级' }];
            view.rerender(<Component />);
            await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(3));
            expect(apiGet.mock.calls[2]?.[0]).toContain('/classes/21/');
            await act(async () => { newTerm.resolve(rows('新学期', 4)); });
            await waitFor(() => expect(studentCount(view)).toBe('4'));
            expect(view.queryByText('旧乙学生0')).toBeNull();
        });
    }
});
