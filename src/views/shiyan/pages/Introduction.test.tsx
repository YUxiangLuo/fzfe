/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from "path";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import type { RenderResult } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

mock.restore();

const r = (p: string) => resolve(import.meta.dir, p);

const defaultManual = {
  file_name: "实验手册.pdf",
  file_path: "/manuals/current.pdf",
};

let latestExperimentRuns: any[] = [];

const apiGet = mock(async (endpoint: string): Promise<any> => {
  if (endpoint === "/manuals/active") return defaultManual;
  if (endpoint === "/students/me/experiment-runs") return latestExperimentRuns;
  return null;
});

const createNewExperiment = mock(async () => {});
const setIsSubmitting = mock((_value: boolean) => {});
const initialize = mock(async (_options?: { throwOnError?: boolean }): Promise<any> => null);
const confirmMock = mock(async () => false);
const useAuthObjectUrlMock = mock((value?: string | null) => (value ? "about:blank" : null));

let experimentValue = {
  state: {
    start_time: null as string | null,
    status: "Not Started",
    current_step: 1,
    highest_completed_step: 0,
    quiz_about_model_completed: false,
    quiz_about_plan_completed: false,
    last_activity_at: null as string | null,
  },
  ui: {
    isSubmitting: false,
    loading: false,
  },
  initialize,
  createNewExperiment,
  setIsSubmitting,
};

mock.module(r("../../../utils/apiClient.ts"), () => ({
  apiClient: {
    get: apiGet,
  },
}));

mock.module(r("../../../hooks/useAuthObjectUrl.ts"), () => ({
  useAuthObjectUrl: useAuthObjectUrlMock,
}));

mock.module(
  r("../contexts/ExperimentContext.zustand.tsx"),
  () => ({
    useExperiment: () => experimentValue,
  }),
);

mock.module(
  r("../shared/contexts/ConfirmContext.tsx"),
  () => ({
    useConfirm: () => ({ confirm: confirmMock }),
  }),
);

const LocationDisplay = () => {
  const location = useLocation();
  return <div data-testid="location-display">{location.pathname}</div>;
};

const renderIntroduction = async (
  initialEntry: string | { pathname: string; state?: { from?: string } },
) => {
  const { default: Introduction } = await import("./Introduction");
  let view!: RenderResult;

  await act(async () => {
    view = render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route
            path="/introduction"
            element={
              <>
                <Introduction />
                <LocationDisplay />
              </>
            }
          />
          <Route path="*" element={<LocationDisplay />} />
        </Routes>
      </MemoryRouter>
    );
  });

  return view;
};

const createDeferred = <T,>() => {
  let resolvePromise!: (value: T) => void;
  let rejectPromise!: (error?: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  return {
    promise,
    resolve: resolvePromise,
    reject: rejectPromise,
  };
};

describe("Introduction", () => {
  let view: RenderResult | null = null;

  beforeEach(() => {
    latestExperimentRuns = [];
    apiGet.mockReset();
    apiGet.mockImplementation(async (endpoint: string): Promise<any> => {
      if (endpoint === "/manuals/active") return defaultManual;
      if (endpoint === "/students/me/experiment-runs") return latestExperimentRuns;
      return null;
    });
    createNewExperiment.mockReset();
    createNewExperiment.mockResolvedValue(undefined);
    setIsSubmitting.mockReset();
    initialize.mockReset();
    confirmMock.mockReset();
    confirmMock.mockResolvedValue(false);
    useAuthObjectUrlMock.mockReset();
    useAuthObjectUrlMock.mockImplementation((value?: string | null) => (value ? "about:blank" : null));
    experimentValue = {
      state: {
        ...experimentValue.state,
        start_time: null,
        status: "Not Started",
        current_step: 1,
        highest_completed_step: 0,
        quiz_about_model_completed: false,
        quiz_about_plan_completed: false,
        last_activity_at: null,
      },
      ui: {
        isSubmitting: false,
        loading: false,
      },
      initialize,
      createNewExperiment,
      setIsSubmitting,
    };
    initialize.mockImplementation(async () => experimentValue.state);
  });

  afterEach(async () => {
    if (view) {
      view.unmount();
      view = null;
    }
    mock.clearAllMocks();
  });

  it("keeps one main landmark and a level-one page title across the introduction steps", async () => {
    view = await renderIntroduction("/introduction");

    expect(view.getByRole("main")).toBeDefined();
    expect(view.getByRole("heading", { level: 1, name: "实验介绍" })).toBeDefined();
    const overviewTitle = view.getByRole("heading", {
      level: 2,
      name: /面向企业的需求预测与.*生产计划决策虚拟仿真系统/,
    });
    expect(overviewTitle).toBeDefined();
    expect(overviewTitle.className).toContain("text-3xl");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });

    expect(view.getByRole("heading", { level: 2, name: "实验流程概览" })).toBeDefined();
    expect(view.getByText("实验概述").className).toContain("text-green-700");
  });

  it("starts a new experiment from the final introduction step when no active experiment exists", async () => {
    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });

    const startButton = view.getByRole("button", { name: "开始实验" });
    expect(startButton).toBeDefined();
    expect(view.container.querySelector("iframe")?.getAttribute("src")).toBe(
      "about:blank",
    );

    await act(async () => {
      fireEvent.click(startButton);
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/industry");
    });

    expect(setIsSubmitting).toHaveBeenCalledWith(true);
    expect(createNewExperiment).toHaveBeenCalledTimes(1);
    expect(setIsSubmitting).toHaveBeenLastCalledWith(false);
  });

  it("does not create another official experiment when a completed record exists", async () => {
    latestExperimentRuns = [
      {
        experiment_id: 88,
        status: "Completed",
        completion_time: "2026-03-02T10:00:00Z",
      },
    ];
    confirmMock.mockResolvedValueOnce(false);

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "开始实验" }));
    });

    expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({
      title: "已有实验记录",
      confirmText: "查看报告状态",
      cancelText: "留在当前页",
      variant: "warning",
    }));
    expect(createNewExperiment).not.toHaveBeenCalled();
    expect(view.getByTestId("location-display").textContent).toBe("/introduction");
    expect(setIsSubmitting).toHaveBeenCalledWith(true);
    expect(setIsSubmitting).toHaveBeenLastCalledWith(false);
  });

  it("returns to report status after acknowledging a completed experiment", async () => {
    latestExperimentRuns = [
      {
        experiment_id: 89,
        status: "Completed",
        completion_time: "2026-03-02T10:00:00Z",
      },
    ];
    confirmMock.mockResolvedValueOnce(true);

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "开始实验" }));
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/");
    });
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(createNewExperiment).not.toHaveBeenCalled();
  });

  it("routes an existing active attempt from a strict authoritative refresh instead of stale local state", async () => {
    latestExperimentRuns = [
      {
        experiment_id: 90,
        status: "In Progress",
        start_time: "2026-03-02T10:00:00Z",
      },
    ];
    confirmMock.mockResolvedValueOnce(true);
    initialize.mockResolvedValueOnce({
      ...experimentValue.state,
      experiment_id: 90,
      start_time: "2026-03-02T10:00:00Z",
      status: "In Progress",
      current_step: 6,
      highest_completed_step: 5,
    });

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "开始实验" }));
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/evaluation");
    });
    expect(initialize).toHaveBeenCalledWith({ throwOnError: true });
    expect(createNewExperiment).not.toHaveBeenCalled();
  });

  it("shows a safe visible error when the strict authoritative refresh fails", async () => {
    latestExperimentRuns = [
      {
        experiment_id: 91,
        status: "In Progress",
        start_time: "2026-03-02T10:00:00Z",
      },
    ];
    confirmMock.mockResolvedValueOnce(true);
    initialize.mockRejectedValueOnce(new Error("internal backend detail"));

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "开始实验" }));
    });

    const alert = await view.findByRole("alert");
    expect(alert.textContent).toBe("无法开始或恢复实验，请检查网络后重试。");
    expect(view.queryByText("internal backend detail")).toBeNull();
    expect(view.getByTestId("location-display").textContent).toBe("/introduction");
    expect(initialize).toHaveBeenCalledWith({ throwOnError: true });
    expect(createNewExperiment).not.toHaveBeenCalled();
    expect(setIsSubmitting).toHaveBeenLastCalledWith(false);
  });

  it("returns to status when the authoritative refresh finds no active attempt", async () => {
    latestExperimentRuns = [
      {
        experiment_id: 92,
        status: "In Progress",
        start_time: "2026-03-02T10:00:00Z",
      },
    ];
    confirmMock.mockResolvedValueOnce(true);
    initialize.mockResolvedValueOnce({
      ...experimentValue.state,
      experiment_id: null,
      start_time: null,
      status: "Not Started",
    });

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "开始实验" }));
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/");
    });
    expect(initialize).toHaveBeenCalledWith({ throwOnError: true });
    expect(createNewExperiment).not.toHaveBeenCalled();
  });

  it("shows the resume dialog and continues the existing experiment from the saved step", async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...experimentValue.state,
        start_time: "2026-03-01T08:00:00Z",
        status: "In Progress",
        current_step: 6,
        highest_completed_step: 5,
        quiz_about_model_completed: false,
        quiz_about_plan_completed: false,
        last_activity_at: "2026-03-01T10:00:00Z",
      },
    };

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "开始实验" }));
    });

    expect(
      view.getByRole("dialog", { name: "检测到未完成的实验" })
        .getAttribute("aria-modal"),
    ).toBe("true");
    expect(view.getByText("检测到未完成的实验")).toBeDefined();
    expect(view.getByText("步骤 6 / 7")).toBeDefined();

    const continueButton = view.getByRole("button", { name: "继续未完成的实验" });
    expect(document.activeElement).toBe(continueButton);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(view.getByRole("button", { name: "退出系统" }));
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(continueButton);

    await act(async () => {
      fireEvent.click(continueButton);
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/evaluation");
    });
    expect(createNewExperiment).not.toHaveBeenCalled();
  });

  it("continues a report-ready experiment through the plan quiz result checkpoint", async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...experimentValue.state,
        start_time: "2026-03-01T08:00:00Z",
        status: "In Progress",
        current_step: 7,
        highest_completed_step: 7,
        quiz_about_model_completed: true,
        quiz_about_plan_completed: true,
        last_activity_at: "2026-03-01T10:00:00Z",
      },
    };

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "开始实验" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "继续未完成的实验" }));
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/quiz-plan");
    });
  });

  it("returns to the originating experiment route instead of opening the resume dialog", async () => {
    experimentValue = {
      ...experimentValue,
      state: {
        ...experimentValue.state,
        start_time: "2026-03-01T08:00:00Z",
        status: "In Progress",
        current_step: 4,
        highest_completed_step: 3,
        quiz_about_model_completed: false,
        quiz_about_plan_completed: false,
        last_activity_at: "2026-03-01T10:00:00Z",
      },
    };

    view = await renderIntroduction({
      pathname: "/introduction",
      state: { from: "/production" },
    });

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });

    const returnButton = view.getByRole("button", { name: "回到实验" });
    expect(returnButton).toBeDefined();

    await act(async () => {
      fireEvent.click(returnButton);
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/production");
    });
    expect(view.queryByText("检测到未完成的实验")).toBeNull();
  });

  it("stays on the introduction page and resets submitting state when createNewExperiment fails", async () => {
    createNewExperiment.mockRejectedValueOnce(new Error("network error"));

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "开始实验" }));
    });

    expect(setIsSubmitting).toHaveBeenCalledWith(true);
    expect(createNewExperiment).toHaveBeenCalledTimes(1);
    expect(setIsSubmitting).toHaveBeenLastCalledWith(false);
    expect(view!.getByTestId("location-display").textContent).toBe("/introduction");
  });

  it("shows an empty manual state instead of logging an error when no active manual exists", async () => {
    const missingManualError = Object.assign(new Error("HTTP 404 Not Found - 未找到激活的手册"), {
      status: 404,
    });
    apiGet.mockRejectedValueOnce(missingManualError);

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });

    expect(view.getByText("暂无实验手册")).toBeDefined();
    expect(view.getByRole("heading", { level: 2, name: "暂无实验手册" })).toBeDefined();
    expect(
      view.getByText("当前还没有激活的实验手册。您仍可继续体验实验流程，若需要手册内容，请联系老师或管理员补充。"),
    ).toBeDefined();
    expect(view.container.querySelector("iframe")).toBeNull();
  });

  it("keeps showing the loading state before the manual request settles", async () => {
    const deferredManual = createDeferred<{ file_name: string; file_path: string }>();
    apiGet.mockImplementationOnce(() => deferredManual.promise);

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });

    expect(view.getByTestId("manual-loading")).toBeDefined();
    expect(view.queryByText("暂无实验手册")).toBeNull();
    expect(view.queryByText("实验手册加载失败")).toBeNull();

    await act(async () => {
      deferredManual.resolve({
        file_name: "实验手册.pdf",
        file_path: "/manuals/current.pdf",
      });
      await deferredManual.promise;
    });
  });

  it("shows an error state when the manual request fails for non-404 reasons", async () => {
    const serverError = Object.assign(new Error("HTTP 500 Internal Server Error"), {
      status: 500,
    });
    apiGet.mockRejectedValueOnce(serverError);

    view = await renderIntroduction("/introduction");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "下一步" }));
    });

    expect(view.getByText("实验手册加载失败")).toBeDefined();
    expect(
      view.getByText("当前无法加载实验手册。您仍可继续体验实验流程，建议稍后重试，或联系老师和管理员检查服务状态。"),
    ).toBeDefined();
    expect(view.queryByText("暂无实验手册")).toBeNull();
    expect(view.container.querySelector("iframe")).toBeNull();
  });
});
