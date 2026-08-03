/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import PredictionChart from './PredictionChart';
import WeightsPieChart from './WeightsPieChart';

describe('responsive model charts', () => {
  afterEach(() => cleanup());

  it('provides a positive initial height for the prediction chart', () => {
    const view = render(
      <PredictionChart
        data={[{ date: '2026-01', actual: 10, predicted: 11 }]}
      />,
    );

    const container = view.container.querySelector<HTMLElement>('.recharts-responsive-container');
    expect(container).not.toBeNull();
    expect(container?.style.height).toBe('400px');
    expect(container?.style.minWidth).toBe('0');
  });

  it('provides a positive initial height for the ensemble weight chart', () => {
    const view = render(
      <WeightsPieChart data={[{ name: 'MA', value: 1 }]} />,
    );

    const container = view.container.querySelector<HTMLElement>('.recharts-responsive-container');
    expect(container).not.toBeNull();
    expect(container?.style.height).toBe('400px');
    expect(container?.style.minWidth).toBe('0');
  });
});
