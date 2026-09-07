/// <reference lib="dom" />
/// <reference types="bun-types" />

import React from "react";
import { resolve } from "path";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render, waitFor, type RenderResult } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { buildInitialState } from "../store/experiment/initialState";
import { readReportDraft, reportDraftKey, reportDraftFieldKey, writeReportDraftField } from "../utils/reportDraft";

mock.restore();

const r = (p: string) => resolve(import.meta.dir, p);

const defaultApiGet = async (path: string, _options?: unknown): Promise<unknown> => {
  if (path === "/users/me") {
    return { username: "20240002", full_name: "测试学生" };
  }
  return [];
};
const apiGet = mock(defaultApiGet);
const submitExperimentReport = mock(async (_experimentId: number, _markdown: string) => ({
  report_id: 1,
}));
const updateState = mock(async () => {});
const clearSession = mock(() => {});
const clearSessionAndRedirect = mock(() => {});
const redirectToLogin = mock(() => {});
const validateAnalyses = mock(() => true);

const buildExperimentState = () => ({
    ...buildInitialState(),
    experiment_id: 17,
    student_id: 42,
    status: "In Progress",
    selected_industry: "E2E智能制造业",
    selected_company: "E2E样本企业A",
    selected_product: "智能传感器A型",
    selected_best_model: "ensemble_weighted",
    current_step: 8,
    highest_completed_step: 7,
});

const experimentValue = {
  state: buildExperimentState(),
  productSalesData: null,
  updateState,
};

const makeAnalysisSection = (label: string, key: string) => {
  return function AnalysisSection({
    getAnalysisValue,
    getAnalysisSetter,
    allModels,
  }: {
    getAnalysisValue: (key: string) => string;
    getAnalysisSetter: (key: string) => React.Dispatch<React.SetStateAction<string>>;
    allModels?: Array<{ name: string; params: string }>;
  }) {
    return (
      <>
        <label>
          {label}
          <textarea
            aria-label={label}
            value={getAnalysisValue(key)}
            onInput={(event) => getAnalysisSetter(key)(event.currentTarget.value)}
          />
        </label>
        {allModels && (
          <output data-testid={`${key}-models`}>
            {allModels.map((model) => `${model.name}：${model.params}`).join('\n')}
          </output>
        )}
      </>
    );
  };
};

mock.module(r("../../../utils/apiClient.ts"), () => ({
  apiClient: {
    get: apiGet,
  },
}));

mock.module(r("../../../utils/session.ts"), () => ({
  clearSession,
  clearSessionAndRedirect,
  redirectToLogin,
}));

mock.module(r("../contexts/ExperimentContext.zustand.tsx"), () => ({
  useExperiment: () => experimentValue,
}));

mock.module(r("../services/reportSubmission.ts"), () => ({
  submitExperimentReport,
}));

mock.module(r("../utils/reportValidation.ts"), () => ({
  validateAnalyses,
}));

mock.module(r("./report_components/ExperimentOverview.tsx"), () => ({
  ExperimentOverview: makeAnalysisSection("数据分析", "data"),
}));

mock.module(r("./report_components/ModelComparison.tsx"), () => ({
  ModelComparison: makeAnalysisSection("模型对比分析", "comparison"),
}));

mock.module(r("./report_components/BestModelSelection.tsx"), () => ({
  BestModelSelection: makeAnalysisSection("模型选择分析", "selection"),
}));

mock.module(r("./report_components/PlanParameters.tsx"), () => ({
  PlanParameters: makeAnalysisSection("计划参数分析", "params"),
}));

mock.module(r("./report_components/PlanDecisionResults.tsx"), () => ({
  PlanDecisionResults: makeAnalysisSection("计划决策分析", "decision"),
}));

const renderExperimentReport = async () => {
  const { default: ExperimentReport } = await import("./ExperimentReport");
  let view!: RenderResult;
  await act(async () => {
    view = render(
      <MemoryRouter>
        <ExperimentReport />
      </MemoryRouter>,
    );
  });
  return view;
};

describe("ExperimentReport", () => {
  let view: RenderResult | null = null;

  beforeEach(() => {
    localStorage.clear();
    experimentValue.state = buildExperimentState();
    apiGet.mockClear();
    apiGet.mockImplementation(defaultApiGet);
    submitExperimentReport.mockClear();
    submitExperimentReport.mockResolvedValue({ report_id: 1 });
    updateState.mockClear();
    updateState.mockResolvedValue(undefined);
    clearSession.mockClear();
    clearSessionAndRedirect.mockClear();
    redirectToLogin.mockClear();
    validateAnalyses.mockClear();
    validateAnalyses.mockReturnValue(true);
  });

  it("loads persisted model specifications into the main report table", async () => {
    experimentValue.state = {
      ...buildExperimentState(),
      arima_completed: true,
      arima_p: 1,
      arima_d: 1,
      arima_q: 0,
      lstm_completed: true,
      ensemble_boosting_completed: true,
      ensemble_boosting_base_models: ["ma", "lstm"],
    };
    apiGet.mockImplementation(async (path: string): Promise<unknown> => {
      if (path === "/users/me") {
        return { username: "20240002", full_name: "测试学生" };
      }
      if (path.includes("/observability")) {
        return {
          models: {
            arima: {
              search_summary: {
                model_spec: { with_intercept: true, trend: "c" },
              },
            },
            lstm: { forecast_strategy: "direct_multi_horizon" },
            boosting: { model_names: ["ma"] },
          },
        };
      }
      return [];
    });

    view = await renderExperimentReport();

    await waitFor(() => {
      const table = view!.getByTestId("comparison-models").textContent ?? "";
      expect(table).toContain("截距/差分常数项：包含；趋势设定：常数项");
      expect(table).toContain("预测策略：直接多步（一次输出完整预测跨度）");
      expect(table).toContain("最终保留链：移动平均法");
      expect(table).not.toContain("技术元数据当前不可用或旧产物未记录");
    });
  });

  afterEach(() => {
    if (view) {
      view.unmount();
      view = null;
    }
    mock.clearAllMocks();
    localStorage.clear();
  });

  it("restores all five analyses after an immediate remount and isolates account and experiment", async () => {
    view = await renderExperimentReport();
    const labels = ['数据分析', '模型对比分析', '模型选择分析', '计划参数分析', '计划决策分析'];
    await act(async () => {
      for (const label of labels) {
        fireEvent.input(view!.getByRole('textbox', { name: label }), { target: { value: `${label}草稿🧪` } });
      }
    });
    view.unmount();
    view = await renderExperimentReport();
    for (const label of labels) {
      expect((view.getByRole('textbox', { name: label }) as HTMLTextAreaElement).value).toBe(`${label}草稿🧪`);
    }
    const { default: ExperimentReport } = await import('./ExperimentReport');
    experimentValue.state = { ...buildExperimentState(), experiment_id: 18 };
    await act(async () => { view!.rerender(<MemoryRouter><ExperimentReport /></MemoryRouter>); });
    expect((view.getByRole('textbox', { name: labels[0] }) as HTMLTextAreaElement).value).toBe('');
    experimentValue.state = { ...buildExperimentState(), student_id: 43 };
    await act(async () => { view!.rerender(<MemoryRouter><ExperimentReport /></MemoryRouter>); });
    expect((view.getByRole('textbox', { name: labels[0] }) as HTMLTextAreaElement).value).toBe('');
    experimentValue.state = buildExperimentState();
    await act(async () => { view!.rerender(<MemoryRouter><ExperimentReport /></MemoryRouter>); });
    expect((view.getByRole('textbox', { name: labels[0] }) as HTMLTextAreaElement).value).toBe(`${labels[0]}草稿🧪`);
  });

  it("keeps the draft after a failed submission and clears only this draft after retry succeeds", async () => {
    view = await renderExperimentReport();
    await act(async () => {
      fireEvent.input(view!.getByRole('textbox', { name: '数据分析' }), { target: { value: '保留分析' } });
    });
    const key = reportDraftKey(42, 17)!;
    const otherKey = reportDraftKey(42, 18)!;
    localStorage.setItem(otherKey, 'another draft');
    submitExperimentReport.mockRejectedValueOnce(new Error('PDF 服务繁忙'));
    await act(async () => { fireEvent.click(view!.getByRole('button', { name: '预览报告' })); });
    await act(async () => { fireEvent.click(view!.getByRole('button', { name: '确认无误，提交报告' })); });
    expect(readReportDraft(key).data).toBe('保留分析');
    await act(async () => { fireEvent.click(view!.getByRole('button', { name: '确认无误，提交报告' })); });
    expect(localStorage.getItem(key)).toBeNull();
    expect(readReportDraft(key).data).toBe('');
    expect(localStorage.getItem(otherKey)).toBe('another draft');
  });

  it('syncs other paragraphs, retains conflicting local text, and blocks a stale preview', async () => {
    view = await renderExperimentReport();
    const key = reportDraftKey(42, 17)!;
    await act(async () => {
      fireEvent.input(view!.getByRole('textbox', { name: '数据分析' }), { target: { value: '本页第一段' } });
      writeReportDraftField(key, 'comparison', '其他页第二段');
      window.dispatchEvent(new StorageEvent('storage', { key: reportDraftFieldKey(key, 'comparison'), storageArea: localStorage }));
    });
    expect((view.getByRole('textbox', { name: '模型对比分析' }) as HTMLTextAreaElement).value).toBe('其他页第二段');
    await act(async () => { fireEvent.click(view!.getByRole('button', { name: '预览报告' })); });
    expect(view.getByRole('heading', { name: '报告预览' })).toBeTruthy();
    await act(async () => {
      writeReportDraftField(key, 'data', '远端第一段');
      window.dispatchEvent(new StorageEvent('storage', { key: reportDraftFieldKey(key, 'data'), storageArea: localStorage }));
    });
    expect(view.queryByRole('heading', { name: '报告预览' })).toBeNull();
    expect((view.getByRole('textbox', { name: '数据分析' }) as HTMLTextAreaElement).value).toBe('本页第一段');
    expect((view.getByRole('button', { name: '预览报告' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.click(view!.getByRole('button', { name: '使用另一页内容' })); });
    expect((view.getByRole('textbox', { name: '数据分析' }) as HTMLTextAreaElement).value).toBe('远端第一段');
    expect(submitExperimentReport).not.toHaveBeenCalled();
  });

  it('does not publish an old preview if the draft changes while evidence is loading', async () => {
    view = await renderExperimentReport();
    let finish!: (value: unknown) => void;
    apiGet.mockImplementation((path) => path.startsWith('/quizzes/model/')
      ? new Promise(resolve => { finish = resolve; }) : defaultApiGet(path));
    await act(async () => { fireEvent.click(view!.getByRole('button', { name: '预览报告' })); });
    await act(async () => {
      fireEvent.input(view!.getByRole('textbox', { name: '数据分析' }), { target: { value: '请求期间的新内容' } });
      finish([]);
    });
    expect(view.queryByRole('heading', { name: '报告预览' })).toBeNull();
    expect(view.getByText('准备预览期间草稿已发生变化，请重新预览。')).toBeTruthy();
  });

  it("clears a stale validation modal when a later preview and submit succeeds", async () => {
    validateAnalyses.mockReturnValueOnce(false).mockReturnValue(true);
    view = await renderExperimentReport();

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "预览报告" }));
    });
    expect(view.getByRole("heading", { name: "内容不完整" })).not.toBeNull();

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "预览报告" }));
    });

    await waitFor(() => {
      expect(view!.getByRole("heading", { name: "报告预览" })).not.toBeNull();
    });
    expect(view.queryByRole("heading", { name: "内容不完整" })).toBeNull();

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "确认无误，提交报告" }));
    });

    await waitFor(() => {
      expect(view!.getByRole("heading", { name: "恭喜！实验完成" })).not.toBeNull();
    });
    expect(view.queryByRole("heading", { name: "内容不完整" })).toBeNull();
    expect(submitExperimentReport).toHaveBeenCalledTimes(1);
    expect(submitExperimentReport.mock.calls[0]?.[0]).toBe(17);
    expect(submitExperimentReport.mock.calls[0]?.[1]).toContain("# 测试学生的实验报告");
  });

  it("keeps report preview and submission available when observability is unavailable", async () => {
    apiGet.mockImplementation(async (path: string): Promise<unknown> => {
      if (path === "/users/me") {
        return { username: "20240002", full_name: "测试学生" };
      }
      if (path.includes("/observability")) {
        throw new Error("HTTP 503 - observability unavailable");
      }
      return [];
    });
    view = await renderExperimentReport();

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "预览报告" }));
    });

    await waitFor(() => {
      expect(view!.getByRole("heading", { name: "报告预览" })).not.toBeNull();
    });
    expect(view.getByText(/暂无可用的活动模型训练元数据/)).not.toBeNull();
    const observabilityCall = apiGet.mock.calls.find(([path]) =>
      String(path).includes("/observability")
    );
    expect(observabilityCall?.[1]).toEqual({ timeoutMs: 5_000 });

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "确认无误，提交报告" }));
    });
    await waitFor(() => {
      expect(submitExperimentReport).toHaveBeenCalledTimes(1);
    });
  });
});
