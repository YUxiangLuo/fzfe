import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PROFILES, SUITES } from "../../tests/e2e/manifest";

const ROOT = path.resolve(import.meta.dir, "../..");
const CONFIG_DIR = path.resolve(ROOT, "tests/e2e/config");

async function runE2ECommand(args: string[], env: NodeJS.ProcessEnv = process.env) {
  const child = Bun.spawn(
    ["bun", "run", "tests/e2e/run.ts", ...args],
    {
      cwd: ROOT,
      env,
      stdout: "pipe",
      stderr: "pipe",
    },
  );

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

function isolatedSafetyEnvironment(overrides: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of [
    "NODE_ENV",
    "BUN_ENV",
    "DB_RESET_ALLOW_REMOTE",
    "DB_SETUP_ALLOW_REMOTE",
    "DB_RESET_ALLOW_PROD",
    "DB_SETUP_ALLOW_PROD",
  ]) {
    delete env[key];
  }
  return { ...env, ...overrides };
}

describe("central E2E runner", () => {
  test("the full profile covers every registered browser suite exactly once", () => {
    const fullSuites = (PROFILES.full ?? []).map(({ suite }) => suite);
    expect(fullSuites).toHaveLength(Object.keys(SUITES).length);
    expect(new Set<string>(fullSuites)).toEqual(
      new Set<string>(Object.keys(SUITES)),
    );
  });

  test("all Playwright artifacts resolve from the repository root", async () => {
    for (const definition of Object.values(SUITES)) {
      const source = await readFile(
        path.resolve(CONFIG_DIR, definition.config),
        "utf8",
      );
      expect(source).toContain(
        'outputFolder: path.resolve(FE_DIR, "playwright-report/',
      );
      expect(source).toContain(
        'outputDir: path.resolve(FE_DIR, "test-results/',
      );
      const webServerSource = source.slice(source.indexOf("webServer: ["));
      const commands = [...webServerSource.matchAll(/^\s*command\s*:/gm)];
      const reuseExpressions = [
        ...webServerSource.matchAll(/^\s*reuseExistingServer\s*:\s*([^,\n]+),?\s*$/gm),
      ];
      expect(commands.length).toBeGreaterThan(0);
      expect(reuseExpressions).toHaveLength(commands.length);
      for (const match of reuseExpressions) {
        expect(match[1]?.trim()).toBe("false");
      }
    }
  });

  test("dry-run expands the full profile without starting servers", async () => {
    const result = await runE2ECommand(["full", "--dry-run"]);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout.match(/bunx playwright test/g)).toHaveLength(
      Object.keys(SUITES).length,
    );
    expect(result.stdout.match(/tests\/e2e\/generate-fixtures\.ts/g)).toHaveLength(1);
  });

  test("rejects unknown runner options", async () => {
    const result = await runE2ECommand(["--does-not-exist"]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("Unknown option");
  });

  test.each([
    {
      name: "remote database host",
      overrides: {
        E2E_ALLOW_DB_RESET: "1",
        DB_DATABASE: "fz_e2e_runner_safety",
        DB_HOST: "db.internal",
        NODE_ENV: "test",
      },
      message: "remote host",
    },
    {
      name: "production runtime",
      overrides: {
        E2E_ALLOW_DB_RESET: "1",
        DB_DATABASE: "fz_e2e_runner_safety",
        DB_HOST: "127.0.0.1",
        NODE_ENV: "production",
      },
      message: "production",
    },
    {
      name: "Bun production runtime",
      overrides: {
        E2E_ALLOW_DB_RESET: "1",
        DB_DATABASE: "fz_e2e_runner_safety",
        DB_HOST: "127.0.0.1",
        NODE_ENV: "test",
        BUN_ENV: "production",
      },
      message: "production",
    },
  ])("rejects a $name before launching fixtures or servers", async ({ overrides, message }) => {
    const result = await runE2ECommand(
      ["admin", "--skip-fixtures"],
      isolatedSafetyEnvironment(overrides),
    );
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(message);
    expect(result.stdout).not.toContain("bunx playwright test");
  });
});
