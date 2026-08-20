/// <reference types="bun-types" />

import { describe, expect, it, mock } from 'bun:test';
import { resolve } from 'path';

const getState = mock(() => ({
  state: { selected_best_model: 'arima' as const },
}));

mock.module(resolve(import.meta.dir, '../../../contexts/ExperimentContext.zustand.tsx'), () => ({
  useExperimentStore: { getState },
}));

describe('readLiveSelectedBestModel', () => {
  it('prefers the live store over the rendered snapshot', async () => {
    const { readLiveSelectedBestModel } = await import('./liveExperimentState');
    expect(readLiveSelectedBestModel('ma')).toBe('arima');
  });

  it('falls back to the rendered snapshot when the live store has no model', async () => {
    getState.mockReturnValueOnce({ state: { selected_best_model: undefined } } as never);
    const { readLiveSelectedBestModel } = await import('./liveExperimentState');
    expect(readLiveSelectedBestModel('ma')).toBe('ma');
  });
});
