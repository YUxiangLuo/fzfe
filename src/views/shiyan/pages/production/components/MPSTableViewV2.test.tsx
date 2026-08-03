/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from 'path';
import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, render } from '@testing-library/react';

mock.restore();

const emptyPeriod = {
  demandForecast: null,
  safetyStock: null,
  plannedProduction: null,
  beginningInventory: null,
  productionOutput: null,
  endingInventory: null,
  stockout: null,
  serviceLevel: null,
};

mock.module(resolve(import.meta.dir, '../ProductionPlanContextV2.tsx'), () => ({
  useProductionPlan: () => ({
    state: {
      currentStep: 1,
      forecastPeriods: 6,
      period1Data: emptyPeriod,
      period2Data: emptyPeriod,
      isFullPlanGenerated: false,
      fullMPSTable: [],
    },
  }),
}));

describe('MPS table accessibility', () => {
  afterEach(() => cleanup());

  it('makes the horizontal scroll region keyboard reachable and names it', async () => {
    const { default: MPSTableViewV2 } = await import('./MPSTableViewV2');
    const view = render(<MPSTableViewV2 />);
    const region = view.getByLabelText('主生产计划表横向滚动区域');

    expect(region.getAttribute('role')).toBe('region');
    expect(region.getAttribute('tabindex')).toBe('0');
  });

  it('uses readable text colors for subtitles and locked periods', async () => {
    const { default: MPSTableViewV2 } = await import('./MPSTableViewV2');
    const view = render(<MPSTableViewV2 />);

    expect(view.getByText('模型预测结果').className).toContain('text-gray-600');
    expect(view.getByText('期 3').className).toContain('text-gray-600');
  });
});
