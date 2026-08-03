/// <reference types="bun-types" />
/// <reference lib="dom" />

import { resolve } from "path";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";

mock.restore();

const r = (p: string) => resolve(import.meta.dir, p);

const apiGet = mock(async (): Promise<any> => ({
  user_id: 1,
  username: "alice",
  full_name: "Alice",
  email: "alice@example.com",
  role: "Student",
  created_at: "2026-03-08T00:00:00Z",
  must_change_password: false,
}));

let experimentValue = {
  ui: {
    isTrainingLocked: false,
  },
};

const confirmMock = mock(async () => false);

mock.module(r("../../../utils/apiClient.ts"), () => ({
  apiClient: {
    get: apiGet,
  },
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

const renderHeader = async (initialEntry = "/industry") => {
  const modulePath = "./Header?header-component-test";
  const { default: Header } = await import(modulePath) as typeof import("./Header");
  let view!: ReturnType<typeof render>;

  await act(async () => {
    view = render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <Header />
      </MemoryRouter>,
    );
    await Promise.resolve();
  });

  return view;
};

describe("Header", () => {
  beforeEach(() => {
    experimentValue = {
      ui: {
        isTrainingLocked: false,
      },
    };
    apiGet.mockReset();
    apiGet.mockResolvedValue({
      user_id: 1,
      username: "alice",
      full_name: "Alice",
      email: "alice@example.com",
      role: "Student",
      created_at: "2026-03-08T00:00:00Z",
      must_change_password: false,
    });
    confirmMock.mockReset();
    confirmMock.mockResolvedValue(false);
  });

  afterEach(() => {
    mock.clearAllMocks();
  });

  it("loads the current user and shows the password-change prompt when required", async () => {
    apiGet.mockResolvedValueOnce({
      user_id: 1,
      username: "alice",
      full_name: "Alice",
      email: "alice@example.com",
      role: "Student",
      created_at: "2026-03-08T00:00:00Z",
      must_change_password: true,
    });

    const view = await renderHeader("/model?tab=metrics#summary");

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledWith("/users/me");
    });
    await waitFor(() => {
      expect(view.getByText("alice").textContent).toBe("alice");
    });

    expect(view.getByText("学生").textContent).toBe("学生");
    expect(view.getByText("请尽快修改初始密码").textContent).toBe("请尽快修改初始密码");
  });

  it("shows an actionable retry when user information cannot be loaded", async () => {
    apiGet.mockRejectedValueOnce(new Error("网络连接失败，请检查网络连接后重试"));
    const view = await renderHeader();

    const retryButton = await view.findByRole("button", { name: "重试加载用户信息" });
    expect(view.getByText("用户信息暂不可用")).toBeDefined();
    expect(view.getByText("网络连接失败，请检查网络连接后重试")).toBeDefined();

    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledTimes(2);
      expect(view.getByText("alice")).toBeDefined();
    });
  });

  it("keeps a visible retry action in the compact mobile header", async () => {
    apiGet.mockRejectedValueOnce(new Error("网络连接失败，请检查网络连接后重试"));
    const view = await renderHeader();

    const mobileRetry = await view.findByRole("button", {
      name: "重试加载用户信息（移动端）",
    });
    const alert = view.getByRole("alert");
    expect(alert.textContent).toContain("用户信息加载失败");
    expect(alert.textContent).toContain("网络连接失败");

    fireEvent.click(mobileRetry);

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledTimes(2);
      expect(view.getByText("alice")).toBeDefined();
    });
  });

  it("prevents navigation and logout while training is locked", async () => {
    experimentValue = {
      ui: {
        isTrainingLocked: true,
      },
    };

    const view = await renderHeader();

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledWith("/users/me");
    });

    const introLink = view.getByRole("link", { name: "实验介绍" });
    const logoutButton = view.getByRole("button", { name: "退出登录" });

    expect(introLink.getAttribute("aria-disabled")).toBe("true");
    expect(introLink.getAttribute("title")).toContain("模型训练进行中");
    expect((logoutButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(logoutButton);

    expect(confirmMock).not.toHaveBeenCalled();
  });

  it("asks for confirmation before logging out when training is not locked", async () => {
    const view = await renderHeader();

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledWith("/users/me");
    });

    const logoutButton = view.getByRole("button", { name: "退出登录" });

    fireEvent.click(logoutButton);

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledTimes(1);
    });

    expect(confirmMock).toHaveBeenCalledWith({
      title: "确认退出",
      message: "您确定要退出系统吗？未保存的实验进度可能会丢失。",
      confirmText: "退出",
      cancelText: "取消",
      variant: "danger",
    });
  });
});
