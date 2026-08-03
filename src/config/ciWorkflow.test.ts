import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const CI_WORKFLOW = path.resolve(import.meta.dir, "../../.github/workflows/ci.yml");

describe("frontend CI backend revision selection", () => {
  test("resolves the backend revision once and shares it across both browser jobs", async () => {
    const workflow = await readFile(CI_WORKFLOW, "utf8");

    expect(workflow.match(/^    needs: resolve-backend-ref$/gm)).toHaveLength(2);
    expect(
      workflow.match(/ref: \$\{\{ needs\.resolve-backend-ref\.outputs\.backend_ref \}\}/g),
    ).toHaveLength(2);
    expect(workflow).not.toContain("inputs.backend_ref || 'main'");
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
