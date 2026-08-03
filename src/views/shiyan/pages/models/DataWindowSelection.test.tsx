/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from "path";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import type { ProductSalesData } from "../../store/experiment/types";

mock.restore();

const r = (path: string) => resolve(import.meta.dir, path);
const handleDataWindowChange = mock(async (_payload: Record<string, number>) => {});
const confirmChange = mock(async () => true);
const toastError = mock((_message: string) => {});

let experimentValue: ReturnType<typeof buildExperimentValue>;

mock.module(r("../../contexts/ExperimentContext.zustand.tsx"), () => ({
  useExperiment: () => experimentValue,
}));
mock.module(r("../../shared/contexts/ConfirmContext.tsx"), () => ({
  useConfirm: () => ({ confirm: confirmChange }),
}));
mock.module(r("../../utils/toastEventBus.ts"), () => ({
  toastEventBus: { error: toastError },
}));

const createSalesData = (count = 12): ProductSalesData => ({
  meta: {
    industry: "制造业",
    company: "测试企业",
    product: "测试产品",
    name: "测试产品",
    description: "测试数据",
    unit: "件",
  },
  monthlySales: Array.from({ length: count }, (_, index) => ({
    month: `2025-${String(index + 1).padStart(2, "0")}`,
    sales: 100 + index,
  })),
});

function buildExperimentValue(overrides: Record<string, unknown> = {}) {
  return {
    state: {
      data_window_train_start_index: null as number | null,
      data_window_train_end_index: null as number | null,
      data_window_evaluate_start_index: null as number | null,
      data_window_evaluate_end_index: null as number | null,
    },
    ui: {
      isLoadingSales: false,
      salesDataError: null as string | null,
      isSubmitting: false,
    },
    handleDataWindowChange,
    productSalesData: createSalesData() as ProductSalesData | null,
    ...overrides,
  };
}

const LocationProbe = () => <output data-testid="location">{useLocation().pathname}</output>;

const loadComponent = async () => {
  const module = await import("./DataWindowSelection?data-window-unit");
  return module.default;
};

const selectValidWindow = (view: ReturnType<typeof render>) => {
  fireEvent.change(view.getByLabelText("训练数据开始月份"), { target: { value: "0" } });
  fireEvent.change(view.getByLabelText("训练数据结束月份"), { target: { value: "7" } });
  fireEvent.change(view.getByLabelText("评估数据开始月份"), { target: { value: "8" } });
  fireEvent.change(view.getByLabelText("评估数据结束月份"), { target: { value: "9" } });
};

describe("DataWindowSelection", () => {
  beforeEach(() => {
    handleDataWindowChange.mockReset();
    handleDataWindowChange.mockResolvedValue(undefined);
    confirmChange.mockReset();
    confirmChange.mockResolvedValue(true);
    toastError.mockReset();
    experimentValue = buildExperimentValue();
  });

  afterEach(() => {
    mock.clearAllMocks();
  });

  it("shows distinct loading, load-error, empty, and insufficient-data states", async () => {
    const DataWindowSelection = await loadComponent();
    experimentValue = buildExperimentValue({
      ui: { isLoadingSales: true, salesDataError: null, isSubmitting: false },
    });
    const view = render(<MemoryRouter><DataWindowSelection /></MemoryRouter>);
    expect(view.getByText("正在加载历史销量数据…")).not.toBeNull();

    experimentValue = buildExperimentValue({
      ui: { isLoadingSales: false, salesDataError: "后端暂不可用", isSubmitting: false },
    });
    view.rerender(<MemoryRouter><DataWindowSelection /></MemoryRouter>);
    expect(view.getByText("数据加载失败")).not.toBeNull();
    expect(view.getByText("后端暂不可用")).not.toBeNull();

    experimentValue = buildExperimentValue({
      productSalesData: { ...createSalesData(), monthlySales: [] },
    });
    view.rerender(<MemoryRouter><DataWindowSelection /></MemoryRouter>);
    await waitFor(() => expect(view.getByText("暂无历史销量数据")).not.toBeNull());

    experimentValue = buildExperimentValue({ productSalesData: createSalesData(9) });
    view.rerender(<MemoryRouter><DataWindowSelection /></MemoryRouter>);
    await waitFor(() => expect(view.getByText("数据点不足")).not.toBeNull());
    expect(view.getByText(/至少需要 10 条数据/)).not.toBeNull();
  });

  it("persists a valid contiguous window and navigates to model introduction", async () => {
    const DataWindowSelection = await loadComponent();
    const view = render(
      <MemoryRouter initialEntries={["/model/data-window"]}>
        <DataWindowSelection />
        <LocationProbe />
      </MemoryRouter>,
    );
    await view.findByText("选择历史销量数据时段");
    selectValidWindow(view);

    expect(view.getByText(/已选择训练区间/)).not.toBeNull();
    await act(async () => fireEvent.click(view.getByRole("button", { name: "下一步" })));

    expect(handleDataWindowChange).toHaveBeenCalledWith({
      data_window_train_start_index: 0,
      data_window_train_end_index: 7,
      data_window_evaluate_start_index: 8,
      data_window_evaluate_end_index: 9,
    });
    expect(confirmChange).not.toHaveBeenCalled();
    expect(view.getByTestId("location").textContent).toBe("/model/model-intro");
  });

  it("does not rewrite an unchanged persisted window", async () => {
    experimentValue = buildExperimentValue({
      state: {
        data_window_train_start_index: 0,
        data_window_train_end_index: 7,
        data_window_evaluate_start_index: 8,
        data_window_evaluate_end_index: 9,
      },
    });
    const DataWindowSelection = await loadComponent();
    const view = render(
      <MemoryRouter initialEntries={["/model/data-window"]}>
        <DataWindowSelection />
        <LocationProbe />
      </MemoryRouter>,
    );

    await view.findByText(/已选择训练区间/);
    await act(async () => fireEvent.click(view.getByRole("button", { name: "下一步" })));

    expect(handleDataWindowChange).not.toHaveBeenCalled();
    expect(confirmChange).not.toHaveBeenCalled();
    expect(view.getByTestId("location").textContent).toBe("/model/model-intro");
  });

  it("keeps the persisted selection when the learner cancels destructive replacement", async () => {
    confirmChange.mockResolvedValueOnce(false);
    experimentValue = buildExperimentValue({
      state: {
        data_window_train_start_index: 1,
        data_window_train_end_index: 8,
        data_window_evaluate_start_index: 9,
        data_window_evaluate_end_index: 10,
      },
    });
    const DataWindowSelection = await loadComponent();
    const view = render(
      <MemoryRouter initialEntries={["/model/data-window"]}>
        <DataWindowSelection />
        <LocationProbe />
      </MemoryRouter>,
    );
    await view.findByText("选择历史销量数据时段");
    selectValidWindow(view);
    await act(async () => fireEvent.click(view.getByRole("button", { name: "下一步" })));

    expect(confirmChange).toHaveBeenCalledTimes(1);
    expect(handleDataWindowChange).not.toHaveBeenCalled();
    expect(view.getByTestId("location").textContent).toBe("/model/data-window");
  });

  it("blocks ranges that cross a filled missing month", async () => {
    const sales = createSalesData();
    sales.monthlySales.splice(4, 1);
    experimentValue = buildExperimentValue({ productSalesData: sales });
    const DataWindowSelection = await loadComponent();
    const view = render(<MemoryRouter><DataWindowSelection /></MemoryRouter>);
    await view.findByText("选择历史销量数据时段");
    selectValidWindow(view);

    expect(view.getByText(/训练区间包含 1 个空白数据月份：2025-05/)).not.toBeNull();
    expect((view.getByRole("button", { name: "下一步" }) as HTMLButtonElement).disabled).toBeTrue();
  });

  it("surfaces persistence failures and stays on the current step", async () => {
    handleDataWindowChange.mockRejectedValueOnce(new Error("write failed"));
    const originalConsoleError = console.error;
    console.error = mock(() => {}) as unknown as typeof console.error;
    try {
      const DataWindowSelection = await loadComponent();
      const view = render(
        <MemoryRouter initialEntries={["/model/data-window"]}>
          <DataWindowSelection />
          <LocationProbe />
        </MemoryRouter>,
      );
      await view.findByText("选择历史销量数据时段");
      selectValidWindow(view);
      await act(async () => fireEvent.click(view.getByRole("button", { name: "下一步" })));

      expect(toastError).toHaveBeenCalledWith("更新数据窗口失败，请稍后重试");
      expect(view.getByTestId("location").textContent).toBe("/model/data-window");
    } finally {
      console.error = originalConsoleError;
    }
  });
});
