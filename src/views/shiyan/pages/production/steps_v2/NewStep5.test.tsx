/// <reference lib="dom" />
import { resolve } from 'path';
import { afterEach, expect, mock, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';

mock.restore();
const updatePeriod2Data = mock(() => {});
const completeCurrentStep = mock(() => {});
mock.module(resolve(import.meta.dir, '../ProductionPlanContextV2.tsx'), () => ({
  useProductionPlan: () => ({
    state: { avgDemand: 100, period1Data: { endingInventory: 10, stockout: 0 }, period2Data: { demandForecast: 100, safetyStock: 20 } },
    updatePeriod2Data, completeCurrentStep,
  }),
}));
mock.module(resolve(import.meta.dir, '../../../shared/hooks/useToast.ts'), () => ({
  useToast: () => ({ toast: null, showToast: mock(() => {}), hideToast: mock(() => {}) }),
}));
afterEach(() => { cleanup(); mock.clearAllMocks(); });

test('only announces completion after calculating and updating the MPS', async () => {
  const { default: NewStep5 } = await import('./NewStep5');
  const view = render(<NewStep5 />);
  expect(view.queryByText(/已完成第2期的投入量计算/)).toBeNull();
  expect((view.getByRole('button', { name: '下一步' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(view.getByRole('button', { name: '计算投入量' }));
  expect(updatePeriod2Data).toHaveBeenCalledWith({ demandForecast: 100, safetyStock: 20, plannedProduction: 110 });
  expect(view.getByText(/已完成第2期的投入量计算/)).toBeDefined();
  expect((view.getByRole('button', { name: '下一步' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(view.getByRole('button', { name: '下一步' }));
  expect(completeCurrentStep).toHaveBeenCalledTimes(1);
});
