/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import ModelMetricsExplanation from './ModelMetricsExplanation';
import ModelMetricsTable from './ModelMetricsTable';
import ModelStepLayout from './ModelStepLayout';

describe('model metrics accessibility', () => {
  afterEach(() => cleanup());

  it('keeps the explanation directly below the table title in the heading hierarchy', () => {
    const view = render(
      <ModelMetricsTable
        title="模型指标对比"
        models={[{ model: 'ARIMA模型', rmse: 1, mae: 2, r2: 0.9 }]}
        footerNote={<ModelMetricsExplanation />}
      />,
    );

    expect(view.getByRole('heading', { level: 3, name: '模型指标对比' })).toBeDefined();
    expect(view.getByRole('heading', { level: 4, name: '指标说明' })).toBeDefined();
    expect(view.getByRole('note').textContent).toContain('历史外层选择评估回放');
    expect(view.getByRole('note').textContent).toContain('不是模型选定后仍未使用的独立最终测试集');
  });

  it('uses the accessible green shade for MAE values and their legend', () => {
    const view = render(
      <ModelMetricsTable
        title="模型指标对比"
        models={[{ model: 'ARIMA模型', rmse: 1, mae: 2, r2: 0.9 }]}
        footerNote={<ModelMetricsExplanation />}
      />,
    );

    expect(view.getByRole('cell', { name: '2.0000' }).className).toContain('text-green-700');
    const legend = view.getAllByText('MAE').find((element) => element.tagName === 'SPAN');
    expect(legend?.className).toContain('text-green-700');
  });

  it('makes model content and metrics scroll regions keyboard reachable', () => {
    const view = render(
      <ModelStepLayout
        title="Stacking 融合"
        steps={[{ id: 'metrics', name: '模型指标对比' }]}
        currentStepId="metrics"
        onNext={() => {}}
        onPrevious={() => {}}
      >
        <ModelMetricsTable
          title="模型指标对比"
          models={[{ model: 'Stacking融合模型', rmse: 1, mae: 2, r2: 0.9 }]}
        />
      </ModelStepLayout>,
    );

    expect(
      view.getByRole('region', { name: 'Stacking 融合内容滚动区域' }).getAttribute('tabindex'),
    ).toBe('0');
    expect(view.getByLabelText('模型指标对比横向滚动区域').getAttribute('tabindex')).toBe('0');
  });

  it('uses readable text for model steps that have not been reached yet', () => {
    const view = render(
      <ModelStepLayout
        title="移动平均法"
        steps={[
          { id: 'intro', name: '模型介绍' },
          { id: 'formula', name: '公式说明' },
        ]}
        currentStepId="intro"
        onNext={() => {}}
        onPrevious={() => {}}
      >
        <div>当前内容</div>
      </ModelStepLayout>,
    );

    const pendingStep = view.getByText('公式说明');
    expect(pendingStep.className).toContain('text-gray-600');
    expect(pendingStep.className).not.toContain('text-gray-400');
  });

  it('keeps a model primary action in the desktop footer outside the scroll region', () => {
    const view = render(
      <ModelStepLayout
        title="指数平滑法"
        steps={[{ id: 'results', name: '分阶段训练与结果' }]}
        currentStepId="results"
        onNext={() => {}}
        onPrevious={() => {}}
        footerPrimaryAction={<button type="button">执行 指数平滑</button>}
      >
        <div>很长的阶段输出</div>
      </ModelStepLayout>,
    );

    const content = view.getByRole('region', { name: '指数平滑法内容滚动区域' });
    const action = view.getByRole('button', { name: '执行 指数平滑' });
    const footer = view.getByRole('group', { name: '指数平滑法步骤操作' });

    expect(content.contains(action)).toBe(false);
    expect(footer.contains(action)).toBe(true);
    expect(footer.className).toContain('grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]');
    expect(footer.className).not.toMatch(/(?:sm|md|lg|xl|2xl):/);
  });
});
