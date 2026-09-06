/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { fireEvent, render, waitFor } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

mock.restore();

const r = (p: string) => resolve(import.meta.dir, p);
let productPageFailed = false;

let experimentValue = {
  ui: {
    loading: false,
  },
  state: {
    current_step: 3,
    highest_completed_step: 2,
    quiz_about_model_completed: false,
    quiz_about_plan_completed: false,
    status: 'In Progress',
    selected_ensemble_models: ['weighted_ensemble'],
    ensemble_weighted_completed: true,
    ensemble_boosting_completed: false,
    ensemble_stacking_completed: false,
  },
  isStepUnlocked: (_step: number) => true,
};

mock.module(
  r('../contexts/ExperimentContext.zustand.tsx'),
  () => ({
    useExperiment: () => experimentValue,
    useExperimentStore: (selector: (store: typeof experimentValue) => unknown) => selector(experimentValue),
  }),
);

mock.module(r('../components/Header.tsx'), () => ({
  default: () => <div data-testid="header">header</div>,
}));

mock.module(r('../components/Sidebar.tsx'), () => ({
  default: () => <div data-testid="sidebar">sidebar</div>,
}));

mock.module(r('../components/RejectedRetryNotice.tsx'), () => ({
  default: () => <div data-testid="retry-notice" />,
}));

mock.module(r('../pages/IndustrySelection.tsx'), () => ({
  default: () => <div>industry page</div>,
}));

mock.module(r('../pages/CompanySelection.tsx'), () => ({
  default: () => <div>company page</div>,
}));

mock.module(r('../pages/ProductSelection.tsx'), () => ({
  default: () => {
    if (productPageFailed) throw new Error('product page failed');
    return <div>product page</div>;
  },
}));

mock.module(r('../pages/HistoricalData.tsx'), () => ({
  default: () => <div>data page</div>,
}));

mock.module(r('../pages/ModelBuilding.tsx'), () => ({
  default: () => <div>model page</div>,
}));

mock.module(r('../pages/ResultEvaluation.tsx'), () => ({
  default: () => <div>evaluation page</div>,
}));

mock.module(r('../pages/production/ProductionPlanPageV2.tsx'), () => ({
  default: () => <div>production page</div>,
}));

const LocationDisplay = () => {
  const location = useLocation();
  return <div data-testid="location-display">{location.pathname}</div>;
};

const renderMainLayout = async (initialEntry: string) => {
  const { MainLayout } = await import('./MainLayout');

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <>
        <Routes>
          <Route path="/*" element={<MainLayout />} />
        </Routes>
        <LocationDisplay />
      </>
    </MemoryRouter>,
  );
};

describe('MainLayout', () => {
  let view: RenderResult | null = null;

  beforeEach(() => {
    productPageFailed = false;
    experimentValue = {
      ui: {
        loading: false,
      },
      state: {
        current_step: 3,
        highest_completed_step: 2,
        quiz_about_model_completed: false,
        quiz_about_plan_completed: false,
        status: 'In Progress',
        selected_ensemble_models: ['weighted_ensemble'],
        ensemble_weighted_completed: true,
        ensemble_boosting_completed: false,
        ensemble_stacking_completed: false,
      },
      isStepUnlocked: () => true,
    };
  });

  afterEach(() => {
    if (view) {
      view.unmount();
      view = null;
    }
    mock.clearAllMocks();
  });

  it('keeps the shell and experiment state while a failed page is retried', async () => {
    productPageFailed = true;
    const originalState = experimentValue.state;
    view = await renderMainLayout('/product');
    await view.findByRole('heading', { name: '页面暂时无法显示' });
    expect(view.getByTestId('header')).toBeTruthy();
    expect(view.getByTestId('sidebar')).toBeTruthy();
    expect(experimentValue.state).toBe(originalState);
    productPageFailed = false;
    fireEvent.click(view.getByRole('button', { name: '重试当前页面' }));
    await view.findByText('product page');
    expect(view.queryByRole('alert')).toBeNull();
    expect(experimentValue.state).toBe(originalState);
  });

  it('shows the experiment loading state before the main shell renders', async () => {
    experimentValue = {
      ...experimentValue,
      ui: {
        loading: true,
      },
    };

    view = await renderMainLayout('/industry');

    expect(view.getByText('正在加载实验数据...')).toBeDefined();
    expect(view.queryByTestId('header')).toBeNull();
    expect(view.queryByTestId('sidebar')).toBeNull();
  });

  it('renders the shared shell and sidebar on regular experiment routes', async () => {
    view = await renderMainLayout('/industry');

    expect(view.getByTestId('header')).toBeDefined();
    expect(view.getByTestId('sidebar')).toBeDefined();

    await waitFor(() => {
      expect(view!.getByText('industry page')).toBeDefined();
    });
  });

  it('hides the sidebar on production routes while still rendering the route content', async () => {
    view = await renderMainLayout('/production/plan');

    expect(view.getByTestId('header')).toBeDefined();
    expect(view.queryByTestId('sidebar')).toBeNull();

    await waitFor(() => {
      expect(view!.getByText('production page')).toBeDefined();
    });
  });

  it('redirects locked step routes to the authoritative resume step inside the shared shell', async () => {
    experimentValue = {
      ...experimentValue,
      isStepUnlocked: (step: number) => step < 6,
    };

    view = await renderMainLayout('/evaluation');

    expect(view.getByTestId('header')).toBeDefined();
    expect(view.getByTestId('sidebar')).toBeDefined();

    await waitFor(() => {
      expect(view!.getByTestId('location-display').textContent).toBe('/product');
    });
    expect(view.queryByText('evaluation page')).toBeNull();
    expect(view.getByText('product page')).toBeDefined();
  });

  it('redirects evaluation back to ensemble selection when selected ensemble models are incomplete', async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...experimentValue.state,
        selected_ensemble_models: ['weighted_ensemble', 'boosting_ensemble'],
        ensemble_weighted_completed: true,
        ensemble_boosting_completed: false,
        ensemble_stacking_completed: false,
      },
      isStepUnlocked: (step: number) => step <= 6,
    };

    view = await renderMainLayout('/evaluation');

    await waitFor(() => {
      expect(view!.getByTestId('location-display').textContent).toBe('/model/ensemble-select');
    });
    expect(view.queryByText('evaluation page')).toBeNull();
    expect(view.getByText('model page')).toBeDefined();
  });

  it('redirects a legacy plural model route to the supported singular route', async () => {
    view = await renderMainLayout('/models');

    await waitFor(() => {
      expect(view!.getByTestId('location-display').textContent).toBe('/model');
    });
    expect(view.getByText('model page')).toBeDefined();
  });

  it('redirects an unknown route to the authoritative resume step instead of a blank shell', async () => {
    view = await renderMainLayout('/definitely-missing');

    await waitFor(() => {
      expect(view!.getByTestId('location-display').textContent).toBe('/product');
    });
    expect(view.getByText('product page')).toBeDefined();
  });

  it('renders evaluation when the step is unlocked and all selected ensemble models are completed', async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...experimentValue.state,
        selected_ensemble_models: ['weighted_ensemble', 'boosting_ensemble'],
        ensemble_weighted_completed: true,
        ensemble_boosting_completed: true,
        ensemble_stacking_completed: false,
      },
      isStepUnlocked: (step: number) => step <= 6,
    };

    view = await renderMainLayout('/evaluation');

    await waitFor(() => {
      expect(view!.getByText('evaluation page')).toBeDefined();
    });
    expect(view.getByTestId('location-display').textContent).toBe('/evaluation');
  });
});
