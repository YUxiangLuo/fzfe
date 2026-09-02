/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  DEMO_LOGIN_CREDENTIALS,
  DEMO_LOGIN_ENABLED,
  DEMO_STUDENT_CREDENTIALS,
  getDemoLoginCredential,
  isDemoLoginEnabled,
  resolveDemoLoginCredentials,
  selectDemoStudentCredential,
} from "./demoLogin";
import { GENERATED_DEMO_STUDENT_USERNAMES } from "../generated/demo-student-credentials";

const ROOT = path.resolve(import.meta.dir, "../..");

describe("demoLogin compile-time switch", () => {
  test("is disabled unless VITE_DEMO_LOGIN is explicitly truthy", () => {
    expect(isDemoLoginEnabled({})).toBe(false);
    expect(isDemoLoginEnabled({ VITE_DEMO_LOGIN: "" })).toBe(false);
    expect(isDemoLoginEnabled({ VITE_DEMO_LOGIN: "false" })).toBe(false);
    expect(isDemoLoginEnabled({ VITE_DEMO_LOGIN: "0" })).toBe(false);
    expect(isDemoLoginEnabled({ VITE_DEMO_LOGIN: "yes" })).toBe(false);
    expect(isDemoLoginEnabled({ VITE_DEMO_LOGIN: "true" })).toBe(true);
    expect(isDemoLoginEnabled({ VITE_DEMO_LOGIN: " TRUE " })).toBe(true);
    expect(isDemoLoginEnabled({ VITE_DEMO_LOGIN: "1" })).toBe(true);
  });

  test("the unit-test environment is not a demo build", () => {
    // bun test 不加载 .env.demo；若该断言失败说明测试环境被演示变量污染。
    expect(DEMO_LOGIN_ENABLED).toBe(false);
    expect(getDemoLoginCredential("student")).toBeNull();
    expect(getDemoLoginCredential("unknown-role")).toBeNull();
    expect(DEMO_STUDENT_CREDENTIALS).toEqual([]);
    // 非演示构建中模块常量只保留空占位，真实凭据仅存在于被消除的分支中。
    expect(DEMO_LOGIN_CREDENTIALS).toEqual({
      student: { username: "", password: "" },
      teacher: { username: "", password: "" },
      assistant: { username: "", password: "" },
      admin: { username: "", password: "" },
    });
  });

  test("selects across the complete generated seed student pool", () => {
    expect(GENERATED_DEMO_STUDENT_USERNAMES).toHaveLength(300);
    expect(GENERATED_DEMO_STUDENT_USERNAMES[0]).toBe("20240001");
    expect(GENERATED_DEMO_STUDENT_USERNAMES.at(-1)).toBe("20240300");

    const pool = [
      { username: "student-a", password: "student-a" },
      { username: "student-b", password: "student-b" },
      { username: "student-c", password: "student-c" },
    ];
    expect(selectDemoStudentCredential([], 0.5)).toBeNull();
    expect(selectDemoStudentCredential(pool, Number.NaN)).toEqual(pool[0]!);
    expect(selectDemoStudentCredential(pool, -1)).toEqual(pool[0]!);
    expect(selectDemoStudentCredential(pool, 0.34)).toEqual(pool[1]!);
    expect(selectDemoStudentCredential(pool, 0.99)).toEqual(pool[2]!);
    expect(selectDemoStudentCredential(pool, 1)).toEqual(pool[2]!);
  });

  test("defaults match the backend seed demo accounts for every role", async () => {
    const credentials = resolveDemoLoginCredentials({});
    expect(credentials).toEqual({
      student: { username: "20240001", password: "20240001" },
      teacher: { username: "teacher1", password: "111111" },
      assistant: { username: "assistant1", password: "111111" },
      admin: { username: "admin", password: "password123" },
    });

    const configuredBackendDir = (
      process.env.DEMO_LOGIN_BACKEND_DIR
      ?? process.env.E2E_BACKEND_DIR
      ?? path.resolve(ROOT, "../fzbe")
    ).trim();
    const seedPath = path.resolve(ROOT, configuredBackendDir, "sql/seed.sql");
    const seedSql = await readFile(seedPath, "utf8").catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Cannot read backend seed at ${seedPath}. Set DEMO_LOGIN_BACKEND_DIR to the matching fzbe checkout: ${reason}`,
      );
    });
    const backendRoles = {
      student: "Student",
      teacher: "Teacher",
      assistant: "Assistant",
      admin: "Admin",
    } as const;

    for (const [role, credential] of Object.entries(credentials)) {
      const usernameToken = `'${credential.username.replaceAll("'", "''")}'`;
      const seedRow = seedSql
        .split(/\r?\n/)
        .find((line) => line.trimStart().startsWith("(") && line.includes(usernameToken));
      if (!seedRow) {
        throw new Error(`Backend seed has no user row for demo ${role} account ${credential.username}`);
      }
      if (!seedRow.includes(`'${backendRoles[role as keyof typeof backendRoles]}'`)) {
        throw new Error(`Backend seed role does not match demo ${role} account ${credential.username}`);
      }

      const passwordHash = seedRow.match(/[$]2[aby][$][0-9]{2}[$][A-Za-z0-9./]{53}/)?.[0];
      if (!passwordHash) {
        throw new Error(`Backend seed has no bcrypt hash for demo ${role} account ${credential.username}`);
      }
      if (!await Bun.password.verify(credential.password, passwordHash)) {
        throw new Error(`Demo ${role} password does not match the backend seed for ${credential.username}`);
      }
    }
  });

  test("environment overrides win per role and blank values fall back", () => {
    const credentials = resolveDemoLoginCredentials({
      VITE_DEMO_TEACHER_USERNAME: "  demo_teacher ",
      VITE_DEMO_TEACHER_PASSWORD: "teach3r!",
      VITE_DEMO_ADMIN_USERNAME: "   ",
      VITE_DEMO_STUDENT_PASSWORD: "",
    });

    expect(credentials.teacher).toEqual({
      username: "demo_teacher",
      password: "teach3r!",
    });
    expect(credentials.admin.username).toBe("admin");
    expect(credentials.student.password).toBe("20240001");
    expect(credentials.assistant).toEqual({
      username: "assistant1",
      password: "111111",
    });
  });
});

describe("demoLogin deployment safety", () => {
  test("default build never enables demo mode; demo build is explicit", async () => {
    const packageJson = JSON.parse(
      await readFile(path.resolve(ROOT, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };

    expect(packageJson.scripts.build).toBeDefined();
    expect(packageJson.scripts.build).not.toContain("demo");
    expect(packageJson.scripts.dev).not.toContain("demo");
    expect(packageJson.scripts["build:demo"]).toContain("vite build --mode demo");
    expect(packageJson.scripts["build:demo"]).toContain("demo:students:check");
    expect(packageJson.scripts["demo:students:generate"]).toBe(
      "bun run scripts/generate-demo-student-credentials.ts",
    );
    expect(packageJson.scripts["demo:students:check"]).toBe(
      "bun run scripts/generate-demo-student-credentials.ts --check",
    );
    expect(packageJson.scripts["demo:artifacts:check"]).toBe(
      "bun run scripts/check-demo-login-artifacts.ts",
    );
  });

  test("demo mode file opts in explicitly and only overrides via env", async () => {
    const envDemo = await readFile(path.resolve(ROOT, ".env.demo"), "utf8");

    expect(envDemo).toMatch(/^VITE_DEMO_LOGIN=true$/m);
    // .env.demo 默认不设置任何真实覆盖值，凭据默认值只存在于 demoLogin.ts。
    for (const line of envDemo.split("\n")) {
      if (line.startsWith("#") || line.trim() === "") continue;
      expect(line).toBe("VITE_DEMO_LOGIN=true");
    }
  });

  test("compile-time switch stays statically foldable for dead-code elimination", async () => {
    // 打包器只能折叠直接属性访问；整体传递 import.meta.env 会让演示凭据
    // 无法被消除而进入正式产物（曾实测发生，勿回退）。
    const source = await readFile(path.resolve(ROOT, "src/config/demoLogin.ts"), "utf8");

    expect(source).toContain(
      'export const DEMO_LOGIN_ENABLED = import.meta.env.VITE_DEMO_LOGIN === "true"',
    );
    expect(source).not.toContain("= isDemoLoginEnabled(import.meta.env)");
  });

  test("demo build output is isolated from the production dist directory", async () => {
    const [viteConfig, gitignore] = await Promise.all([
      readFile(path.resolve(ROOT, "vite.config.ts"), "utf8"),
      readFile(path.resolve(ROOT, ".gitignore"), "utf8"),
    ]);

    expect(viteConfig).toContain("mode === 'demo' ? 'dist-demo' : 'dist'");
    expect(gitignore).toMatch(/^dist-demo$/m);
  });
});
