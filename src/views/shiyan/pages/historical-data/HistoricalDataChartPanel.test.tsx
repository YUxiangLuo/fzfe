/// <reference lib="dom" />
/// <reference types="bun-types" />

import { createRef } from "react";
import { describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { HistoricalDataChartPanel } from "./HistoricalDataChartPanel";

describe("HistoricalDataChartPanel", () => {
  it("gives both chart controls distinct accessible names", () => {
    const view = render(
      <HistoricalDataChartPanel
        chartRef={createRef<HTMLDivElement>()}
        chartType="line"
        filteredData={[{ month: "2026-01", sales: 10 }]}
        histogramData={[]}
        productInfo={{
          name: "测试产品",
          description: "测试数据",
          unit: "件",
        } as any}
        scatterData={[{ index: 1, month: "2026-01", sales: 10 }]}
        selectedPeriod="all"
        totalMonths={12}
        onChartTypeChange={mock(() => {})}
        onSaveChart={mock(() => {})}
        onSelectedPeriodChange={mock(() => {})}
      />,
    );

    expect(view.getByRole("combobox", { name: "图表时间范围" })).toBeDefined();
    expect(view.getByRole("combobox", { name: "图表类型" })).toBeDefined();
  });
});
