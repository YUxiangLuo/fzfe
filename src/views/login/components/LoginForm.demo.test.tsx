/// <reference types="bun-types" />
/// <reference lib="dom" />

import { beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";

const demoStudents = [
  { username: "20240001", password: "20240001" },
  { username: "20240002", password: "20240002" },
];
let nextStudentIndex = 0;

const getDemoLoginCredentialMock = mock((
  role: string,
  options: { preferredUsername?: string } = {},
) => {
  if (role === "student") {
    const preferred = demoStudents.find(
      ({ username }) => username === options.preferredUsername,
    );
    if (preferred) return preferred;
    const selected = demoStudents[nextStudentIndex % demoStudents.length] ?? null;
    nextStudentIndex += 1;
    return selected;
  }
  return (
    {
      teacher: { username: "teacher1", password: "111111" },
      assistant: { username: "assistant1", password: "111111" },
      admin: { username: "admin", password: "password123" },
    } as Record<string, { username: string; password: string }>
  )[role] ?? null;
});

// 本文件验证“演示版”行为：通过模块级 mock 模拟 --mode demo 编译结果。
// 与 LoginForm.test.tsx（演示开关关闭的默认行为）配套；test:unit 使用
// --isolate 运行，两个文件的模块注册表互不影响。
mock.module("../../../config/demoLogin", () => ({
  DEMO_LOGIN_ENABLED: true,
  getDemoLoginCredential: getDemoLoginCredentialMock,
}));

import { LoginForm } from "./LoginForm";

const renderLoginForm = (selectedRole: string) => render(
  <LoginForm
    selectedRole={selectedRole}
    onSubmit={mock(async () => {})}
    onSwitchToRegister={mock(() => {})}
    isLoading={false}
    error={null}
  />,
);

describe("LoginForm (demo build)", () => {
  beforeEach(() => {
    nextStudentIndex = 0;
    getDemoLoginCredentialMock.mockClear();
  });

  it("prefills the student credential on initial render", () => {
    const view = renderLoginForm("student");

    expect((view.getByLabelText("学号") as HTMLInputElement).value).toBe("20240001");
    expect((view.getByLabelText("密码") as HTMLInputElement).value).toBe("20240001");
  });

  it("selects another seed student after leaving and returning to the student role", () => {
    const view = renderLoginForm("student");
    expect((view.getByLabelText("学号") as HTMLInputElement).value).toBe("20240001");

    view.rerender(
      <LoginForm
        selectedRole="teacher"
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error={null}
      />,
    );
    view.rerender(
      <LoginForm
        selectedRole="student"
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error={null}
      />,
    );

    expect((view.getByLabelText("学号") as HTMLInputElement).value).toBe("20240002");
    expect((view.getByLabelText("密码") as HTMLInputElement).value).toBe("20240002");
  });

  it.each([
    ["teacher", "teacher1", "111111"],
    ["assistant", "assistant1", "111111"],
    ["admin", "admin", "password123"],
  ])("follows role switches to %s with linked credentials", (role, username, password) => {
    const view = renderLoginForm("student");
    view.rerender(
      <LoginForm
        selectedRole={role}
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error={null}
      />,
    );

    expect((view.getByLabelText("用户名") as HTMLInputElement).value).toBe(username);
    expect((view.getByLabelText("密码") as HTMLInputElement).value).toBe(password);
  });

  it("overrides manually edited fields when the role changes", () => {
    const view = renderLoginForm("student");

    fireEvent.change(view.getByLabelText("学号"), { target: { value: "20249999" } });
    fireEvent.change(view.getByLabelText("密码"), { target: { value: "custom" } });
    expect((view.getByLabelText("学号") as HTMLInputElement).value).toBe("20249999");

    view.rerender(
      <LoginForm
        selectedRole="teacher"
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error={null}
      />,
    );

    expect((view.getByLabelText("用户名") as HTMLInputElement).value).toBe("teacher1");
    expect((view.getByLabelText("密码") as HTMLInputElement).value).toBe("111111");
  });

  it("restores the demo password after a failed login attempt", () => {
    const view = render(
      <LoginForm
        selectedRole="admin"
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error={null}
      />,
    );
    fireEvent.change(view.getByLabelText("密码"), { target: { value: "wrong" } });

    view.rerender(
      <LoginForm
        selectedRole="admin"
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error="用户名或密码错误"
      />,
    );

    expect((view.getByLabelText("密码") as HTMLInputElement).value).toBe("password123");
  });

  it("keeps the same random student account and password after login failure", () => {
    const view = renderLoginForm("student");
    fireEvent.change(view.getByLabelText("密码"), { target: { value: "wrong" } });

    view.rerender(
      <LoginForm
        selectedRole="student"
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error="用户名或密码错误"
      />,
    );

    expect((view.getByLabelText("学号") as HTMLInputElement).value).toBe("20240001");
    expect((view.getByLabelText("密码") as HTMLInputElement).value).toBe("20240001");
  });

  it("replaces a manually changed unknown student with a valid random pair after failure", () => {
    const view = renderLoginForm("student");
    fireEvent.change(view.getByLabelText("学号"), { target: { value: "20999999" } });
    fireEvent.change(view.getByLabelText("密码"), { target: { value: "wrong" } });

    view.rerender(
      <LoginForm
        selectedRole="student"
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error="用户名或密码错误"
      />,
    );

    const recoveredUsername = (view.getByLabelText("学号") as HTMLInputElement).value;
    const recoveredPassword = (view.getByLabelText("密码") as HTMLInputElement).value;
    expect(demoStudents.map(({ username }) => username)).toContain(recoveredUsername);
    expect(recoveredPassword).toBe(recoveredUsername);
  });

  it("shows the demo autofill hint", () => {
    const view = renderLoginForm("student");

    expect(view.getByRole("note").textContent).toContain("演示版");
  });
});
