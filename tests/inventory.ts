import { readdir } from "node:fs/promises";
import path from "node:path";
import { API_RUNNERS, PROFILES, SUITES } from "./e2e/manifest";

const ROOT = path.resolve(import.meta.dir, "..");
const IGNORED_DIRECTORIES = new Set([
  ".git",
  "dist",
  "node_modules",
  "playwright-report",
  "test-results",
]);

async function walk(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)) {
      continue;
    }
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walk(absolute));
    } else if (entry.isFile()) {
      files.push(path.relative(ROOT, absolute).split(path.sep).join("/"));
    }
  }
  return files;
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function printGroup(title: string, counts: Map<string, number>): number {
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  console.log(`\n${title} (${total})`);
  for (const [name, count] of [...counts].sort(([left], [right]) => left.localeCompare(right))) {
    console.log(`  ${name.padEnd(24)} ${String(count).padStart(3)}`);
  }
  return total;
}

const files = await walk(ROOT);
const unitTests = files.filter(
  (file) => file.endsWith(".test.ts") || file.endsWith(".test.tsx"),
);
const e2eTests = files.filter((file) => file.endsWith(".spec.ts"));
const playwrightConfigs = files.filter(
  (file) =>
    file.startsWith("tests/e2e/config/playwright.")
    && file.endsWith(".config.ts"),
);
const apiE2eRunners = files.filter(
  (file) => /^tests\/e2e\/api-[^/]+\/run\.ts$/.test(file),
);

const unitCounts = new Map<string, number>();
for (const file of unitTests) {
  const segments = file.split("/");
  const group = segments[1] === "views"
    ? `views/${segments[2] ?? "(root)"}`
    : segments[1] ?? "(root)";
  increment(unitCounts, group);
}

const e2eCounts = new Map<string, number>();
for (const file of e2eTests) {
  increment(e2eCounts, file.split("/")[2] ?? "(root)");
}

const apiE2eCounts = new Map<string, number>();
for (const file of apiE2eRunners) {
  increment(apiE2eCounts, file.split("/")[2] ?? "(root)");
}

const unitTotal = printGroup("Co-located Bun unit suites", unitCounts);
const e2eTotal = printGroup("Playwright E2E suites", e2eCounts);
printGroup("Playwright configuration", new Map([["config", playwrightConfigs.length]]));
const apiE2eTotal = printGroup(
  "API E2E runners",
  apiE2eCounts,
);

const unclassified = [
  ...unitTests.filter((file) => !file.startsWith("src/")),
  ...e2eTests.filter((file) => !file.startsWith("tests/e2e/")),
];
const knownUnitRoots = new Set(["components", "config", "hooks", "utils", "views"]);
for (const file of unitTests.filter((candidate) => candidate.startsWith("src/"))) {
  const root = file.split("/")[1];
  if (!root || !knownUnitRoots.has(root)) {
    unclassified.push(file);
  }
}

const actualConfigs = new Set(playwrightConfigs);
const registeredConfigs = new Set(
  Object.values(SUITES).map(
    ({ config }) => `tests/e2e/config/${config}`,
  ),
);
const actualSpecDirectories = new Set(e2eCounts.keys());
const registeredSpecDirectories = new Set(
  Object.values(SUITES).map(({ specDirectory }) => specDirectory),
);
const actualApiRunners = new Set(apiE2eRunners);
const registeredApiRunners = new Set(
  Object.values(API_RUNNERS).map(
    ({ entry }) => `tests/e2e/${entry}`,
  ),
);
const fullProfileSuites = PROFILES.full?.map(({ suite }) => suite) ?? [];
const fullProfileCounts = new Map<string, number>();
for (const suite of fullProfileSuites) {
  fullProfileCounts.set(suite, (fullProfileCounts.get(suite) ?? 0) + 1);
}
const manifestProblems = [
  ...[...actualConfigs]
    .filter((config) => !registeredConfigs.has(config))
    .map((config) => `unregistered config: ${config}`),
  ...[...registeredConfigs]
    .filter((config) => !actualConfigs.has(config))
    .map((config) => `missing config: ${config}`),
  ...[...actualSpecDirectories]
    .filter((directory) => !registeredSpecDirectories.has(directory))
    .map((directory) => `unregistered spec directory: tests/e2e/${directory}`),
  ...[...registeredSpecDirectories]
    .filter((directory) => !actualSpecDirectories.has(directory))
    .map((directory) => `missing specs: tests/e2e/${directory}`),
  ...[...actualApiRunners]
    .filter((runner) => !registeredApiRunners.has(runner))
    .map((runner) => `unregistered API E2E runner: ${runner}`),
  ...[...registeredApiRunners]
    .filter((runner) => !actualApiRunners.has(runner))
    .map((runner) => `missing API E2E runner: ${runner}`),
  ...Object.keys(SUITES)
    .filter((suite) => !fullProfileCounts.has(suite))
    .map((suite) => `full profile is missing suite: ${suite}`),
  ...[...fullProfileCounts]
    .filter(([, count]) => count > 1)
    .map(([suite, count]) => `full profile includes suite ${count} times: ${suite}`),
];

if (manifestProblems.length > 0) {
  console.error("\nE2E manifest problems:");
  for (const problem of manifestProblems) {
    console.error(`  ${problem}`);
  }
  process.exitCode = 1;
}

if (unclassified.length > 0) {
  console.error("\nUnclassified tests:");
  for (const file of [...new Set(unclassified)].sort()) {
    console.error(`  ${file}`);
  }
  process.exitCode = 1;
} else if (!process.exitCode) {
  console.log(`\nInventory OK: ${unitTotal + e2eTotal + apiE2eTotal} test files/runners are classified.`);
}
