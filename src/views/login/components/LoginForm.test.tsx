/// <reference types="bun-types" />
/// <reference lib="dom" />

import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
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

describe("LoginForm", () => {
  it("shows the register prompt for students", () => {
    const view = renderLoginForm("student");

    expect(view.getByRole("button", { name: "还没有账号？立即注册" })).not.toBeNull();
  });

  it.each([
    ["teacher"],
    ["assistant"],
    ["admin"],
  ])("hides the register prompt for %s login", (role) => {
    const view = renderLoginForm(role);

    expect(view.queryByRole("button", { name: "还没有账号？立即注册" })).toBeNull();
  });

  it("starts with empty fields and no demo hint in default builds", () => {
    const view = renderLoginForm("student");

    expect((view.getByLabelText("学号") as HTMLInputElement).value).toBe("");
    expect((view.getByLabelText("密码") as HTMLInputElement).value).toBe("");
    expect(view.queryByRole("note")).toBeNull();
  });

  it("clears the fields when the role changes", () => {
    const view = renderLoginForm("student");
    fireEvent.change(view.getByLabelText("学号"), { target: { value: "20240001" } });
    fireEvent.change(view.getByLabelText("密码"), { target: { value: "secret" } });

    view.rerender(
      <LoginForm
        selectedRole="teacher"
        onSubmit={mock(async () => {})}
        onSwitchToRegister={mock(() => {})}
        isLoading={false}
        error={null}
      />,
    );

    expect((view.getByLabelText("用户名") as HTMLInputElement).value).toBe("");
    expect((view.getByLabelText("密码") as HTMLInputElement).value).toBe("");
  });
});
