import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  findModelTeachingContractProblems,
  MODEL_TEACHING_CONTRACTS,
  type ModelTeachingContractSources,
} from "../../tests/e2e/helpers/model-teaching-contract-parity";

const ROOT = path.resolve(import.meta.dir, "../..");
const EXPECTED_MODELS = [
  "ma",
  "es",
  "arima",
  "lstm",
  "weighted_avg",
  "boosting",
  "stacking",
] as const;

function backendFixture(): ReadonlyMap<string, string> {
  return new Map(MODEL_TEACHING_CONTRACTS.map((contract) => [
    contract.backend.file,
    contract.backend.anchors.map(({ snippet }) => snippet).join("\n"),
  ]));
}

async function currentStudentCopy(): Promise<ReadonlyMap<string, string>> {
  const files = [...new Set(MODEL_TEACHING_CONTRACTS.flatMap((contract) =>
    contract.frontend.map(({ file }) => file)
  ))];
  return new Map(await Promise.all(files.map(async (file) => [
    file,
    await readFile(path.resolve(ROOT, file), "utf8"),
  ] as const)));
}

async function validSources(): Promise<ModelTeachingContractSources> {
  return {
    backend: backendFixture(),
    frontend: await currentStudentCopy(),
  };
}

describe("model teaching contract parity guard", () => {
  test("covers the seven named models exactly once", () => {
    expect(MODEL_TEACHING_CONTRACTS.map(({ model }) => model)).toEqual([...EXPECTED_MODELS]);
    for (const contract of MODEL_TEACHING_CONTRACTS) {
      const sharedFlow = ["ma", "es", "arima", "lstm"].includes(contract.model)
        ? "src/views/shiyan/pages/models/ModelIntroductionFlow.tsx"
        : "src/views/shiyan/pages/models/EnsembleModelIntroductionFlow.tsx";
      expect(contract.backend.anchors.length).toBeGreaterThan(0);
      expect(contract.frontend.length).toBeGreaterThan(0);
      expect(contract.frontend.every(({ anchors }) => anchors.length > 0)).toBe(true);
      expect(contract.frontend.map(({ file }) => file)).toContain(sharedFlow);
    }
  });

  test("the current student introductions contain every teaching anchor", async () => {
    expect(findModelTeachingContractProblems(await validSources())).toEqual([]);
  });

  test("detects backend implementation drift", async () => {
    const sources = await validSources();
    const backend = new Map(sources.backend);
    const lstm = MODEL_TEACHING_CONTRACTS.find(({ model }) => model === "lstm")!;
    const original = backend.get(lstm.backend.file)!;
    backend.set(
      lstm.backend.file,
      original.replace('DIRECT_FORECAST_STRATEGY = "direct_multi_horizon"', "removed"),
    );

    expect(findModelTeachingContractProblems({ ...sources, backend })).toContainEqual({
      model: "lstm",
      side: "backend",
      file: lstm.backend.file,
      anchor: "direct-multi-horizon",
    });
  });

  test("detects loss of the MA versus ARIMA MA(q) explanation", async () => {
    const sources = await validSources();
    const frontend = new Map(sources.frontend);
    const ma = MODEL_TEACHING_CONTRACTS.find(({ model }) => model === "ma")!;
    const intro = ma.frontend[0]!;
    const original = frontend.get(intro.file)!;
    frontend.set(intro.file, original.replace("MA(q) 建模历史创新项", "MA(q)"));

    expect(findModelTeachingContractProblems({ ...sources, frontend })).toContainEqual({
      model: "ma",
      side: "frontend",
      file: intro.file,
      anchor: "arima-ma-is-innovation",
    });
  });

  test("detects drift in shared student-flow copy", async () => {
    const sources = await validSources();
    const frontend = new Map(sources.frontend);
    const boosting = MODEL_TEACHING_CONTRACTS.find(({ model }) => model === "boosting")!;
    const sharedFlow = boosting.frontend.find(({ file }) =>
      file.endsWith("EnsembleModelIntroductionFlow.tsx")
    )!;
    const original = frontend.get(sharedFlow.file)!;
    frontend.set(
      sharedFlow.file,
      original.replace("shrinkage 因子为 1.0", "使用动态 shrinkage"),
    );

    expect(findModelTeachingContractProblems({ ...sources, frontend })).toContainEqual({
      model: "boosting",
      side: "frontend",
      file: sharedFlow.file,
      anchor: "shared-no-post-line-search-shrinkage",
    });
  });

  test("the E2E startup runs the cross-repository guard", async () => {
    const runner = await readFile(path.resolve(ROOT, "tests/e2e/run.ts"), "utf8");
    expect(runner).toContain(
      "await assertModelTeachingContractsMatchBackend(backendDir, REPO_ROOT)",
    );
  });
});
