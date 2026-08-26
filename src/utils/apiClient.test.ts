/// <reference types="bun-types" />

import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { resolve } from "node:path";

mock.restore();

const apiClientModulePath = resolve(import.meta.dir, "./apiClient.ts");
const sessionModulePath = resolve(import.meta.dir, "./session.ts");
const actualSessionModule = await import("./session");

const clearSessionAndRedirectMock = mock(() => {});
const getStoredTokenMock = mock(() => "test-token");
const fetchMock = mock<typeof fetch>();
const originalFetch = globalThis.fetch;

mock.module(sessionModulePath, () => ({
  ...actualSessionModule,
  clearSessionAndRedirect: clearSessionAndRedirectMock,
  getStoredToken: getStoredTokenMock,
}));

let importVersion = 0;
const loadApiClient = async () => {
  importVersion += 1;
  return import(`${apiClientModulePath}?password-401-test=${importVersion}`);
};

describe("apiClient change-password 401 handling", () => {
  beforeEach(() => {
    clearSessionAndRedirectMock.mockReset();
    getStoredTokenMock.mockReset();
    getStoredTokenMock.mockReturnValue("test-token");
    fetchMock.mockReset();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    mock.clearAllMocks();
  });

  it("preserves the session for the backend's exact current-password mismatch", async () => {
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({ error: "当前密码错误" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    ));
    const { apiClient } = await loadApiClient();

    await expect(apiClient.put("/users/me/password", {
      currentPassword: "wrong",
      newPassword: "replacement-password",
    })).rejects.toThrow("当前密码错误");

    expect(clearSessionAndRedirectMock).not.toHaveBeenCalled();
  });

  it("clears the session when JWT middleware rejects the password request", async () => {
    fetchMock.mockResolvedValueOnce(new Response("Unauthorized", {
      status: 401,
      statusText: "Unauthorized",
      headers: {
        "WWW-Authenticate": 'Bearer error="invalid_token",error_description="token verification failure"',
        "X-Request-ID": "0123456789ABCDEF0123456789ABCDEF",
      },
    }));
    const { apiClient } = await loadApiClient();

    try {
      await apiClient.put("/users/me/password", {
        currentPassword: "current",
        newPassword: "replacement-password",
      });
      throw new Error("expected request to fail");
    } catch (error) {
      expect(error).toMatchObject({
        status: 401,
        payload: "Unauthorized",
        requestId: "0123456789abcdef0123456789abcdef",
      });
      expect((error as Error).message).toContain("会话已过期，请重新登录");
      expect((error as Error).message).toContain("请求编号：0123456789abcdef0123456789abcdef");
    }

    expect(clearSessionAndRedirectMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed when an auth challenge accompanies even a lookalike payload", async () => {
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({ error: "当前密码错误" }),
      {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "WWW-Authenticate": 'Bearer error="invalid_token"',
        },
      },
    ));
    const { apiClient } = await loadApiClient();

    await expect(apiClient.put("/users/me/password", {
      currentPassword: "current",
      newPassword: "replacement-password",
    })).rejects.toThrow("会话已过期，请重新登录");

    expect(clearSessionAndRedirectMock).toHaveBeenCalledTimes(1);
  });

  it("retains the backend correlation id on structured response errors", async () => {
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({ error: "权限不足" }),
      {
        status: 403,
        headers: {
          "Content-Type": "application/json",
          "X-Request-ID": "0123456789abcdef0123456789abcdef",
        },
      },
    ));
    const { apiClient } = await loadApiClient();

    try {
      await apiClient.get("/runtime-info");
      throw new Error("expected request to fail");
    } catch (error) {
      expect(error).toMatchObject({
        status: 403,
        requestId: "0123456789abcdef0123456789abcdef",
      });
      expect((error as Error).message).toContain(
        "请求编号：0123456789abcdef0123456789abcdef",
      );
    }
  });

  it("ignores malformed correlation headers instead of displaying untrusted text", async () => {
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({ error: "权限不足" }),
      {
        status: 403,
        headers: {
          "Content-Type": "application/json",
          "X-Request-ID": "<script>alert(1)</script>",
        },
      },
    ));
    const { apiClient } = await loadApiClient();

    try {
      await apiClient.get("/runtime-info");
      throw new Error("expected request to fail");
    } catch (error) {
      expect(error).not.toHaveProperty("requestId");
      expect((error as Error).message).not.toContain("<script>");
      expect((error as Error).message).not.toContain("请求编号");
    }
  });
});
