import { useExperimentStore } from '../../../contexts/ExperimentContext.zustand';
import type { SelectedBestModel } from '../../../store/experiment/types';

export const readLiveSelectedBestModel = (
  rendered: SelectedBestModel | null | undefined,
): SelectedBestModel | null => {
  try {
    const getState = useExperimentStore?.getState;
    if (typeof getState === 'function') {
      const live = getState().state?.selected_best_model;
      if (live !== undefined) return live;
    }
  } catch {
    // Tests may stub useExperiment without a live store.
  }
  return rendered ?? null;
};
