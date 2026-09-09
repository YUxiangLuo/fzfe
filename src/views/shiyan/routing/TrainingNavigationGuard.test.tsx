/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { buildInitialState } from '../store/experiment/initialState';
import type { ExperimentState } from '../store/experiment/types';

mock.restore();

const r = (p: string) => resolve(import.meta.dir, p);

let storedStudentToken: string | null = 'student-token';
const getStoredToken = mock((_portal?: string): string | null => storedStudentToken);
const redirectToLogin = mock(() => {});

mock.module(
  r('../../../utils/session.ts'),
  () => ({
    SESSION_TOKEN_KEY: 'token',
    STUDENT_SESSION_TOKEN_KEY: 'studentToken',
    getStoredToken,
    redirectToLogin,
  }),
);

let authoritativeState: ExperimentState = buildInitialState();
const initialize = mock(async (
  _options?: { throwOnError?: boolean; background?: boolean },
): Promise<ExperimentState> => authoritativeState);
let experimentValue = {
  ui: {
    loading: false,
    isTrainingLocked: false,
    trainingLockPath: null as string | null,
  },
  state: buildInitialState(),
  initialize,
};

mock.module(
  r('../contexts/ExperimentContext.zustand.tsx'),
  () => ({
    useExperiment: () => experimentValue,
    useExperimentStore: (selector: (store: typeof experimentValue) => unknown) => selector(experimentValue),
  }),
);

const LocationDisplay = () => {
  const location = useLocation();
  return <div data-testid="location-display">{location.pathname}</div>;
};

const guardTree = (
  Guard: React.FC<{ children: React.ReactNode }>,
  initialEntry: string,
  children: React.ReactNode = <div>guarded content</div>,
) => (
  <MemoryRouter initialEntries={[initialEntry]}>
    <Guard>{children}</Guard>
    <LocationDisplay />
  </MemoryRouter>
);

const renderGuard = async (
  initialEntry: string,
  children?: React.ReactNode,
) => {
  const { TrainingNavigationGuard } = await import('./TrainingNavigationGuard');
  return render(guardTree(TrainingNavigationGuard, initialEntry, children));
};

const createStorageEvent = (key: string, newValue: string | null) => {
  const event = new Event('storage') as StorageEvent;
  Object.defineProperties(event, {
    key: { configurable: true, value: key },
    newValue: { configurable: true, value: newValue },
  });
  return event;
};

const createBeforeUnloadEvent = () => {
  const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
  Object.defineProperty(event, 'returnValue', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: undefined,
  });
  return event;
};

describe('TrainingNavigationGuard', () => {
  let view: RenderResult | null = null;

  beforeEach(() => {
    storedStudentToken = 'student-token';
    getStoredToken.mockReset();
    getStoredToken.mockImplementation((_portal?: string) => storedStudentToken);
    redirectToLogin.mockReset();
    authoritativeState = { ...buildInitialState(), experiment_id: 777 };
    initialize.mockReset();
    initialize.mockImplementation(async () => authoritativeState);
    experimentValue = {
      ui: {
        loading: false,
        isTrainingLocked: false,
        trainingLockPath: null,
      },
      state: { ...buildInitialState(), experiment_id: 777 },
      initialize,
    };
  });

  afterEach(() => {
    if (view) {
      view.unmount();
      view = null;
    }
    mock.clearAllMocks();
  });

  it.each(['/report', '/report/', '/industry', '/quiz', '/production/steps'])('resolves a deep link without an active experiment through report status: %s', async (pathname) => {
    experimentValue.state = buildInitialState();
    view = await renderGuard(pathname);
    await waitFor(() => expect(view!.getByTestId('location-display').textContent).toBe('/'));
  });

  it.each(['/', '/introduction', '/introduction/', '/profile', '/profile/'])('keeps no-experiment entry routes accessible: %s', async (pathname) => {
    experimentValue.state = buildInitialState();
    view = await renderGuard(pathname);
    expect(view.getByTestId('location-display').textContent).toBe(pathname);
  });

  it('does not redirect a deep link before initial hydration finishes', async () => {
    experimentValue.state = buildInitialState();
    experimentValue.ui.loading = true;
    view = await renderGuard('/report');
    expect(view.getByTestId('location-display').textContent).toBe('/report');
  });

  it('renders children and does not block beforeunload when training is unlocked', async () => {
    view = await renderGuard('/model');

    expect(view.getByText('guarded content')).toBeDefined();
    expect(view.getByTestId('location-display').textContent).toBe('/model');

    const event = createBeforeUnloadEvent();
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(event.returnValue).toBeUndefined();
    expect(initialize).not.toHaveBeenCalled();
  });

  it('strictly refreshes on focus and converges a submitted attempt to report status', async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        status: 'In Progress',
        current_step: 4,
      },
    };
    authoritativeState = buildInitialState();

    view = await renderGuard('/introduction');
    expect(initialize).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('focus'));

    await waitFor(() => {
      expect(initialize).toHaveBeenCalledWith({
        throwOnError: true,
        background: true,
      });
      expect(view!.getByTestId('location-display').textContent).toBe('/');
    });
  });

  it('refreshes authority on profile focus without navigating away from the form', async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        status: 'In Progress',
        current_step: 4,
      },
    };
    authoritativeState = {
      ...buildInitialState(),
      experiment_id: 888,
      retry_of_experiment_id: 777,
      status: 'In Progress',
      current_step: 3,
      highest_completed_step: 2,
    };

    view = await renderGuard('/profile');
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => {
      expect(initialize).toHaveBeenCalledTimes(1);
      expect(initialize).toHaveBeenCalledWith({
        throwOnError: true,
        background: true,
      });
      expect(view!.getByTestId('location-display').textContent).toBe('/profile');
    });
  });

  it('does not supersede the initial hydration on focus', async () => {
    experimentValue = {
      ...experimentValue,
      ui: {
        ...experimentValue.ui,
        loading: true,
      },
    };

    view = await renderGuard('/introduction');
    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();

    expect(initialize).not.toHaveBeenCalled();
    expect(view.getByTestId('location-display').textContent).toBe('/introduction');
  });

  it('strictly refreshes on visibility and enters a newer retry attempt', async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        status: 'Completed',
        current_step: 7,
        highest_completed_step: 7,
      },
    };
    authoritativeState = {
      ...buildInitialState(),
      experiment_id: 888,
      retry_of_experiment_id: 777,
      status: 'In Progress',
      current_step: 4,
      highest_completed_step: 3,
    };

    view = await renderGuard('/report');
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => {
      expect(initialize).toHaveBeenCalledWith({
        throwOnError: true,
        background: true,
      });
      expect(view!.getByTestId('location-display').textContent).toBe('/data');
    });
  });

  it('keeps an unsaved local selection mounted while focus authority refresh is pending', async () => {
    let resolveRefresh!: (state: ExperimentState) => void;
    initialize.mockImplementation((options) => {
      if (!options?.background) {
        experimentValue = {
          ...experimentValue,
          ui: { ...experimentValue.ui, loading: true },
        };
      }
      return new Promise<ExperimentState>((resolve) => {
        resolveRefresh = resolve;
      });
    });

    const DraftSelection = () => {
      const [selection, setSelection] = useState('');
      return (
        <input
          aria-label="临时选择"
          value={selection}
          onChange={(event) => setSelection(event.target.value)}
        />
      );
    };
    const BlockingLoadingBoundary = ({ children }: { children: React.ReactNode }) => (
      experimentValue.ui.loading ? <div>blocking hydration</div> : <>{children}</>
    );
    const guardedDraft = (
      <BlockingLoadingBoundary>
        <DraftSelection />
      </BlockingLoadingBoundary>
    );

    view = await renderGuard('/company', guardedDraft);
    const input = view.getByLabelText('临时选择') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '尚未保存的企业' } });

    window.dispatchEvent(new Event('focus'));
    view.rerender(guardTree(
      (await import('./TrainingNavigationGuard')).TrainingNavigationGuard,
      '/company',
      guardedDraft,
    ));

    expect(initialize).toHaveBeenCalledWith({
      throwOnError: true,
      background: true,
    });
    expect(view.queryByText('blocking hydration')).toBeNull();
    expect((view.getByLabelText('临时选择') as HTMLInputElement).value).toBe('尚未保存的企业');

    await act(async () => {
      resolveRefresh(authoritativeState);
    });

    expect((view.getByLabelText('临时选择') as HTMLInputElement).value).toBe('尚未保存的企业');
  });

  it('converges a completed attempt without a report to report recovery', async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...buildInitialState(),
        experiment_id: 777,
        status: 'In Progress',
        current_step: 7,
      },
    };
    authoritativeState = {
      ...buildInitialState(),
      experiment_id: 777,
      status: 'Completed',
      current_step: 7,
      highest_completed_step: 7,
    };

    view = await renderGuard('/production/steps');
    window.dispatchEvent(new Event('focus'));

    await waitFor(() => {
      expect(view!.getByTestId('location-display').textContent).toBe('/report');
    });
  });

  it('fails closed when another tab clears the effective student session', async () => {
    experimentValue = {
      ...experimentValue,
      ui: {
        loading: false,
        isTrainingLocked: true,
        trainingLockPath: '/model',
      },
    };

    view = await renderGuard('/model');
    storedStudentToken = null;
    window.dispatchEvent(createStorageEvent('studentToken', null));

    expect(getStoredToken).toHaveBeenCalledWith('student');
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
    expect(initialize).not.toHaveBeenCalled();
  });

  it('reads legacy student-session changes and ignores other portal token events', async () => {
    view = await renderGuard('/introduction');

    storedStudentToken = null;
    window.dispatchEvent(createStorageEvent('teacherToken', null));
    expect(getStoredToken).not.toHaveBeenCalled();
    expect(redirectToLogin).not.toHaveBeenCalled();

    storedStudentToken = 'legacy-student-token';
    window.dispatchEvent(createStorageEvent('token', 'legacy-student-token'));
    expect(getStoredToken).toHaveBeenCalledWith('student');
    expect(redirectToLogin).not.toHaveBeenCalled();

    storedStudentToken = null;
    window.dispatchEvent(createStorageEvent('token', null));
    expect(redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it('redirects to the locked training path when navigating away during training', async () => {
    experimentValue = {
      ...experimentValue,
      ui: {
        loading: false,
        isTrainingLocked: true,
        trainingLockPath: '/model',
      },
    };

    view = await renderGuard('/evaluation');

    await waitFor(() => {
      expect(view!.getByTestId('location-display').textContent).toBe('/model');
    });
    expect(view.getByText('guarded content')).toBeDefined();

    window.dispatchEvent(new Event('focus'));
    expect(initialize).not.toHaveBeenCalled();
  });

  it('keeps the user on the locked path and cleans up the beforeunload listener on unmount', async () => {
    experimentValue = {
      ...experimentValue,
      ui: {
        loading: false,
        isTrainingLocked: true,
        trainingLockPath: '/model',
      },
    };

    view = await renderGuard('/model/');

    expect(view.getByText('guarded content')).toBeDefined();
    expect(view.getByTestId('location-display').textContent).toContain('/model');

    const activeEvent = createBeforeUnloadEvent();
    window.dispatchEvent(activeEvent);

    expect(activeEvent.defaultPrevented).toBe(true);
    expect(activeEvent.returnValue).toBe('');

    view.unmount();
    view = null;

    const afterUnmountEvent = createBeforeUnloadEvent();
    window.dispatchEvent(afterUnmountEvent);

    expect(afterUnmountEvent.defaultPrevented).toBe(false);
    expect(afterUnmountEvent.returnValue).toBeUndefined();
  });
});
