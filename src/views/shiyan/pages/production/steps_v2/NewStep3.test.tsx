/// <reference lib="dom" />
import { resolve } from 'path';
import { afterEach, expect, mock, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';

mock.restore();
let demand = 0;
let stockout = 0;
mock.module(resolve(import.meta.dir, '../ProductionPlanContextV2.tsx'), () => ({
  useProductionPlan: () => ({
    state: { period2Data: { demandForecast: demand, stockout } },
    updatePeriod2Data: () => {},
    completeCurrentStep: () => {},
  }),
}));
afterEach(cleanup);

test('explains the zero-demand convention without displaying division by zero', async () => {
  const { default: NewStep3 } = await import('./NewStep3');
  demand = 0;
  stockout = 0;
  const view = render(<NewStep3 />);
  fireEvent.click(view.getByRole('button', { name: '计算计划内模拟服务水平' }));
  expect(view.getByText(/本期预测需求为 0，比例公式不适用/).textContent).toContain('100%');
  expect(view.container.textContent).not.toContain('0 / 0');
});

test('still shows the ratio calculation for positive demand', async () => {
  const { default: NewStep3 } = await import('./NewStep3');
  demand = 100;
  stockout = 4;
  const view = render(<NewStep3 />);
  fireEvent.click(view.getByRole('button', { name: '计算计划内模拟服务水平' }));
  expect(view.getByText('= 1 - (4 / 100)')).toBeDefined();
  expect(view.getByText('= 0.9600 = 96.0%')).toBeDefined();
  expect(view.queryByText(/比例公式不适用/)).toBeNull();
});
