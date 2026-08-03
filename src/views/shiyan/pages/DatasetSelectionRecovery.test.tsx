/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, describe, expect, it, mock } from 'bun:test';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

mock.restore();

const r = (path: string) => resolve(import.meta.dir, path);
const getIndustries = mock(async (): Promise<string[]> => []);

mock.module(r('../services/datasets.ts'), () => ({
  getIndustries,
  getCompanies: mock(async () => []),
  getProducts: mock(async () => []),
}));

mock.module(r('../contexts/ExperimentContext.zustand.tsx'), () => ({
  useExperiment: () => ({
    state: {
      selected_industry: null,
      highest_completed_step: 0,
    },
    ui: {
      isSubmitting: false,
    },
    handleIndustryChange: mock(async () => undefined),
    recordStepEvent: mock(async () => undefined),
  }),
}));

mock.module(r('../shared/contexts/ConfirmContext.tsx'), () => ({
  useConfirm: () => ({ confirm: mock(async () => true) }),
}));

mock.module(r('../hooks/useStepStartRecorder.ts'), () => ({
  useStepStartRecorder: () => undefined,
}));

describe('dataset selection recovery', () => {
  afterEach(() => {
    cleanup();
    getIndustries.mockReset();
  });

  it('retries the industry request after a network failure', async () => {
    getIndustries
      .mockRejectedValueOnce(new Error('网络连接失败，请检查网络连接后重试'))
      .mockResolvedValueOnce(['Dogfood标准制造业']);
    const { default: IndustrySelection } = await import('./IndustrySelection');
    let view!: ReturnType<typeof render>;

    await act(async () => {
      view = render(
        <MemoryRouter>
          <IndustrySelection />
        </MemoryRouter>,
      );
    });

    const retryButton = await view.findByRole('button', { name: '重试加载行业列表' });
    expect(view.getByRole('alert').textContent).toContain('网络连接失败');
    fireEvent.click(retryButton);

    await waitFor(
      () => expect(view.getByRole('button', { name: '选择行业：Dogfood标准制造业' })).toBeDefined(),
      { timeout: 1500 },
    );
    expect(getIndustries).toHaveBeenCalledTimes(2);
  });
});
