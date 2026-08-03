import { expect, test, type Browser } from "@playwright/test";
import {
  buildCsv,
  cancelModal,
  getStoredToken,
  getVisibleModal,
  loginAsAdminAccount,
  makePhone,
  openTopLevelPage,
  unwrapDataEnvelope,
} from "../helpers";

const BACKEND_PORT = process.env.E2E_BACKEND_PORT ?? "54101";
const BACKEND_ORIGIN = process.env.E2E_BACKEND_ORIGIN ?? `http://127.0.0.1:${BACKEND_PORT}`;
const FRONTEND_PORT = process.env.E2E_FRONTEND_PORT ?? "55101";
const FRONTEND_ORIGIN = process.env.E2E_FRONTEND_ORIGIN ?? `http://127.0.0.1:${FRONTEND_PORT}`;

function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}` };
}

async function loginCreatedPortalUser(
  browser: Browser,
  input: { role: "教师" | "助教"; username: string; password: string },
) {
  const context = await browser.newContext({ baseURL: FRONTEND_ORIGIN });
  try {
    const page = await context.newPage();
    await page.goto("/login.html");
    await page.getByRole("button", { name: new RegExp(`^${input.role}`) }).click();
    await page.locator("#login-username").fill(input.username);
    await page.locator("#login-password").fill(input.password);
    await page.getByRole("button", { name: /登录系统|登录/ }).click();
    await expect(page).toHaveURL(/\/teacher\.html#\/experiment-progress$/);
    await expect(page.getByRole("heading", { level: 4, name: `${input.role}端` })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "实验进度" })).toBeVisible();
  } finally {
    await context.close();
  }
}

test.describe("@admin @deep-dogfood 管理员深度边界", () => {
  test("主按钮 hover 状态保持 WCAG AA 对比度", async ({ page }) => {
    await loginAsAdminAccount(page);
    await openTopLevelPage(page, "学年学期管理", "学年学期管理");

    const addTermButton = page.getByRole("button", { name: "新增学期" });
    await addTermButton.hover();
    await page.waitForTimeout(250);
    const contrastRatio = await addTermButton.evaluate((element) => {
      const parseRgb = (value: string) => value.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(Number) ?? [];
      const luminance = (rgb: number[]) => {
        const channels = rgb.map((value) => {
          const normalized = value / 255;
          return normalized <= 0.04045
            ? normalized / 12.92
            : ((normalized + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
      };
      const style = getComputedStyle(element);
      const foreground = luminance(parseRgb(style.color));
      const background = luminance(parseRgb(style.backgroundColor));
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    });

    expect(contrastRatio).toBeGreaterThanOrEqual(4.5);
  });

  test("移动端导航不挤压内容，并管理焦点、Esc 和页面宽度", async ({ page }) => {
    await loginAsAdminAccount(page);
    await page.setViewportSize({ width: 375, height: 667 });

    const menuToggle = page.getByRole("button", { name: "展开导航菜单" });
    await expect(menuToggle).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

    await menuToggle.click();
    const closeButton = page.getByRole("button", { name: "关闭导航菜单" });
    await expect(closeButton).toBeFocused();
    await expect.poll(() => page.locator("main").evaluate((element) => (element.parentElement as HTMLElement).inert)).toBe(true);

    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.querySelector("aside")?.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(menuToggle).toBeFocused();

    await menuToggle.click();
    await expect(closeButton).toBeFocused();
    await page.setViewportSize({ width: 1200, height: 800 });
    const desktopMenuToggle = page.getByRole("button", { name: "收起导航菜单" });
    await expect(desktopMenuToggle).toBeFocused();

    await page.setViewportSize({ width: 375, height: 667 });
    const restoredMobileToggle = page.getByRole("button", { name: "展开导航菜单" });
    await expect(restoredMobileToggle).toBeFocused();

    await restoredMobileToggle.click();
    await page.getByRole("menuitem", { name: "用户管理" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "用户列表" })).toBeVisible();
    await expect(menuToggle).toBeFocused();
    const widths = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      main: document.querySelector("main")?.getBoundingClientRect().width ?? 0,
    }));
    expect(widths.document).toBeLessThanOrEqual(widths.viewport);
    expect(widths.body).toBeLessThanOrEqual(widths.viewport);
    expect(widths.main).toBeGreaterThan(300);
  });

  test("连续打开教师与助教表单时标签有效且输入框 ID 唯一", async ({ page }) => {
    await loginAsAdminAccount(page);
    await openTopLevelPage(page, "用户管理", "用户列表");

    await page.locator("button").filter({ hasText: /^添加教师$/ }).click();
    const teacherModal = await getVisibleModal(page, "添加教师");
    await expect(teacherModal.getByRole("textbox", { name: "用户名" })).toBeVisible();
    await expect(teacherModal.getByLabel("密码", { exact: true })).toBeVisible();
    await cancelModal(teacherModal);

    await page.locator("button").filter({ hasText: /^添加助教$/ }).click();
    const assistantModal = await getVisibleModal(page, "添加助教");
    await expect(assistantModal.getByRole("textbox", { name: "用户名" })).toBeVisible();
    await expect(assistantModal.getByLabel("密码", { exact: true })).toBeVisible();

    const visibleAssistantIds = await assistantModal.locator("input[id]").evaluateAll((inputs) =>
      inputs.map((input) => input.id),
    );
    expect(visibleAssistantIds).toEqual([
      "addAssistant_username",
      "addAssistant_full_name",
      "addAssistant_email",
      "addAssistant_phone",
      "addAssistant_password",
    ]);

    const duplicateInputIds = await page.locator("input[id]").evaluateAll((inputs) => {
      const counts = new Map<string, number>();
      for (const input of inputs) counts.set(input.id, (counts.get(input.id) ?? 0) + 1);
      return [...counts.entries()].filter(([, count]) => count > 1).map(([id]) => id);
    });
    expect(duplicateInputIds).toEqual([]);
    await cancelModal(assistantModal);
  });

  test("单个新增与批量导入竞争同一手机号时只创建一人并返回 409", async ({ page }) => {
    await loginAsAdminAccount(page);
    const token = await getStoredToken(page);
    const phone = makePhone(710);
    const username = `race_${Date.now().toString().slice(-8)}`;
    const headers = authHeaders(token);

    try {
      const [batchResponse, singleResponse] = await Promise.all([
        page.request.post(`${BACKEND_ORIGIN}/api/v1/users/teachers/batch`, {
          headers,
          multipart: {
            file: {
              name: "teacher-race.csv",
              mimeType: "text/csv",
              buffer: buildCsv([["姓名", "手机号"], ["并发批量教师", phone]]),
            },
            password: "RacePass!234",
          },
        }),
        page.request.post(`${BACKEND_ORIGIN}/api/v1/users/teachers`, {
          headers: { ...headers, "Content-Type": "application/json" },
          data: {
            username,
            full_name: "并发单个教师",
            email: `${username}@e2e.test`,
            phone,
            password: "RacePass!234",
          },
        }),
      ]);

      expect([batchResponse.status(), singleResponse.status()].sort((a, b) => a - b)).toEqual([201, 409]);
      const conflictResponse = batchResponse.status() === 409 ? batchResponse : singleResponse;
      expect((await conflictResponse.json()).error).toMatch(/已存在|批量创建已取消/);

      const searchResponse = await page.request.get(
        `${BACKEND_ORIGIN}/api/v1/users/search?q=${encodeURIComponent(phone)}&page=1&limit=10`,
        { headers },
      );
      expect(searchResponse.ok()).toBe(true);
      const searchPayload = await searchResponse.json() as { data: Array<{ user_id: number }> };
      expect(searchPayload.data).toHaveLength(1);
    } finally {
      const cleanupResponse = await page.request.get(
        `${BACKEND_ORIGIN}/api/v1/users/search?q=${encodeURIComponent(phone)}&page=1&limit=10`,
        { headers },
      );
      if (cleanupResponse.ok()) {
        const cleanupPayload = await cleanupResponse.json() as { data: Array<{ user_id: number }> };
        await Promise.all(cleanupPayload.data.map((user) => page.request.delete(
          `${BACKEND_ORIGIN}/api/v1/users/${user.user_id}`,
          { headers },
        )));
      }
    }
  });

  test("用户名搜索将下划线按字面量处理且分页总数与结果一致", async ({ page }) => {
    await loginAsAdminAccount(page);
    const token = await getStoredToken(page);
    const headers = { ...authHeaders(token), "Content-Type": "application/json" };
    const suffix = Date.now().toString().slice(-8);
    const exactUsername = `wild_${suffix}`;
    const decoyUsername = `wildX${suffix}`;
    const createdUserIds: number[] = [];

    try {
      for (const [index, username] of [exactUsername, decoyUsername].entries()) {
        const response = await page.request.post(`${BACKEND_ORIGIN}/api/v1/users/teachers`, {
          headers,
          data: {
            username,
            full_name: `字面量搜索教师${index + 1}`,
            email: `${username}@e2e.test`,
            phone: makePhone(730 + index),
            password: "Literal!234",
          },
        });
        expect(response.status()).toBe(201);
        createdUserIds.push(
          unwrapDataEnvelope<{ user_id: number }>(await response.json()).user_id,
        );
      }

      const response = await page.request.get(
        `${BACKEND_ORIGIN}/api/v1/users/search?q=${encodeURIComponent(exactUsername)}&page=1&limit=1`,
        { headers },
      );
      expect(response.ok()).toBe(true);
      const payload = await response.json() as {
        data: Array<{ username: string }>;
        pagination: { currentPage: number; totalItems: number; totalPages: number };
        searchMethod: string;
      };

      expect(payload.searchMethod).toBe("fulltext");
      expect(payload.data.map(({ username }) => username)).toEqual([exactUsername]);
      expect(payload.pagination).toEqual(expect.objectContaining({
        currentPage: 1,
        totalItems: 1,
        totalPages: 1,
      }));

      const literalPercentResponse = await page.request.get(
        `${BACKEND_ORIGIN}/api/v1/users/search?q=${encodeURIComponent("%")}&page=1&limit=1`,
        { headers },
      );
      expect(literalPercentResponse.ok()).toBe(true);
      const literalPercentPayload = await literalPercentResponse.json() as {
        data: Array<{ username: string }>;
        pagination: { totalItems: number; totalPages: number };
        searchMethod: string;
      };
      expect(literalPercentPayload).toMatchObject({
        data: [],
        pagination: { totalItems: 0, totalPages: 0 },
        searchMethod: "like",
      });

      await openTopLevelPage(page, "用户管理", "用户列表");
      const searchInput = page.getByRole("searchbox", { name: "输入关键字搜索" });
      await searchInput.fill(exactUsername);
      await Promise.all([
        page.waitForResponse((candidate) =>
          candidate.ok()
          && candidate.url().includes("/api/v1/users/search")
          && candidate.url().includes(`q=${encodeURIComponent(exactUsername)}`)
        ),
        searchInput.press("Enter"),
      ]);
      await expect(page.getByRole("row").filter({ hasText: exactUsername })).toHaveCount(1);
      await expect(page.getByRole("row").filter({ hasText: decoyUsername })).toHaveCount(0);
    } finally {
      await Promise.all(createdUserIds.map((userId) => page.request.delete(
        `${BACKEND_ORIGIN}/api/v1/users/${userId}`,
        { headers },
      )));
    }
  });

  test("管理员创建的教师和助教可登录正确门户", async ({ page, browser }) => {
    await loginAsAdminAccount(page);
    const token = await getStoredToken(page);
    const headers = { ...authHeaders(token), "Content-Type": "application/json" };
    const suffix = Date.now().toString().slice(-8);
    const password = "PortalLink!234";
    const teacher = { username: `linkt${suffix}`, phone: makePhone(720), userId: 0 };
    const assistant = { username: `linka${suffix}`, phone: makePhone(721), userId: 0 };

    try {
      const teacherResponse = await page.request.post(`${BACKEND_ORIGIN}/api/v1/users/teachers`, {
        headers,
        data: {
          username: teacher.username,
          full_name: "联动登录教师",
          email: `${teacher.username}@e2e.test`,
          phone: teacher.phone,
          password,
        },
      });
      expect(teacherResponse.status()).toBe(201);
      teacher.userId = unwrapDataEnvelope<{ user_id: number }>(await teacherResponse.json()).user_id;
      expect(teacher.userId).toBeGreaterThan(0);

      const assistantResponse = await page.request.post(`${BACKEND_ORIGIN}/api/v1/users/assistants`, {
        headers,
        data: {
          username: assistant.username,
          full_name: "联动登录助教",
          email: `${assistant.username}@e2e.test`,
          phone: assistant.phone,
          password,
        },
      });
      expect(assistantResponse.status()).toBe(201);
      assistant.userId = unwrapDataEnvelope<{ user_id: number }>(await assistantResponse.json()).user_id;
      expect(assistant.userId).toBeGreaterThan(0);

      await loginCreatedPortalUser(browser, { role: "教师", username: teacher.username, password });
      await loginCreatedPortalUser(browser, { role: "助教", username: assistant.username, password });
    } finally {
      const cleanupResponses = await Promise.all([teacher.userId, assistant.userId]
        .filter((userId) => userId > 0)
        .map((userId) => page.request.delete(`${BACKEND_ORIGIN}/api/v1/users/${userId}`, {
          headers: authHeaders(token),
        })));
      for (const response of cleanupResponses) {
        expect(response.ok(), `清理联动登录账号失败: HTTP ${response.status()}`).toBe(true);
      }
    }
  });
});
