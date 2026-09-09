/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { GradeWeights as GradeWeightsApi, Class } from '../../types';

const r = (relativePath: string) => resolve(import.meta.dir, relativePath);
const apiGet = mock(async (_path: string, _options?: RequestInit): Promise<GradeWeightsApi> => {
    throw new Error('apiGet mock was not configured');
});
const apiPut = mock(async (_path: string, _payload?: unknown): Promise<unknown> => ({}));
const setSelectedTermId = mock((_termId: number) => {});

const classes: Class[] = [
    {
        class_id: 11,
        class_name: '甲班',
        class_code: 'A',
        term_id: 1,
        academic_year: '2025-2026',
        semester: 2,
        term_label: '2025-2026 第2学期',
        is_current_term: true,
        teacher_id: 7,
    },
    {
        class_id: 12,
        class_name: '乙班',
        class_code: 'B',
        term_id: 1,
        academic_year: '2025-2026',
        semester: 2,
        term_label: '2025-2026 第2学期',
        is_current_term: true,
        teacher_id: 7,
    },
];

const policy = (expFlowWeight: number): GradeWeightsApi => ({
    exp_flow_weight: expFlowWeight,
    exp_flow_demand_data_preparation: 5,
    exp_flow_demand_descriptive_stats: 5,
    exp_flow_demand_model_selection: 10,
    exp_flow_demand_generate_results: 10,
    exp_flow_production_inventory_calc: 10,
    exp_flow_production_service_level: 5,
    exp_flow_production_variable_calc: 5,
    exp_flow_production_plan_creation: 15,
    exp_flow_report_submission: 35,
    knowledge_test_weight: 100 - expFlowWeight - 40,
    model_quality_weight: 20,
    report_quality_weight: 20,
});

mock.module(r('../../../../utils/apiClient.ts'), () => ({
    apiClient: { get: apiGet, put: apiPut },
}));

mock.module(r('../../utils/useTermManagedClasses.ts'), () => ({
    formatAcademicTermLabel: (term: { term_label?: string; academic_year: string; semester: number }) => (
        term.term_label || `${term.academic_year} 第${term.semester}学期`
    ),
    useTermManagedClasses: () => ({
        terms: [{
            term_id: 1,
            academic_year: '2025-2026',
            semester: 2,
            term_label: '2025-2026 第2学期',
            is_active: true,
            created_at: '2026-01-01T00:00:00Z',
        }],
        selectedTermId: 1,
        setSelectedTermId,
        classes,
        isLoading: false,
        isLoadingTerms: false,
        error: null,
    }),
}));

const componentPath = resolve(import.meta.dir, './GradeWeights');
const { default: GradeWeights } = await import(`${componentPath}?load-safety-tests`);

const deferred = <T,>() => {
    let resolvePromise!: (value: T) => void;
    let rejectPromise!: (reason?: unknown) => void;
    const promise = new Promise<T>((resolve, reject) => {
        resolvePromise = resolve;
        rejectPromise = reject;
    });
    return { promise, resolve: resolvePromise, reject: rejectPromise };
};

const chooseClass = async (view: ReturnType<typeof render>, className: string) => {
    await act(async () => {
        fireEvent.mouseDown(view.getByRole('combobox', { name: '选择班级' }));
    });
    const option = await view.findByText(className);
    await act(async () => {
        fireEvent.click(option);
    });
};

const saveButton = (view: ReturnType<typeof render>) => (
    view.getByRole('button', { name: /保存设置/ }) as HTMLButtonElement
);

describe('GradeWeights load-bound mutation safety', () => {
    afterEach(cleanup);

    beforeEach(() => {
        apiGet.mockReset();
        apiPut.mockReset();
        apiPut.mockResolvedValue(policy(40));
        setSelectedTermId.mockReset();
    });

    it('shows a load error without presenting defaults as a saveable policy', async () => {
        apiGet.mockRejectedValueOnce(new Error('成绩权重读取失败'));
        const view = render(<GradeWeights />);

        await view.findByText('成绩权重读取失败');
        expect(saveButton(view).disabled).toBeTrue();
        expect((view.getByLabelText('实验流程权重百分比') as HTMLInputElement).value).toBe('');

        fireEvent.click(saveButton(view));
        expect(apiPut).not.toHaveBeenCalled();
    });

    it('disables saving while a newly selected class is still loading', async () => {
        const secondClassPolicy = deferred<GradeWeightsApi>();
        apiGet.mockImplementation(async (path: string) => {
            if (path.includes('/classes/11/')) return policy(40);
            return await secondClassPolicy.promise;
        });
        const view = render(<GradeWeights />);

        await waitFor(() => expect(saveButton(view).disabled).toBeFalse());
        await chooseClass(view, '乙班');
        await waitFor(() => {
            expect(apiGet).toHaveBeenCalledWith(
                '/classes/12/grading-policy',
                expect.any(Object),
            );
            expect(saveButton(view).disabled).toBeTrue();
        });

        fireEvent.click(saveButton(view));
        expect(apiPut).not.toHaveBeenCalled();

        await act(async () => {
            secondClassPolicy.resolve(policy(50));
            await secondClassPolicy.promise;
        });
        await waitFor(() => expect(saveButton(view).disabled).toBeFalse());
    });

    it('ignores a late response from an aborted class request', async () => {
        const firstClassPolicy = deferred<GradeWeightsApi>();
        apiGet.mockImplementation(async (path: string) => {
            if (path.includes('/classes/11/')) return await firstClassPolicy.promise;
            return policy(50);
        });
        const view = render(<GradeWeights />);

        await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
        await chooseClass(view, '乙班');
        await waitFor(() => expect(saveButton(view).disabled).toBeFalse());
        expect((view.getByLabelText('实验流程权重百分比') as HTMLInputElement).value).toBe('50');

        await act(async () => {
            firstClassPolicy.resolve(policy(40));
            await firstClassPolicy.promise;
        });
        expect((view.getByLabelText('实验流程权重百分比') as HTMLInputElement).value).toBe('50');
    });

    it('retains the loaded snapshot across edits/default reset and advances it after save', async () => {
        const baseline = policy(50);
        apiGet.mockResolvedValueOnce(baseline);
        apiPut.mockResolvedValue(policy(40));
        const view = render(<GradeWeights />);
        await waitFor(() => expect(saveButton(view).disabled).toBeFalse());
        await act(async () => { fireEvent.click(view.getByRole('button', { name: /恢复默认/ })); });
        await act(async () => { fireEvent.click(saveButton(view)); });
        await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(1));
        expect(apiPut.mock.calls[0]?.[1]).toMatchObject({ exp_flow_weight: 40, expected_weights: baseline });
        await waitFor(() => {
            expect(saveButton(view).disabled).toBeFalse();
            expect(saveButton(view).className).not.toContain('ant-btn-loading');
        });
        fireEvent.click(saveButton(view));
        await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(2));
        expect(apiPut.mock.calls[1]?.[1]).toMatchObject({ expected_weights: policy(40) });
    });

    it('blocks stale saves after 409 until the user explicitly reloads the latest policy', async () => {
        apiGet.mockResolvedValueOnce(policy(40)).mockResolvedValueOnce(policy(50));
        apiPut.mockRejectedValueOnce(Object.assign(new Error('权重冲突'), { status: 409 }));
        const view = render(<GradeWeights />);
        await waitFor(() => expect(saveButton(view).disabled).toBeFalse());
        fireEvent.click(saveButton(view));
        await view.findByText(/请点击“重新加载”/);
        expect(saveButton(view).disabled).toBeTrue();
        await act(async () => { fireEvent.click(view.getByRole('button', { name: '重新加载' })); });
        await waitFor(() => {
            expect(saveButton(view).disabled).toBeFalse();
            expect(saveButton(view).className).not.toContain('ant-btn-loading');
            expect((view.getByLabelText('实验流程权重百分比') as HTMLInputElement).value).toBe('50');
        });
        fireEvent.click(saveButton(view));
        await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(2));
        expect(apiPut.mock.calls[1]?.[1]).toMatchObject({ expected_weights: policy(50) });
    });

    it('does not apply an old save response to a newly selected class', async () => {
        const save = deferred<unknown>();
        apiGet.mockResolvedValueOnce(policy(40)).mockResolvedValueOnce(policy(50));
        apiPut.mockImplementationOnce(async () => await save.promise);
        const view = render(<GradeWeights />);
        await waitFor(() => expect(saveButton(view).disabled).toBeFalse());
        fireEvent.click(saveButton(view));
        await chooseClass(view, '乙班');
        await waitFor(() => expect((view.getByLabelText('实验流程权重百分比') as HTMLInputElement).value).toBe('50'));
        await act(async () => { save.resolve(policy(40)); await save.promise; });
        expect((view.getByLabelText('实验流程权重百分比') as HTMLInputElement).value).toBe('50');
    });

    it('saves only after the selected class policy has loaded successfully', async () => {
        const loadedPolicy = policy(40);
        apiGet.mockResolvedValueOnce(loadedPolicy);
        const view = render(<GradeWeights />);

        await waitFor(() => expect(saveButton(view).disabled).toBeFalse());
        fireEvent.click(saveButton(view));

        await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(1));
        expect(apiPut).toHaveBeenCalledWith('/classes/11/grading-policy', { ...loadedPolicy, expected_weights: loadedPolicy });
    });
});
