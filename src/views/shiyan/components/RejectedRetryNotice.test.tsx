/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

mock.restore();

const apiGet = mock(async (): Promise<any> => null);
const r = (path: string) => resolve(import.meta.dir, path);

mock.module(r('../../../utils/apiClient.ts'), () => ({
  apiClient: { get: apiGet },
}));

describe('RejectedRetryNotice', () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  afterEach(() => {
    mock.clearAllMocks();
  });

  it('restores the parent rejection reason and status-page entry after a retry-page refresh', async () => {
    apiGet.mockResolvedValueOnce({
      is_rejected: false,
      has_report: false,
      redo_in_progress: true,
      experiment: { experiment_id: 777, retry_of_experiment_id: 123 },
      rejected_report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: 'archived',
        pdf_file_path: '/reports/parent-9.pdf',
        pdf_file_available: true,
        status: 'rejected',
        submitted_at: '2026-03-01T11:30:00Z',
        grade: null,
        feedback: '补齐误差分析后完整重做',
        graded_by: 5,
      },
    });
    const { default: RejectedRetryNotice } = await import('./RejectedRetryNotice');
    const view = render(
      <MemoryRouter initialEntries={['/industry']}>
        <RejectedRetryNotice retryOfExperimentId={123} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        view.getByRole('complementary', { name: '驳回重做提示' }).textContent,
      ).toContain('补齐误差分析后完整重做');
    });
    expect(
      view
        .getByRole('complementary', { name: '驳回重做提示' })
        .getAttribute('aria-live'),
    ).toBe('polite');
    expect(view.getByRole('link', { name: /查看驳回说明与原报告/ }).getAttribute('href')).toBe('/');
    expect(apiGet).toHaveBeenCalledWith('/my-latest-report-status', expect.objectContaining({
      signal: expect.any(AbortSignal),
    }));
  });

  it('does not make an extra status request for a normal experiment', async () => {
    const { default: RejectedRetryNotice } = await import('./RejectedRetryNotice');
    const view = render(
      <MemoryRouter>
        <RejectedRetryNotice retryOfExperimentId={null} />
      </MemoryRouter>,
    );

    expect(view.queryByRole('complementary', { name: '驳回重做提示' })).toBeNull();
    expect(apiGet).not.toHaveBeenCalled();
  });
});
