/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import ProductionValidationWarnings from './ProductionValidationWarnings';

describe('ProductionValidationWarnings', () => {
  afterEach(cleanup);

  it('renders nothing when the prediction needed no correction', () => {
    const view = render(<ProductionValidationWarnings warnings={[]} />);
    expect(view.container.textContent).toBe('');
  });

  // These notices previously went to console.warn only, which the production
  // build strips, so a student whose plan was silently corrected saw nothing.
  it('surfaces every correction notice as an alert', () => {
    const view = render(
      <ProductionValidationWarnings
        warnings={[
          '第2期的预测需求为负数（-10），已修正为 0',
          '检测到旧版生产预测：可以继续计算安全库存和主生产计划，但预测区间不可用；重新训练后可获得完整区间说明。',
        ]}
      />,
    );

    expect(view.getByRole('alert')).toBeDefined();
    expect(view.getByText('第2期的预测需求为负数（-10），已修正为 0')).toBeDefined();
    expect(view.container.textContent).toContain('预测区间不可用');
  });
});
