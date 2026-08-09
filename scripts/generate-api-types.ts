import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const OUTPUT_PATH = path.resolve(ROOT, "src/generated/api-schema.ts");
const CHECK_FLAG = "--check";

const args = process.argv.slice(2);
if (args.some((argument) => argument !== CHECK_FLAG)) {
  throw new Error(`Unknown option. Supported options: ${CHECK_FLAG}`);
}
const checkOnly = args.includes(CHECK_FLAG);

const configuredBackendDir = (
  process.env.API_BACKEND_DIR
  ?? process.env.E2E_BACKEND_DIR
  ?? path.resolve(ROOT, "../fzbe")
).trim();
const backendDir = path.resolve(ROOT, configuredBackendDir);
const specPath = path.resolve(backendDir, "docs/openapi.yaml");

const specFile = Bun.file(specPath);
if (!await specFile.exists()) {
  throw new Error(
    `Cannot locate backend OpenAPI contract at ${specPath}. Set API_BACKEND_DIR to the fzbe checkout.`,
  );
}

const temporaryDir = await mkdtemp(path.join(os.tmpdir(), "fzfe-api-types-"));
const temporaryOutput = path.join(temporaryDir, "api-schema.ts");

try {
  const child = Bun.spawn(
    ["bunx", "openapi-typescript", specPath, "--output", temporaryOutput],
    {
      cwd: ROOT,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  const exitCode = await child.exited;
  if (exitCode !== 0) {
    throw new Error(`openapi-typescript exited with code ${exitCode}`);
  }

  const generated = await readFile(temporaryOutput, "utf8");
  if (checkOnly) {
    const committed = await readFile(OUTPUT_PATH, "utf8").catch(() => null);
    if (committed !== generated) {
      throw new Error(
        "Generated API types are stale. Run `bun run api:generate` with the matching fzbe checkout and commit src/generated/api-schema.ts.",
      );
    }
    console.log("Generated API types match the backend OpenAPI contract.");
  } else {
    await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
    await writeFile(OUTPUT_PATH, generated, "utf8");
    console.log(`Generated API types at ${OUTPUT_PATH}`);
  }
} finally {
  await rm(temporaryDir, { recursive: true, force: true });
}
