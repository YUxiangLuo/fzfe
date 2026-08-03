/// <reference lib="dom" />
/// <reference types="bun-types" />

import { App as AntdApp } from "antd";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { resolve } from "node:path";
import type { AcademicTerm } from "../types";

const r = (relativePath: string) => resolve(import.meta.dir, relativePath);
const apiGet = mock(async (_path: string): Promise<AcademicTerm[]> => []);
const apiPut = mock(async (_path: string, _body: unknown): Promise<unknown> => ({}));

mock.module(r("../../../utils/apiClient.ts"), () => ({
  apiClient: {
    get: apiGet,
    put: apiPut,
    post: mock(async () => ({})),
    delete: mock(async () => ({})),
  },
}));

const componentPath = resolve(import.meta.dir, "./AcademicTermManagement.tsx");
const { AccessibleActionButton, default: AcademicTermManagement } = await import(
  `${componentPath}?academic-term-behavior-tests`
);

const historicalTerm: AcademicTerm = {
  term_id: 7,
  academic_year: "2025-2026",
  semester: 1,
  term_label: "2025-2026 第1学期",
  is_active: false,
  class_count: 0,
  created_at: "2026-01-01T00:00:00.000Z",
};

describe("AccessibleActionButton", () => {
  it("keeps an unavailable action focusable and exposes its reason", () => {
    const onClick = mock(() => {});
    const view = render(
      <AccessibleActionButton
        actionLabel="删除 2025-2026 第2学期"
        disabledReason="当前学期不能删除"
        onClick={onClick}
      >
        删除
      </AccessibleActionButton>,
    );

    const button = view.getByRole("button", {
      name: "删除 2025-2026 第2学期不可用：当前学期不能删除",
    });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("tabindex")).not.toBe("-1");

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("runs an available action and identifies its target", () => {
    const onClick = mock(() => {});
    const view = render(
      <AccessibleActionButton
        actionLabel="删除 2025-2026 第1学期"
        onClick={onClick}
      >
        删除
      </AccessibleActionButton>,
    );

    fireEvent.click(view.getByRole("button", { name: "删除 2025-2026 第1学期" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("AcademicTermManagement mutation safety", () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockResolvedValue([historicalTerm]);
    apiPut.mockReset();
    apiPut.mockResolvedValue({});
  });

  it("uses a synchronous lock to reject same-tick duplicate set-current requests", async () => {
    let resolveMutation!: () => void;
    const pendingMutation = new Promise<void>((resolvePromise) => {
      resolveMutation = resolvePromise;
    });
    apiPut.mockReturnValueOnce(pendingMutation);
    const view = render(
      <AntdApp>
        <AcademicTermManagement />
      </AntdApp>,
    );

    const action = await view.findByRole("button", {
      name: "设为当前学期：2025-2026 第1学期",
    });
    fireEvent.click(action);
    fireEvent.click(action);
    expect(apiPut).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveMutation();
      await pendingMutation;
    });
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
  });

  it("reports a successful mutation with a failed refresh as one honest warning", async () => {
    apiGet
      .mockResolvedValueOnce([historicalTerm])
      .mockRejectedValueOnce(new Error("refresh unavailable"));
    const view = render(
      <AntdApp>
        <AcademicTermManagement />
      </AntdApp>,
    );

    fireEvent.click(await view.findByRole("button", {
      name: "设为当前学期：2025-2026 第1学期",
    }));

    expect(await view.findByText("当前学期已更新，但列表刷新失败，请手动刷新页面"))
      .toBeDefined();
    expect(view.queryByText(/^当前学期已更新$/)).toBeNull();
  });
});
