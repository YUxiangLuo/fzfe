/// <reference lib="dom" />
/// <reference types="bun-types" />

import { resolve } from "path";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import type { RenderResult } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { buildInitialState } from "../store/experiment/initialState";
import type { ExperimentState } from "../store/experiment/types";

mock.restore();

const r = (p: string) => resolve(import.meta.dir, p);

const apiGet = mock(async (): Promise<any> => ({ is_rejected: false, has_report: false }));
const createNewExperiment = mock(async (): Promise<ExperimentState> => buildInitialState());
const setIsSubmitting = mock((_value: boolean) => {});
let experimentState: ExperimentState = {
  ...buildInitialState(),
  status: "In Progress",
};
const updateState = mock(async (updates: Partial<ExperimentState>) => {
  experimentState = { ...experimentState, ...updates };
});
const initialize = mock(async (
  _options?: { throwOnError?: boolean },
): Promise<ExperimentState> => experimentState);
interface AuthObjectUrlOptions {
  onError?: (error: unknown) => void;
  logErrors?: boolean;
  retryKey?: unknown;
}
let authObjectUrlResult: string | null = "about:blank";
let latestAuthObjectUrlOptions: AuthObjectUrlOptions | undefined;
const useAuthObjectUrlMock = mock((
  filePath?: string | null,
  options?: AuthObjectUrlOptions,
) => {
  if (filePath) latestAuthObjectUrlOptions = options;
  return authObjectUrlResult;
});
const consoleErrorMock = mock(() => {});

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
    useExperiment: () => ({
      state: experimentState,
      ui: { loading: false },
      initialize,
      createNewExperiment,
      setIsSubmitting,
      updateState,
    }),
  }),
);

const LocationDisplay = () => {
  const location = useLocation();
  return <div data-testid="location-display">{location.pathname}</div>;
};

const renderReportStatusCheck = async () => {
  const { default: ReportStatusCheck } = await import("./ReportStatusCheck");
  let view!: RenderResult;

  await act(async () => {
    view = render(
      <MemoryRouter initialEntries={["/status-check"]}>
        <Routes>
          <Route
            path="/status-check"
            element={
              <>
                <ReportStatusCheck />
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

describe("ReportStatusCheck", () => {
  let view: RenderResult | null = null;
  let originalConsoleError: typeof console.error;

  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockResolvedValue({ is_rejected: false, has_report: false });
    createNewExperiment.mockReset();
    createNewExperiment.mockResolvedValue(buildInitialState());
    setIsSubmitting.mockReset();
    experimentState = {
      ...buildInitialState(),
      status: "In Progress",
    };
    updateState.mockReset();
    updateState.mockImplementation(async (updates) => {
      experimentState = { ...experimentState, ...updates };
    });
    initialize.mockReset();
    initialize.mockImplementation(async () => experimentState);
    useAuthObjectUrlMock.mockReset();
    authObjectUrlResult = "about:blank";
    latestAuthObjectUrlOptions = undefined;
    useAuthObjectUrlMock.mockImplementation((filePath, options) => {
      if (filePath) latestAuthObjectUrlOptions = options;
      return authObjectUrlResult;
    });
    consoleErrorMock.mockReset();
    originalConsoleError = console.error;
    console.error = consoleErrorMock;
  });

  afterEach(async () => {
    console.error = originalConsoleError;
    if (view) {
      view.unmount();
      view = null;
    }
    mock.clearAllMocks();
  });

  it("redirects to the introduction page when no latest report exists", async () => {
    view = await renderReportStatusCheck();

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/introduction");
    });
  });

  it("returns a completed experiment without a report to the report submission page", async () => {
    apiGet.mockResolvedValueOnce({
      is_rejected: false,
      has_report: false,
      experiment: {
        experiment_id: 123,
        status: "Completed",
        current_step: 8,
      },
    });

    view = await renderReportStatusCheck();

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/report");
    });
  });

  it("renders submitted report status and keeps the introduction entry available", async () => {
    apiGet.mockResolvedValueOnce({
      is_rejected: false,
      has_report: true,
      experiment: {
        experiment_id: 123,
        status: "Completed",
        current_step: 8,
        start_time: "2026-03-01T08:00:00Z",
        last_activity_at: "2026-03-01T10:00:00Z",
        completion_time: "2026-03-01T11:00:00Z",
      },
      report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: "content",
        pdf_file_path: "/reports/123.pdf",
        status: "submitted",
        submitted_at: "2026-03-01T11:30:00Z",
        grade: null,
        feedback: null,
        graded_by: null,
      },
    });

    view = await renderReportStatusCheck();

    expect(view.getByText("您的实验报告已提交")).toBeDefined();
    expect(view.getByRole("main")).toBeDefined();
    expect(view.getByRole("heading", { level: 1, name: "实验报告状态" })).toBeDefined();
    expect(view.getByText("待评分")).toBeDefined();
    expect(view.getByText("暂未评分，请等待教师或助教完成评阅。")).toBeDefined();
    expect(createNewExperiment).not.toHaveBeenCalled();

    const downloadLink = view.getByRole("link", { name: "下载 PDF" });
    expect(downloadLink.getAttribute("href")).toBe("about:blank");
    expect(downloadLink.getAttribute("download")).toBe("实验报告.pdf");
    expect(downloadLink.getAttribute("target")).toBeNull();

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "进入实验首页" }));
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/introduction");
    });
    expect(createNewExperiment).not.toHaveBeenCalled();
  });

  it("keeps the immediate parent rejection and PDF entry beside a submitted retry report", async () => {
    apiGet.mockResolvedValueOnce({
      is_rejected: false,
      has_report: true,
      redo_in_progress: false,
      experiment: {
        experiment_id: 777,
        retry_of_experiment_id: 123,
        status: "Completed",
        current_step: 8,
      },
      report: {
        report_id: 19,
        experiment_id: 777,
        student_id: 8,
        report_content: "current retry",
        pdf_file_path: "/reports/current-19.pdf",
        pdf_file_available: true,
        status: "submitted",
        submitted_at: "2026-03-02T11:30:00Z",
        grade: null,
        feedback: null,
        graded_by: null,
      },
      rejected_report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: "archived parent",
        pdf_file_path: "/reports/parent-9.pdf",
        pdf_file_available: true,
        status: "rejected",
        submitted_at: "2026-03-01T11:30:00Z",
        grade: null,
        feedback: "补齐误差分析后重新完成全部步骤",
        graded_by: 5,
      },
    });

    view = await renderReportStatusCheck();

    expect(view.getByText("您的实验报告已提交")).toBeDefined();
    expect(view.getByText("原驳回要求（只读）")).toBeDefined();
    expect(view.getByText("补齐误差分析后重新完成全部步骤")).toBeDefined();
    const originalReportLink = view.getByRole("link", { name: "查看重做前原报告 PDF" });
    expect(originalReportLink.getAttribute("href")).toBe("about:blank");
    expect(originalReportLink.getAttribute("target")).toBe("_blank");
    expect(createNewExperiment).not.toHaveBeenCalled();
  });

  it("shows a bounded PDF failure state and retries without exposing backend details", async () => {
    authObjectUrlResult = null;
    apiGet.mockResolvedValueOnce({
      is_rejected: false,
      has_report: true,
      experiment: {
        experiment_id: 123,
        status: "Completed",
        current_step: 8,
        start_time: "2026-03-01T08:00:00Z",
        last_activity_at: "2026-03-01T10:00:00Z",
        completion_time: "2026-03-01T11:00:00Z",
      },
      report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: "content",
        pdf_file_path: "/reports/missing.pdf",
        status: "submitted",
        submitted_at: "2026-03-01T11:30:00Z",
        grade: null,
        feedback: null,
        graded_by: null,
      },
    });

    view = await renderReportStatusCheck();
    expect(latestAuthObjectUrlOptions?.logErrors).toBeFalse();

    await act(async () => {
      latestAuthObjectUrlOptions?.onError?.(
        new Error("token=secret&detail=private backend path"),
      );
    });

    expect(view.getByRole("alert").textContent).toContain("PDF 加载失败");
    expect(view.queryByText(/secret|private backend path/)).toBeNull();

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "重新加载 PDF" }));
    });
    expect(latestAuthObjectUrlOptions?.retryKey).toBe(1);
    expect(view.getByRole("status").textContent).toContain("正在加载 PDF 预览");
  });

  it("renders graded report score and feedback without creating a new experiment", async () => {
    apiGet.mockResolvedValueOnce({
      is_rejected: false,
      has_report: true,
      experiment: {
        experiment_id: 123,
        status: "Completed",
        current_step: 8,
        start_time: "2026-03-01T08:00:00Z",
        last_activity_at: "2026-03-01T10:00:00Z",
        completion_time: "2026-03-01T11:00:00Z",
      },
      report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: "content",
        pdf_file_path: "/reports/123.pdf",
        status: "graded",
        submitted_at: "2026-03-01T11:30:00Z",
        grade: 92.5,
        feedback: "报告结构完整，误差分析充分。",
        graded_by: 5,
      },
    });

    view = await renderReportStatusCheck();

    expect(view.getByText("您的实验报告已评分")).toBeDefined();
    expect(view.getByText("已评分")).toBeDefined();
    expect(view.getByText("92.5")).toBeDefined();
    expect(view.getByText("报告结构完整，误差分析充分。")).toBeDefined();
    expect(createNewExperiment).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "进入实验首页" }));
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/introduction");
    });
    expect(createNewExperiment).not.toHaveBeenCalled();
  });

  it("shows only the safe fallback message when loading the status fails", async () => {
    apiGet.mockRejectedValueOnce(new Error("token=secret&detail=backend exploded"));

    view = await renderReportStatusCheck();

    expect(view.getByText("无法获取报告状态，请稍后重试。")).toBeDefined();
    expect(view.queryByText("backend exploded")).toBeNull();
    expect(consoleErrorMock).toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: "直接进入实验首页" }));
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/introduction");
    });
  });

  it("renders rejected report details and restarts the experiment", async () => {
    apiGet.mockResolvedValueOnce({
      is_rejected: true,
      experiment: {
        experiment_id: 123,
        status: "Completed",
        current_step: 8,
        start_time: "2026-03-01T08:00:00Z",
        last_activity_at: "2026-03-01T10:00:00Z",
        completion_time: "2026-03-01T11:00:00Z",
      },
      report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: "content",
        pdf_file_path: "/reports/123.pdf",
        status: "rejected",
        submitted_at: "2026-03-01T11:30:00Z",
        grade: null,
        feedback: "请补充评估依据",
        graded_by: 5,
      },
    });

    let resolveRestart!: (state: ExperimentState) => void;
    createNewExperiment.mockImplementationOnce(
      () =>
        new Promise<ExperimentState>((resolve) => {
          resolveRestart = resolve;
        }),
    );

    view = await renderReportStatusCheck();

    expect(view.getByText("您的上一份实验报告已被驳回")).toBeDefined();
    expect(view.getByText("请补充评估依据")).toBeDefined();
    expect(view.queryByText("123")).toBeNull();

    const downloadLink = view.getByRole("link", { name: "下载 PDF" });
    expect(downloadLink.getAttribute("href")).toBe("about:blank");

    const restartButton = view.getByRole("button", { name: /重新进行实验/ });
    expect(restartButton).toBeDefined();

    await act(async () => {
      fireEvent.click(restartButton);
    });

    expect(setIsSubmitting).toHaveBeenCalledWith(true);
    expect(createNewExperiment).toHaveBeenCalledWith({ rejectedReportId: 9 });

    await act(async () => {
      const retriedExperiment = {
        ...buildInitialState(),
        experiment_id: 777,
        retry_of_experiment_id: 123,
        status: "In Progress",
        current_step: 4,
        highest_completed_step: 3,
      } satisfies ExperimentState;
      experimentState = retriedExperiment;
      resolveRestart(retriedExperiment);
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/data");
    });
    expect(initialize).toHaveBeenCalledWith({ throwOnError: true });
    expect(setIsSubmitting).toHaveBeenLastCalledWith(false);
  });

  it("converges to report status when a retry becomes submitted before navigation", async () => {
    const rejectedReport = {
      report_id: 9,
      experiment_id: 123,
      student_id: 8,
      report_content: "parent",
      pdf_file_path: "/reports/123.pdf",
      status: "rejected",
      submitted_at: "2026-03-01T11:30:00Z",
      grade: null,
      feedback: "请完整重做",
      graded_by: 5,
    };
    const submittedReport = {
      ...rejectedReport,
      report_id: 10,
      experiment_id: 777,
      report_content: "retry",
      status: "submitted",
      feedback: null,
      graded_by: null,
    };
    const retryExperiment = {
      ...buildInitialState(),
      experiment_id: 777,
      student_id: 8,
      retry_of_experiment_id: 123,
      status: "Completed" as const,
      current_step: 7,
      highest_completed_step: 7,
    };
    apiGet
      .mockResolvedValueOnce({
        is_rejected: true,
        has_report: true,
        experiment: {
          experiment_id: 123,
          status: "Completed",
          current_step: 7,
        },
        report: rejectedReport,
      })
      .mockResolvedValueOnce({
        is_rejected: false,
        has_report: true,
        redo_in_progress: false,
        experiment: {
          experiment_id: 777,
          retry_of_experiment_id: 123,
          status: "Completed",
          current_step: 7,
        },
        report: submittedReport,
        rejected_report: rejectedReport,
      });
    createNewExperiment.mockResolvedValueOnce(retryExperiment);
    // /active maps a Completed attempt with a report to the empty state. The
    // status projection must win instead of routing this tab to /report.
    initialize.mockResolvedValueOnce(buildInitialState());

    view = await renderReportStatusCheck();
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: /重新进行实验/ }));
    });

    await waitFor(() => {
      expect(view!.getByText("您的实验报告已提交")).toBeDefined();
    });
    expect(view.getByTestId("location-display").textContent).toBe("/status-check");
    expect(initialize).toHaveBeenCalledWith({ throwOnError: true });
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("stays on the redo status page when strict active-state refresh fails", async () => {
    apiGet.mockResolvedValueOnce({
      is_rejected: false,
      has_report: false,
      redo_in_progress: true,
      experiment: {
        experiment_id: 777,
        retry_of_experiment_id: 123,
        status: "In Progress",
        current_step: 4,
      },
      rejected_report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: "parent",
        pdf_file_path: "/reports/123.pdf",
        status: "rejected",
        submitted_at: "2026-03-01T11:30:00Z",
        grade: null,
        feedback: "请完整重做",
        graded_by: 5,
      },
    });
    initialize.mockRejectedValueOnce(new Error("network unavailable"));

    view = await renderReportStatusCheck();
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: /继续重做实验/ }));
    });

    expect(initialize).toHaveBeenCalledWith({ throwOnError: true });
    expect(view.getByText("刷新报告状态失败，请稍后重试。")).toBeDefined();
    expect(view.getByTestId("location-display").textContent).toBe("/status-check");
  });

  it("refreshes redo status when the tab regains focus", async () => {
    const rejectedReport = {
      report_id: 9,
      experiment_id: 123,
      student_id: 8,
      report_content: "parent",
      pdf_file_path: "/reports/123.pdf",
      status: "rejected",
      submitted_at: "2026-03-01T11:30:00Z",
      grade: null,
      feedback: "请完整重做",
      graded_by: 5,
    };
    apiGet
      .mockResolvedValueOnce({
        is_rejected: false,
        has_report: false,
        redo_in_progress: true,
        experiment: {
          experiment_id: 777,
          retry_of_experiment_id: 123,
          status: "In Progress",
          current_step: 4,
        },
        rejected_report: rejectedReport,
      })
      .mockResolvedValueOnce({
        is_rejected: false,
        has_report: true,
        redo_in_progress: false,
        experiment: {
          experiment_id: 777,
          retry_of_experiment_id: 123,
          status: "Completed",
          current_step: 7,
        },
        report: {
          ...rejectedReport,
          report_id: 10,
          experiment_id: 777,
          report_content: "retry",
          status: "submitted",
          feedback: null,
          graded_by: null,
        },
        rejected_report: rejectedReport,
      });

    view = await renderReportStatusCheck();
    expect(view.getByText("您正在按驳回要求完整重做")).toBeDefined();

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => {
      expect(view!.getByText("您的实验报告已提交")).toBeDefined();
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(view.getByTestId("location-display").textContent).toBe("/status-check");
  });

  it("syncs the latest descendant before continuing after a stale ancestor retry", async () => {
    const staleRejectedReport = {
      report_id: 9,
      experiment_id: 123,
      student_id: 8,
      report_content: "content",
      pdf_file_path: "/reports/123.pdf",
      status: "rejected",
      submitted_at: "2026-03-01T11:30:00Z",
      grade: null,
      feedback: "请补充评估依据",
      graded_by: 5,
    };
    const latestRejectedReport = {
      ...staleRejectedReport,
      report_id: 10,
      experiment_id: 456,
      feedback: "第二轮仍需完整重做",
    };
    const currentExperiment = {
      ...buildInitialState(),
      experiment_id: 777,
      student_id: 8,
      retry_of_experiment_id: 456,
      status: "In Progress" as const,
      state_version: 4,
      current_step: 4,
      highest_completed_step: 3,
    };
    experimentState = {
      ...buildInitialState(),
      experiment_id: 123,
      status: "Completed",
      current_step: 7,
      highest_completed_step: 7,
    };
    apiGet
      .mockResolvedValueOnce({
        is_rejected: true,
        has_report: true,
        experiment: {
          experiment_id: 123,
          status: "Completed",
          current_step: 8,
        },
        report: staleRejectedReport,
      })
      .mockResolvedValueOnce({
        is_rejected: false,
        has_report: false,
        redo_in_progress: true,
        experiment: {
          experiment_id: 777,
          retry_of_experiment_id: 456,
          status: "In Progress",
          current_step: 4,
        },
        rejected_report: latestRejectedReport,
      });
    createNewExperiment.mockRejectedValueOnce(Object.assign(
      new Error("该驳回报告不是当前正式实验"),
      {
        status: 409,
        payload: {
          code: "REJECTED_REPORT_NOT_LATEST",
          current: currentExperiment,
        },
      },
    ));

    view = await renderReportStatusCheck();
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: /重新进行实验/ }));
    });

    await waitFor(() => {
      expect(view!.getByText("您正在按驳回要求完整重做")).toBeDefined();
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(updateState).toHaveBeenCalledWith(
      expect.objectContaining({
        experiment_id: 777,
        retry_of_experiment_id: 456,
        state_version: 4,
        current_step: 4,
      }),
      { skipSync: true },
    );
    expect(view.queryByText("创建重做实验失败，请稍后重试。")).toBeNull();
    expect(view.getByTestId("location-display").textContent).toBe("/status-check");

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: /继续重做实验/ }));
    });

    expect(initialize).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("location-display").textContent).toBe("/data");
    expect(setIsSubmitting).toHaveBeenLastCalledWith(false);
  });

  it("refreshes again when the active retry advances before continue navigation", async () => {
    const rejectedReport = {
      report_id: 10,
      experiment_id: 456,
      student_id: 8,
      report_content: "content",
      pdf_file_path: "/reports/456.pdf",
      status: "rejected",
      submitted_at: "2026-03-02T11:30:00Z",
      grade: null,
      feedback: "第二轮驳回原因",
      graded_by: 5,
    };
    const latestRejectedReport = {
      ...rejectedReport,
      report_id: 11,
      experiment_id: 777,
      feedback: "第三轮驳回原因",
    };
    const newerRetry = {
      ...buildInitialState(),
      experiment_id: 888,
      student_id: 8,
      retry_of_experiment_id: 777,
      status: "In Progress" as const,
      state_version: 2,
      current_step: 4,
      highest_completed_step: 3,
    };
    apiGet
      .mockResolvedValueOnce({
        is_rejected: false,
        has_report: false,
        redo_in_progress: true,
        experiment: {
          experiment_id: 777,
          retry_of_experiment_id: 456,
          status: "In Progress",
          current_step: 2,
        },
        rejected_report: rejectedReport,
      })
      .mockResolvedValueOnce({
        is_rejected: false,
        has_report: false,
        redo_in_progress: true,
        experiment: {
          experiment_id: 888,
          retry_of_experiment_id: 777,
          status: "In Progress",
          current_step: 4,
        },
        rejected_report: latestRejectedReport,
      });
    initialize.mockImplementation(async () => {
      experimentState = newerRetry;
      return newerRetry;
    });

    view = await renderReportStatusCheck();
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: /继续重做实验/ }));
    });

    await waitFor(() => {
      expect(view!.getByText("第三轮驳回原因")).toBeDefined();
    });
    expect(view.getByTestId("location-display").textContent).toBe("/status-check");
    expect(apiGet).toHaveBeenCalledTimes(2);

    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: /继续重做实验/ }));
    });

    expect(initialize).toHaveBeenCalledTimes(2);
    expect(view.getByTestId("location-display").textContent).toBe("/data");
  });

  it("syncs a completed descendant before entering report recovery", async () => {
    const staleRejectedReport = {
      report_id: 9,
      experiment_id: 123,
      student_id: 8,
      report_content: "content",
      pdf_file_path: "/reports/123.pdf",
      status: "rejected",
      submitted_at: "2026-03-01T11:30:00Z",
      grade: null,
      feedback: "请完整重做",
      graded_by: 5,
    };
    const completedRetry = {
      ...buildInitialState(),
      experiment_id: 777,
      student_id: 8,
      retry_of_experiment_id: 456,
      status: "Completed" as const,
      state_version: 6,
      current_step: 7,
      highest_completed_step: 7,
      quiz_about_model_completed: true,
      quiz_about_plan_completed: true,
    };
    experimentState = {
      ...buildInitialState(),
      experiment_id: 123,
      status: "Completed",
      current_step: 7,
      highest_completed_step: 7,
    };
    apiGet
      .mockResolvedValueOnce({
        is_rejected: true,
        has_report: true,
        experiment: {
          experiment_id: 123,
          status: "Completed",
          current_step: 7,
        },
        report: staleRejectedReport,
      })
      .mockResolvedValueOnce({
        is_rejected: false,
        has_report: false,
        redo_in_progress: false,
        experiment: {
          experiment_id: 777,
          retry_of_experiment_id: 456,
          status: "Completed",
          current_step: 7,
        },
      });
    createNewExperiment.mockRejectedValueOnce(Object.assign(new Error("stale retry"), {
      status: 409,
      payload: {
        code: "REJECTED_REPORT_NOT_LATEST",
        current: completedRetry,
      },
    }));

    view = await renderReportStatusCheck();
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: /重新进行实验/ }));
    });

    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/report");
    });
    expect(experimentState.experiment_id).toBe(777);
    expect(experimentState.retry_of_experiment_id).toBe(456);
    expect(experimentState.state_version).toBe(6);
  });

  it("keeps the parent rejection reason and PDF visible after refreshing during a retry", async () => {
    experimentState = {
      ...buildInitialState(),
      experiment_id: 777,
      student_id: 8,
      retry_of_experiment_id: 123,
      status: "In Progress",
      current_step: 1,
      highest_completed_step: 0,
      state_version: 0,
    };
    apiGet.mockResolvedValueOnce({
      is_rejected: false,
      has_report: false,
      redo_in_progress: true,
      experiment: {
        experiment_id: 777,
        retry_of_experiment_id: 123,
        status: "In Progress",
        current_step: 1,
      },
      rejected_report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: "archived",
        pdf_file_path: "/reports/parent-9.pdf",
        pdf_file_available: true,
        status: "rejected",
        submitted_at: "2026-03-01T11:30:00Z",
        grade: null,
        feedback: "补齐误差分析后完整重做",
        graded_by: 5,
      },
    });

    view = await renderReportStatusCheck();

    expect(view.getByText("您正在按驳回要求完整重做")).toBeDefined();
    expect(view.getByText("补齐误差分析后完整重做")).toBeDefined();
    expect(view.getByRole("link", { name: "下载 PDF" }).getAttribute("href")).toBe("about:blank");
    expect(createNewExperiment).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole("button", { name: /继续重做实验/ }));
    await waitFor(() => {
      expect(view!.getByTestId("location-display").textContent).toBe("/industry");
    });
  });

  it("refreshes an already-open submitted status page and shows a later rejection", async () => {
    const experiment = {
      experiment_id: 123,
      status: "Completed",
      current_step: 8,
      start_time: "2026-03-01T08:00:00Z",
      last_activity_at: "2026-03-01T10:00:00Z",
      completion_time: "2026-03-01T11:00:00Z",
    };
    const submittedReport = {
      report_id: 9,
      experiment_id: 123,
      student_id: 8,
      report_content: "content",
      pdf_file_path: "/reports/123.pdf",
      status: "submitted",
      submitted_at: "2026-03-01T11:30:00Z",
      grade: null,
      feedback: null,
      graded_by: null,
    };
    apiGet
      .mockResolvedValueOnce({
        is_rejected: false,
        has_report: true,
        redo_in_progress: false,
        experiment,
        report: submittedReport,
      })
      .mockResolvedValueOnce({
        is_rejected: true,
        has_report: true,
        redo_in_progress: false,
        experiment,
        report: {
          ...submittedReport,
          status: "rejected",
          feedback: "重新完成全部步骤",
        },
      });

    view = await renderReportStatusCheck();
    fireEvent.click(view.getByRole("button", { name: /刷新评阅状态/ }));

    await waitFor(() => {
      expect(view!.getByText("您的上一份实验报告已被驳回")).toBeDefined();
      expect(view!.getByText("重新完成全部步骤")).toBeDefined();
    });
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("stays on the rejected report when creating the retry fails", async () => {
    apiGet.mockResolvedValueOnce({
      is_rejected: true,
      has_report: true,
      experiment: {
        experiment_id: 123,
        status: "Completed",
        current_step: 8,
        start_time: "2026-03-01T08:00:00Z",
        last_activity_at: "2026-03-01T10:00:00Z",
        completion_time: "2026-03-01T11:00:00Z",
      },
      report: {
        report_id: 9,
        experiment_id: 123,
        student_id: 8,
        report_content: "content",
        pdf_file_path: "/reports/123.pdf",
        status: "rejected",
        submitted_at: "2026-03-01T11:30:00Z",
        grade: null,
        feedback: "请补充评估依据",
        graded_by: 5,
      },
    });
    createNewExperiment.mockRejectedValueOnce(new Error("private backend detail"));

    view = await renderReportStatusCheck();
    await act(async () => {
      fireEvent.click(view!.getByRole("button", { name: /重新进行实验/ }));
    });

    await waitFor(() => {
      expect(view!.getByRole("alert").textContent).toContain("创建重做实验失败，请稍后重试。");
    });
    expect(view.getByTestId("location-display").textContent).toBe("/status-check");
    expect(view.queryByText("private backend detail")).toBeNull();
    expect(setIsSubmitting).toHaveBeenLastCalledWith(false);
  });
});
