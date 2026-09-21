import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const LOCAL_CI = path.resolve(import.meta.dir, "../../scripts/ci-local.sh");

describe("frontend local CI", () => {
  test("resolves one local backend checkout for contracts and browser tests", async () => {
    const script = await readFile(LOCAL_CI, "utf8");

    expect(script).toContain('backend_dir="${E2E_BACKEND_DIR:-$project_root/../fzbe}"');
    expect(script).toContain('export E2E_BACKEND_DIR="$backend_dir"');
    expect(script).toContain('export API_BACKEND_DIR="${API_BACKEND_DIR:-$backend_dir}"');
    expect(script).toContain('export TIMEOUT_BACKEND_DIR="${TIMEOUT_BACKEND_DIR:-$backend_dir}"');
    expect(script).not.toContain("git ls-remote");
  });

  test("generates fixtures and checks both backend contracts before tests", async () => {
    const script = await readFile(LOCAL_CI, "utf8");
    const verify = script
      .split("run_verify() {", 2)[1]
      ?.split("\n}", 1)[0];

    expect(verify).toBeDefined();
    expect(verify!.indexOf('run e2e:gen')).toBeLessThan(
      verify!.indexOf('run api:check'),
    );
    expect(verify!.indexOf('run api:check')).toBeLessThan(
      verify!.indexOf('run timeout:check'),
    );
    expect(verify!.indexOf('run timeout:check')).toBeLessThan(
      verify!.indexOf('run test:check'),
    );
  });

  test("uses pinned installs and prepares browser dependencies locally", async () => {
    const script = await readFile(LOCAL_CI, "utf8");

    expect(script).toContain('bun="$project_root/scripts/run-pinned-bun.sh"');
    expect(script).toContain('"$bun" install --frozen-lockfile');
    expect(script).toContain('"$backend_dir/scripts/run-pinned-bun.sh" install --frozen-lockfile');
    expect(script).toContain('"$backend_dir/py/install.sh"');
    expect(script).toContain('"$bun" x playwright install chromium');
    expect(script).toContain("chromium.executablePath()");
  });

  test("builds and audits both production and demo login artifacts", async () => {
    const script = await readFile(LOCAL_CI, "utf8");
    const verify = script
      .split("run_verify() {", 2)[1]
      ?.split("\n}", 1)[0];

    expect(verify).toBeDefined();
    expect(verify!.indexOf('x vite build')).toBeLessThan(
      verify!.indexOf('run build:demo'),
    );
    expect(verify!.indexOf('run build:demo')).toBeLessThan(
      verify!.indexOf('run demo:artifacts:check'),
    );
    expect(verify).toContain('"$bun" audit');
  });

  test("keeps smoke and full browser profiles explicit", async () => {
    const script = await readFile(LOCAL_CI, "utf8");

    expect(script).toContain('"$bun" run test:e2e:smoke');
    expect(script).toContain('"$bun" run test:e2e:full');
    expect(script).toContain('"$bun" run test:e2e:concurrency');
    expect(script.indexOf('"$bun" run test:e2e:full')).toBeLessThan(
      script.indexOf('"$bun" run test:e2e:concurrency'),
    );
  });
});
