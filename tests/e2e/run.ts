import path from "node:path";
import { API_RUNNERS, PROFILES, SUITES, type SuiteName } from "./manifest";
import { resolveE2EBackendDir } from "./helpers/backend-dir";
import {
  assertDisposableDatabaseGuardsAgree,
  assertSafeE2EDatabaseMutation,
} from "./helpers/database-safety";
import { assertProductionPlanContractsAgree } from "./helpers/production-plan-contract-parity";
import { assertUncertaintyVocabularyMatchesBackend } from "./helpers/uncertainty-vocabulary-parity";
import { assertTrainingErrorAnchorsMatchBackend } from "./helpers/training-error-anchor-parity";
import { assertModelTeachingContractsMatchBackend } from "./helpers/model-teaching-contract-parity";
import { assertManagedStorageContractsAgree } from "./helpers/managed-storage";

const REPO_ROOT = path.resolve(import.meta.dir, "../..");
const CONFIG_DIR = path.join(import.meta.dir, "config");

function printInventory(): void {
  console.log("Profiles:");
  for (const [name, invocations] of Object.entries(PROFILES)) {
    console.log(`  ${name.padEnd(8)} ${invocations.map(({ suite }) => suite).join(", ")}`);
  }
  console.log("\nSuites:");
  for (const [name, definition] of Object.entries(SUITES)) {
    console.log(`  ${name.padEnd(24)} tests/e2e/config/${definition.config}`);
  }
  console.log("\nAdditional E2E runners:");
  for (const [name, definition] of Object.entries(API_RUNNERS)) {
    console.log(`  ${name.padEnd(24)} ${definition.command} — ${definition.description}`);
  }
}

function parseArguments(): {
  selection: string;
  dryRun: boolean;
  headed: boolean;
  grep?: string;
  list: boolean;
  skipFixtures: boolean;
} {
  const args = Bun.argv.slice(2);
  let selection = "main";
  let dryRun = false;
  let headed = false;
  let grep: string | undefined;
  let list = false;
  let skipFixtures = false;
  let hasSelection = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]!;
    if (argument === "--dry-run") {
      dryRun = true;
    } else if (argument === "--headed") {
      headed = true;
    } else if (argument === "--list") {
      list = true;
    } else if (argument === "--skip-fixtures") {
      skipFixtures = true;
    } else if (argument === "--grep") {
      grep = args[index + 1];
      if (!grep) {
        throw new Error("--grep requires a pattern");
      }
      index += 1;
    } else if (argument.startsWith("--grep=")) {
      grep = argument.slice("--grep=".length);
    } else if (argument.startsWith("-")) {
      throw new Error(`Unknown option: ${argument}`);
    } else if (!hasSelection) {
      selection = argument;
      hasSelection = true;
    } else {
      throw new Error(`Unexpected argument: ${argument}`);
    }
  }

  return { selection, dryRun, headed, grep, list, skipFixtures };
}

async function run(command: string[], dryRun: boolean): Promise<void> {
  console.log(`\n$ ${command.join(" ")}`);
  if (dryRun) {
    return;
  }

  const child = Bun.spawn(command, {
    cwd: REPO_ROOT,
    env: process.env,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  const exitCode = await child.exited;
  if (exitCode !== 0) {
    throw new Error(`Command failed with exit code ${exitCode}: ${command.join(" ")}`);
  }
}

async function main(): Promise<void> {
  const options = parseArguments();
  if (options.list) {
    printInventory();
    return;
  }

  const suiteNames = Object.keys(SUITES) as SuiteName[];
  const invocations = PROFILES[options.selection]
    ?? (suiteNames.includes(options.selection as SuiteName)
      ? [{ suite: options.selection as SuiteName }]
      : undefined);

  if (!invocations) {
    printInventory();
    throw new Error(`Unknown E2E profile or suite: ${options.selection}`);
  }

  if (!options.dryRun) {
    assertSafeE2EDatabaseMutation();
    const backendDir = resolveE2EBackendDir(REPO_ROOT);
    await assertDisposableDatabaseGuardsAgree(backendDir);
    await assertManagedStorageContractsAgree(backendDir);
    await assertProductionPlanContractsAgree(backendDir);
    await assertUncertaintyVocabularyMatchesBackend(backendDir);
    await assertTrainingErrorAnchorsMatchBackend(backendDir);
    await assertModelTeachingContractsMatchBackend(backendDir, REPO_ROOT);
  }

  const needsFixtures = invocations.some(
    ({ suite }) => SUITES[suite].requiresFixtures,
  );
  if (needsFixtures && !options.skipFixtures) {
    await run(["bun", "run", "tests/e2e/generate-fixtures.ts"], options.dryRun);
  }

  for (const invocation of invocations) {
    const definition = SUITES[invocation.suite];
    const command = [
      "bunx",
      "playwright",
      "test",
      `--config=${path.join(CONFIG_DIR, definition.config)}`,
    ];
    const grep = options.grep ?? invocation.grep;
    if (grep) {
      command.push("--grep", grep);
    }
    if (options.headed) {
      command.push("--headed");
    }
    await run(command, options.dryRun);
  }
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
