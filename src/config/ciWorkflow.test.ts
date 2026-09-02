import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const CI_WORKFLOW = path.resolve(import.meta.dir, "../../.github/workflows/ci.yml");

describe("frontend CI backend revision selection", () => {
  test("resolves the backend revision once and shares it across verification and browser jobs", async () => {
    const workflow = await readFile(CI_WORKFLOW, "utf8");

    expect(workflow.match(/^    needs: resolve-backend-ref$/gm)).toHaveLength(3);
    expect(
      workflow.match(/ref: \$\{\{ needs\.resolve-backend-ref\.outputs\.backend_ref \}\}/g),
    ).toHaveLength(3);
    expect(workflow).not.toContain("inputs.backend_ref || 'main'");
  });

  test("generates ignored E2E fixtures before clean-checkout typechecking", async () => {
    const workflow = await readFile(CI_WORKFLOW, "utf8");
    const verifyJob = workflow
      .split("\n  verify:", 2)[1]
      ?.split("\n  browser-smoke:", 1)[0];

    expect(verifyJob).toBeDefined();
    expect(verifyJob).toContain("Check out frontend");
    expect(verifyJob).toContain("path: fzfe");
    expect(verifyJob).toContain("Check out backend fixture definitions");
    expect(verifyJob).toContain("path: fzbe");
    expect(verifyJob).toContain("working-directory: fzfe");
    expect(verifyJob).toContain("E2E_BACKEND_DIR: ../fzbe");
    expect(verifyJob).toContain("run: bun run e2e:gen");
    expect(verifyJob).toContain("API_BACKEND_DIR: ../fzbe");
    expect(verifyJob).toContain("run: bun run api:check");
    expect(verifyJob).toContain("TIMEOUT_BACKEND_DIR: ../fzbe");
    expect(verifyJob).toContain("run: bun run timeout:check");
    expect(verifyJob!.indexOf("Generate E2E fixtures")).toBeLessThan(
      verifyJob!.indexOf("Validate generated API contract"),
    );
    expect(verifyJob!.indexOf("Validate generated API contract")).toBeLessThan(
      verifyJob!.indexOf("Validate generated model HTTP timeout contract"),
    );
    expect(verifyJob!.indexOf("Validate generated model HTTP timeout contract")).toBeLessThan(
      verifyJob!.indexOf("- name: Typecheck"),
    );
  });

  test("checks timeout outputs in browser jobs including scheduled full runs", async () => {
    const workflow = await readFile(CI_WORKFLOW, "utf8");
    const browserSmokeJob = workflow
      .split("\n  browser-smoke:", 2)[1]
      ?.split("\n  browser-full:", 1)[0];
    const browserFullJob = workflow.split("\n  browser-full:", 2)[1];

    for (const browserJob of [browserSmokeJob, browserFullJob]) {
      expect(browserJob).toBeDefined();
      expect(browserJob).toContain("TIMEOUT_BACKEND_DIR: ../fzbe");
      expect(browserJob).toContain("run: bun run timeout:check");
      expect(browserJob!.indexOf("Install frontend dependencies")).toBeLessThan(
        browserJob!.indexOf("Validate generated model HTTP timeout contract"),
      );
    }
    expect(browserFullJob).toContain("github.event_name == 'schedule'");
  });

  test("builds and audits both production and demo login artifacts", async () => {
    const workflow = await readFile(CI_WORKFLOW, "utf8");
    const verifyJob = workflow
      .split("\n  verify:", 2)[1]
      ?.split("\n  browser-smoke:", 1)[0];

    expect(verifyJob).toBeDefined();
    expect(verifyJob).toContain("run: bunx vite build");
    expect(verifyJob).toContain("run: bun run build:demo");
    expect(verifyJob).toContain("run: bun run demo:artifacts:check");
    expect(verifyJob!.indexOf("Build production assets")).toBeLessThan(
      verifyJob!.indexOf("Build demo assets"),
    );
    expect(verifyJob!.indexOf("Build demo assets")).toBeLessThan(
      verifyJob!.indexOf("Verify demo login artifact isolation"),
    );
  });

  test("keeps manual selection explicit and automatic selection branch-aware", async () => {
    const workflow = await readFile(CI_WORKFLOW, "utf8");

    expect(workflow).toContain(
      "REQUESTED_BACKEND_REF: ${{ inputs.backend_ref || '' }}",
    );
    expect(workflow).toContain(
      "FRONTEND_BRANCH: ${{ github.head_ref || github.ref_name }}",
    );
    expect(workflow).toContain('if [[ "$EVENT_NAME" == "workflow_dispatch" ]]');
    expect(workflow).toContain("git ls-remote --exit-code --heads");
    expect(workflow).toContain('selected_ref="main"');
    expect(workflow).toContain('selected_ref="$candidate_ref"');
  });

  test("passes GitHub values through environment variables instead of shell interpolation", async () => {
    const workflow = await readFile(CI_WORKFLOW, "utf8");
    const resolverScript = workflow
      .split("        run: |", 2)[1]
      ?.split("\n\n  verify:", 1)[0];

    expect(resolverScript).toBeDefined();
    expect(resolverScript).not.toContain("${{");
    expect(resolverScript).toContain('"refs/heads/${candidate_ref}"');
    expect(resolverScript).toContain("git check-ref-format");
  });
});
