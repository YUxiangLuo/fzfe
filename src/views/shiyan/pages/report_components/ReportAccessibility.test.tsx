/// <reference lib="dom" />
/// <reference types="bun-types" />

import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { buildInitialState } from '../../store/experiment/initialState';
import type { BaselineEvaluationSummary } from '../../utils/evaluationBaselines';
import { BestModelSelection } from './BestModelSelection';
import { ExperimentOverview } from './ExperimentOverview';
import { ModelComparison } from './ModelComparison';
import { ReportCard } from './ReportCard';

const baselineEvaluation: BaselineEvaluationSummary = {
  actual: [11, 12],
  baselines: [
    {
      kind: 'mean',
      label: '训练均值',
      predictions: [10, 10],
      rmse: 10,
      mae: 9,
      seasonalPeriod: null,
    },
    {
      kind: 'naive',
      label: '末值延续基线',
      predictions: [9, 9],
      rmse: 12,
      mae: 11,
      seasonalPeriod: null,
    },
  ],
  best: {
    kind: 'mean',
    label: '训练均值',
    predictions: [10, 10],
    rmse: 10,
    mae: 9,
    seasonalPeriod: null,
  },
};

describe('report accessibility', () => {
  afterEach(cleanup);

  it('gives every analysis field a section-specific accessible name', () => {
    const view = render(
      <>
        <ReportCard
          icon={null}
          title="一、实验概述"
          analysisKey="data"
          getAnalysisValue={() => ''}
          getAnalysisSetter={() => () => undefined}
          isSubmitting={false}
        >
          <div />
        </ReportCard>
        <ReportCard
          icon={null}
          title="二、模型性能对比"
          analysisKey="comparison"
          getAnalysisValue={() => ''}
          getAnalysisSetter={() => () => undefined}
          isSubmitting={false}
        >
          <div />
        </ReportCard>
      </>,
    );

    expect(view.getByRole('textbox', { name: /一、实验概述.*结果分析/ })).not.toBeNull();
    expect(view.getByRole('textbox', { name: /二、模型性能对比.*结果分析/ })).not.toBeNull();
  });

  it('makes both vertically scrollable data windows named keyboard regions', () => {
    const view = render(
      <ExperimentOverview
        state={buildInitialState()}
        trainingData={[{ month: '2024-01', sales: 100 }]}
        evaluationData={[{ month: '2024-02', sales: 110 }]}
        getAnalysisValue={() => ''}
        getAnalysisSetter={() => () => undefined}
        isSubmitting={false}
        renderValue={(value) => value ?? 'N/A'}
      />,
    );

    const trainingRegion = view.getByRole('region', { name: '训练集历史销量表' });
    const evaluationRegion = view.getByRole('region', { name: '外层选择评估集历史销量表' });
    expect(trainingRegion.tabIndex).toBe(0);
    expect(evaluationRegion.tabIndex).toBe(0);
    expect(view.container.textContent).toContain('不是模型选定后仍未使用的独立最终测试集');
  });

  it('shows outer-selection caveats, simple baselines, and RMSE skill in both report sections', () => {
    const state = {
      ...buildInitialState(),
      selected_best_model: 'ma' as const,
    };
    const commonProps = {
      getAnalysisValue: () => '',
      getAnalysisSetter: () => () => undefined,
      isSubmitting: false,
      renderValue: (value: string | number | null | undefined, emptyLabel = '未设置') => (
        value ?? emptyLabel
      ),
    };
    const view = render(
      <>
        <ModelComparison
          {...commonProps}
          allModels={[{
            name: '移动平均法',
            params: '移动平均窗口：3 期',
            rmse: 8,
            mae: 7,
            r2: 0.5,
          }]}
          baselineEvaluation={baselineEvaluation}
        />
        <BestModelSelection
          {...commonProps}
          state={state}
          bestModelMetrics={{ rmse: 8, mae: 7, r2: 0.5 }}
          baselineEvaluation={baselineEvaluation}
        />
      </>,
    );

    expect(view.container.textContent).toContain('冠军分数可能带有选择乐观偏差');
    expect(view.container.textContent).toContain('不是独立最终测试结论');
    expect(view.getByText('训练均值（最佳基线）')).toBeDefined();
    expect(view.getAllByText('20.00%')).toHaveLength(2);
    expect(view.container.textContent).toContain('不能单独证明未来泛化优势');
  });
});
