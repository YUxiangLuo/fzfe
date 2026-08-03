import { expect, test } from "@playwright/test";
import {
  expectGuestRedirect,
  loginAsTeacherAccount,
  logout,
  openOperationManualAndAssert,
  openSubMenuPage,
  openTopLevelPage,
  togglePortalMenuAndAssert,
} from "../helpers";

test.describe("@teacher @smoke 核心路径", () => {
  test("未登录时教师端路由会重定向到登录页", async ({ page }) => {
    await expectGuestRedirect(page, "/teacher.html#/student-management");
  });

  test("教师可以完成登录、主导航、教师专属页面和退出", async ({ page }) => {
    await loginAsTeacherAccount(page);

    await expect(page).toHaveURL(/\/teacher\.html#\/experiment-progress$/);
    await expect(page.getByRole("heading", { level: 4, name: "教师端" })).toBeVisible();
    await openOperationManualAndAssert(page, /\/operation-manuals\/teacher\.html$/, "教师端操作手册");
    await togglePortalMenuAndAssert(page, "teacher");

    await openTopLevelPage(page, "班级管理", "班级管理");
    await expect(page).toHaveURL(/\/teacher\.html#\/class-management$/);

    await openSubMenuPage(page, "账户设置", "助教管理", "助教管理");
    await expect(page).toHaveURL(/\/teacher\.html#\/account-assistant$/);

    await logout(page);
  });

  test("教师门户在窄屏下无页面级横向溢出且导航可操作", async ({ page }) => {
    await loginAsTeacherAccount(page);

    await expect(page.getByRole("heading", {
      level: 1,
      name: "面向企业的需求预测与生产计划决策虚拟仿真系统",
    })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "实验进度" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "选择学年学期" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "选择班级" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "实验详情" })).toBeVisible();

    await page.setViewportSize({ width: 320, height: 800 });
    await expect(page.getByRole("button", { name: "打开导航菜单" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }))).toEqual({ viewport: 320, document: 320, body: 320 });

    await page.getByRole("button", { name: "打开导航菜单" }).click();
    await expect(page.getByRole("heading", { level: 4, name: "教师端" })).toBeVisible();
    await page.getByRole("menuitem", { name: "班级管理" }).click();
    await expect(page).toHaveURL(/\/teacher\.html#\/class-management$/);
    await expect(page.getByRole("heading", { level: 2, name: "班级管理" })).toBeVisible();
  });
});
