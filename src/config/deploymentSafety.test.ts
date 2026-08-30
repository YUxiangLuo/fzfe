import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { buildE2EBackendEnv } from "../../tests/e2e/helpers/e2e-env";

const ROOT = path.resolve(import.meta.dir, "../..");
const UPDATE_SCRIPT = path.resolve(ROOT, "update.sh");
const ACTIONS_SCRIPT = path.resolve(ROOT, "actions.sh");
const NGINX_CONFIG = path.resolve(ROOT, "nginx-fangzhen");

async function runBashSyntaxCheck(...files: string[]) {
  const child = Bun.spawn(["bash", "-n", ...files], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stderr, exitCode] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stderr, exitCode };
}

describe("frontend deployment safety", () => {
  test("deployment shell scripts are syntactically valid and fail closed", async () => {
    const [{ stderr, exitCode }, updateScript, actionsScript] = await Promise.all([
      runBashSyntaxCheck(UPDATE_SCRIPT, ACTIONS_SCRIPT),
      readFile(UPDATE_SCRIPT, "utf8"),
      readFile(ACTIONS_SCRIPT, "utf8"),
    ]);

    expect(exitCode).toBe(0);
    expect(stderr).toBe("");
    expect(updateScript).toContain("set -euo pipefail");
    expect(actionsScript).toContain("set -euo pipefail");
    expect(updateScript).not.toContain("git pull");
  });

  test("isolates E2E CORS from deployment environment files", () => {
    const originalCors = process.env.CORS_ALLOWED_ORIGINS;
    const originalFrontendOrigin = process.env.E2E_FRONTEND_ORIGIN;
    try {
      process.env.CORS_ALLOWED_ORIGINS = "https://production.example.test";
      delete process.env.E2E_FRONTEND_ORIGIN;
      expect(buildE2EBackendEnv().CORS_ALLOWED_ORIGINS).toBe(
        "http://frontend.e2e.test",
      );

      process.env.E2E_FRONTEND_ORIGIN = "http://127.0.0.1:55102";
      expect(buildE2EBackendEnv().CORS_ALLOWED_ORIGINS).toBe(
        "http://127.0.0.1:55102",
      );
      expect(buildE2EBackendEnv({
        CORS_ALLOWED_ORIGINS: "http://explicit.e2e.test",
      }).CORS_ALLOWED_ORIGINS).toBe("http://explicit.e2e.test");
    } finally {
      if (originalCors === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
      else process.env.CORS_ALLOWED_ORIGINS = originalCors;
      if (originalFrontendOrigin === undefined) delete process.env.E2E_FRONTEND_ORIGIN;
      else process.env.E2E_FRONTEND_ORIGIN = originalFrontendOrigin;
    }
  });

  test("prepares and verifies a detached immutable release before activation", async () => {
    const updateScript = await readFile(UPDATE_SCRIPT, "utf8");

    expect(updateScript).toContain("flock -n 9");
    expect(updateScript).toContain("git worktree add --detach");
    expect(updateScript).toContain("./scripts/run-pinned-bun.sh install --frozen-lockfile");
    expect(updateScript).toContain(
      'API_BACKEND_DIR="$backend_dir" ./scripts/run-pinned-bun.sh run api:check',
    );
    expect(updateScript).toContain(
      'TIMEOUT_BACKEND_DIR="$backend_dir" ./scripts/run-pinned-bun.sh run timeout:check',
    );
    expect(updateScript).toContain("./scripts/run-pinned-bun.sh audit");
    expect(updateScript).toContain("./scripts/run-pinned-bun.sh run test:check");
    expect(updateScript).toContain("./scripts/run-pinned-bun.sh x vite build");
    expect(updateScript).toContain("dist/release.json");
    expect(updateScript).toContain("release-assets.txt");
    expect(updateScript).toContain("find images -type f -name '*-v[0-9]*.webp'");
    expect(updateScript).toContain("images/*-v[0-9]*.webp");
    expect(updateScript).toContain("copy_manifest_assets");
    expect(updateScript).toContain("assert_backend_checkout_unchanged");
    expect(updateScript.indexOf("./scripts/run-pinned-bun.sh x vite build")).toBeLessThan(
      updateScript.indexOf("ACTIVATE FRONTEND RELEASE"),
    );
  });

  test("uses an atomic release link with nginx validation, health check, and rollback", async () => {
    const [updateScript, nginxConfig] = await Promise.all([
      readFile(UPDATE_SCRIPT, "utf8"),
      readFile(NGINX_CONFIG, "utf8"),
    ]);

    expect(nginxConfig).toContain("root /var/www/fangzhen-current;");
    expect(nginxConfig).toContain("add_header Content-Security-Policy");
    expect(nginxConfig).toContain("frame-ancestors 'none'");
    expect(nginxConfig).toContain('add_header X-Content-Type-Options "nosniff" always;');
    expect(nginxConfig).toContain("proxy_set_header X-Request-ID $request_id;");
    expect(nginxConfig).not.toContain("proxy_set_header X-Request-ID $http_x_request_id;");
    expect(nginxConfig).toContain("expires -1;");
    expect(nginxConfig).toContain("expires 1y;");
    expect(nginxConfig).toContain("gzip on;");
    expect(nginxConfig).toContain("gzip_vary on;");
    expect(nginxConfig).toContain("# timeout-contract:model-nginx-read");
    expect(nginxConfig).toContain("# timeout-contract:adf-nginx-read");
    expect(nginxConfig).toContain("text/javascript");
    expect(nginxConfig).toContain("application/javascript");
    expect(nginxConfig).toContain("image/svg+xml");
    expect(updateScript).toContain('current_link="/var/www/fangzhen-current"');
    expect(updateScript).toContain("sudo mv -Tf");
    expect(updateScript).toContain("sudo nginx -t");
    expect(updateScript).toContain('sudo systemctl reload "$service_name"');
    expect(updateScript).toContain("restore_previous_release_link");
    expect(updateScript).toContain("restore_nginx_config");
    expect(updateScript).toContain('health_url="${FZFE_HEALTH_URL:-http://127.0.0.1/release.json}"');
  });
});
