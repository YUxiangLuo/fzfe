import { expect, test } from "@playwright/test";
import {
  expectGuestRedirect,
  loginAsAssistantAccount,
  logout,
  openOperationManualAndAssert,
  openTopLevelPage,
  togglePortalMenuAndAssert,
} from "../helpers";

test.describe("@assistant @smoke 核心路径", () => {
  test("未登录时助教端路由会重定向到登录页", async ({ page }) => {
    await expectGuestRedirect(page, "/teacher.html#/assessment-grades");
  });

  test("助教可以完成登录、受限跳转和退出", async ({ page }) => {
    await loginAsAssistantAccount(page);

    await expect(page).toHaveURL(/\/teacher\.html#\/experiment-progress$/);
    await expect(page).toHaveTitle("面向企业的需求预测与生产计划决策虚拟仿真系统--助教端");
    await expect(page.getByRole("heading", { level: 4, name: "助教端" })).toBeVisible();
    await openOperationManualAndAssert(page, /\/operation-manuals\/assistant\.html$/, "助教端操作手册");
    await expect(page.getByRole("menuitem", { name: "助教管理" })).toHaveCount(0);
    await togglePortalMenuAndAssert(page, "assistant");

    await page.goto("/teacher.html#/account-assistant");
    await expect(page).toHaveURL(/\/teacher\.html#\/account-personal$/);
    await expect(page.getByRole("heading", { level: 2, name: "个人信息管理" })).toBeVisible();

    await openTopLevelPage(page, "班级管理", "班级管理");
    await expect(page).toHaveURL(/\/teacher\.html#\/class-management$/);

    await logout(page);
  });

  test("助教门户在窄屏下保持数据区可读并使用抽屉导航", async ({ page }) => {
    await loginAsAssistantAccount(page);

    await expect(page.getByRole("heading", {
      level: 1,
      name: "面向企业的需求预测与生产计划决策虚拟仿真系统",
    })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "实验进度" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "选择学年学期" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "选择班级" })).toBeVisible();

    await page.setViewportSize({ width: 320, height: 800 });
    await expect(page.getByRole("button", { name: "打开导航菜单" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }))).toEqual({ viewport: 320, document: 320, body: 320 });

    await page.getByRole("button", { name: "打开导航菜单" }).click();
    await expect(page.getByRole("heading", { level: 4, name: "助教端" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "助教管理" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "学生管理" }).click();
    await expect(page).toHaveURL(/\/teacher\.html#\/student-management$/);
    await expect(page.getByRole("heading", { level: 2, name: "学生管理" })).toBeVisible();
  });
});
