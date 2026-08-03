/// <reference lib="dom" />
/// <reference types="bun-types" />

import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { HistoricalDataCsvTable } from './HistoricalDataCsvTable';
import { HistoricalDataStatisticsTable } from './HistoricalDataStatisticsTable';

describe('historical data table accessibility', () => {
  afterEach(() => cleanup());

  it('makes the statistics table scroll region keyboard reachable', () => {
    const view = render(
      <HistoricalDataStatisticsTable
        statistics={{
          variableName: '月销量',
          count: 1,
          sum: 0,
          mean: 0,
          max: 0,
          min: 0,
          variance: 0,
          stdDev: 0,
        }}
      />,
    );

    expect(
      view.getByRole('region', { name: '历史数据统计表横向滚动区域' }).getAttribute('tabindex'),
    ).toBe('0');
  });

  it('makes the raw CSV table scroll region keyboard reachable', () => {
    const view = render(
      <HistoricalDataCsvTable
        csvData={[
          ['产品名称', '销售数量'],
          ['连续零销量产品', '0'],
        ]}
        columnSelectorRef={createRef<HTMLDivElement>()}
        showColumnSelector={false}
        visibleColumns={new Set([0, 1])}
        onDownloadCSV={() => {}}
        onShowColumnSelectorChange={() => {}}
        onToggleAllColumns={() => {}}
        onToggleColumn={() => {}}
      />,
    );

    expect(
      view.getByRole('region', { name: '历史原始数据表横向滚动区域' }).getAttribute('tabindex'),
    ).toBe('0');
  });
});
