/// <reference types="bun-types" />

import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { assertUncertaintyVocabularyMatchesBackend } from "../../../../tests/e2e/helpers/uncertainty-vocabulary-parity";
import { CALIBRATION_SOURCE_LABELS } from "./uncertaintyVocabulary";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("uncertainty vocabulary backend parity", () => {
  test("recognizes provenance emitted by TypeScript result normalization", async () => {
    const backendDir = await mkdtemp(path.join(tmpdir(), "fz-vocabulary-"));
    temporaryDirectories.push(backendDir);

    const pythonDir = path.join(backendDir, "py/src");
    const typescriptDir = path.join(backendDir, "src/modules/models");
    await Promise.all([
      mkdir(pythonDir, { recursive: true }),
      mkdir(typescriptDir, { recursive: true }),
    ]);

    const typescriptOnlyValue = "outer_evaluation_rmse_floor";
    const pythonValues = Object.keys(CALIBRATION_SOURCE_LABELS)
      .filter((value) => value !== typescriptOnlyValue);
    await writeFile(
      path.join(pythonDir, "provenance.py"),
      `KNOWN_PROVENANCE_VALUES = ${JSON.stringify(pythonValues)}\n`,
    );

    await expect(
      assertUncertaintyVocabularyMatchesBackend(backendDir),
    ).rejects.toThrow(`"${typescriptOnlyValue}" is translated but no backend source emits it`);

    await writeFile(
      path.join(typescriptDir, "model-results.ts"),
      `export const point = { calibration_source: "${typescriptOnlyValue}" };\n`,
    );

    await expect(
      assertUncertaintyVocabularyMatchesBackend(backendDir),
    ).resolves.toBeUndefined();
  });
});
