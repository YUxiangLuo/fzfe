/// <reference lib="dom" />
import { resolve } from 'node:path';
import { Profiler } from 'react';
import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { useExperimentStore } from '../store/experiment/store';
import { buildInitialState } from '../store/experiment/initialState';
import { buildInitialUiState } from '../store/experiment/storeHelpers';
import { ConfirmProvider } from '../shared/contexts/ConfirmContext';
import { ToastProvider } from '../shared/contexts/ToastContext';
import { ExperimentStoreProvider } from '../contexts/ExperimentStoreProvider';

mock.module(resolve(import.meta.dir, '../../../utils/apiClient.ts'), () => ({
    apiClient: { get: mock(async () => ({ user_id: 1, username: 'student', full_name: 'Student', role: 'Student' })) },
}));
const { default: Header } = await import('./Header');
const { default: Sidebar } = await import('./Sidebar');

beforeEach(() => useExperimentStore.setState({
    state: { ...buildInitialState(), current_step: 3, highest_completed_step: 2 },
    ui: { ...buildInitialUiState(), loading: false },
    initialize: async () => useExperimentStore.getState().state,
    productSalesData: null, productFieldOptions: null,
}));

describe('navigation store subscriptions', () => {
    it('ignores unrelated metrics and submit state while responding to progress and training locks', async () => {
        const headerCommits = mock(() => {});
        const sidebarCommits = mock(() => {});
        const view = render(<MemoryRouter><ConfirmProvider>
            <Profiler id="header" onRender={headerCommits}><Header /></Profiler>
            <Profiler id="sidebar" onRender={sidebarCommits}><Sidebar /></Profiler>
        </ConfirmProvider></MemoryRouter>);
        await view.findByText('student');
        const before = [headerCommits.mock.calls.length, sidebarCommits.mock.calls.length];
        await act(async () => useExperimentStore.setState(store => ({
            state: { ...store.state, moving_average_metrics_rmse: 12, state_version: 10 },
            ui: { ...store.ui, isSubmitting: true, salesDataError: 'unrelated error' },
        })));
        expect([headerCommits.mock.calls.length, sidebarCommits.mock.calls.length]).toEqual(before);
        await act(async () => useExperimentStore.setState(store => ({
            state: { ...store.state, current_step: 4, highest_completed_step: 3 },
        })));
        expect(view.getByText('3/7')).toBeTruthy();
        expect(sidebarCommits.mock.calls.length).toBeGreaterThan(before[1]!);
        expect(headerCommits.mock.calls.length).toBe(before[0]!);
        await act(async () => useExperimentStore.setState(store => ({ ui: { ...store.ui, isTrainingLocked: true } })));
        await waitFor(() => expect((view.getByRole('button', { name: '退出登录' }) as HTMLButtonElement).disabled).toBe(true));
        expect(view.getByRole('link', { name: '实验介绍' }).getAttribute('aria-disabled')).toBe('true');
        expect(view.getByRole('navigation', { name: '实验步骤' }).querySelectorAll('a')).toHaveLength(0);
    });

    it('does not rerender the data-loading provider when only metrics or training UI change', async () => {
        const commits = mock(() => {});
        render(<ToastProvider><Profiler id="provider" onRender={commits}>
            <ExperimentStoreProvider><p>实验工作区</p></ExperimentStoreProvider>
        </Profiler></ToastProvider>);
        const baseline = commits.mock.calls.length;
        await act(async () => useExperimentStore.setState(store => ({
            state: { ...store.state, arima_metrics_rmse: 10, state_version: 2 },
            ui: { ...store.ui, isTrainingLocked: true, isSubmitting: true },
        })));
        expect(commits.mock.calls.length).toBe(baseline);
    });
});
