/**
 * Reconciles the client's uncertainty-provenance labels against the backend
 * that emits them.
 *
 * The identifiers live as string literals in the backend's Python model layer
 * and TypeScript result-normalization layer, and are translated by
 * `src/views/shiyan/utils/uncertaintyVocabulary.ts`. Nothing connects the two,
 * so the table accumulated `level1_holdout` — a value the
 * backend stopped emitting when Stacking moved to rolling-origin OOF — and one
 * round of copy work was spent improving a translation no student could ever
 * see. The reverse gap is worse: a value the backend adds without a label
 * renders as "未识别的校准来源".
 *
 * Both directions are checked. Direction A (dead entries) is exact: a label key
 * must appear somewhere in the backend source. Direction B (missing labels)
 * scrapes assignments, so it is best-effort by construction — a literal the
 * scraper misses is simply not reported, never a false failure.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/** Fields carrying this vocabulary from the model layer to the client. */
const PROVENANCE_FIELDS = [
  'calibration_source',
  'bias_diagnostic_source',
  'calibration_invalidation_reason',
] as const;

/** How far after a field name a literal still counts as its value. */
const ASSIGNMENT_WINDOW = 240;

const BACKEND_SOURCE_ROOTS = [
  { relativePath: 'py/src', extension: '.py' },
  { relativePath: 'py', extension: '.py' },
  { relativePath: 'src/modules/models', extension: '.ts' },
] as const;
const SKIPPED_DIRECTORIES = new Set([
  'venv',
  '__pycache__',
  'test',
  'deep_tests',
  'trained_models',
  'guided_training',
  'production_preparation',
  '.ruff_cache',
]);

async function collectBackendSources(
  root: string,
  extension: string,
): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const entryPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
      files.push(...await collectBackendSources(entryPath, extension));
    } else if (entry.isFile() && entry.name.endsWith(extension)) {
      files.push(entryPath);
    }
  }
  return files;
}

async function readBackendSource(backendDir: string): Promise<string> {
  const files = new Set<string>();
  for (const sourceRoot of BACKEND_SOURCE_ROOTS) {
    const root = path.join(backendDir, sourceRoot.relativePath);
    for (const file of await collectBackendSources(root, sourceRoot.extension)) {
      files.add(file);
    }
  }
  if (files.size === 0) {
    throw new Error(`No backend model sources found under ${backendDir}.`);
  }
  const contents = await Promise.all(
    [...files].map((file) => readFile(file, 'utf8')),
  );
  return contents.join('\n');
}

/** Literals assigned to one of the provenance fields, best-effort. */
export function scrapeEmittedProvenanceValues(source: string): Set<string> {
  const emitted = new Set<string>();
  for (const field of PROVENANCE_FIELDS) {
    const fieldPattern = new RegExp(field, 'g');
    for (const occurrence of source.matchAll(fieldPattern)) {
      // matchAll always populates `index`; TypeScript still types it optional.
      const start = occurrence.index ?? 0;
      const window = source.slice(start, start + ASSIGNMENT_WINDOW);
      // Stop at the next statement that clearly starts something else, so a
      // nearby unrelated literal is not attributed to this field.
      const scope = window.split(/\n\s*(?:def |class |return |print\()/)[0]!;
      for (const [, literal] of scope.matchAll(/["']([a-z][a-z0-9_]{5,})["']/g)) {
        if (!literal) continue;
        if ((PROVENANCE_FIELDS as readonly string[]).includes(literal)) continue;
        emitted.add(literal);
      }
    }
  }
  return emitted;
}

export async function assertUncertaintyVocabularyMatchesBackend(
  backendDir: string,
): Promise<void> {
  const { CALIBRATION_SOURCE_LABELS } =
    await import('../../../src/views/shiyan/utils/uncertaintyVocabulary');
  const source = await readBackendSource(backendDir);
  const labelKeys = Object.keys(CALIBRATION_SOURCE_LABELS);

  // Direction A — a label the backend never emits is dead weight, and hides
  // the fact that whatever replaced it may have no label at all.
  const deadLabels = labelKeys.filter(
    (key) => !new RegExp(`["']${key}["']`).test(source),
  );

  // Direction B — a value with no label renders as "未识别的校准来源".
  const emitted = scrapeEmittedProvenanceValues(source);
  const unlabelled = [...emitted]
    .filter((value) => !(value in CALIBRATION_SOURCE_LABELS))
    // The scraper cannot tell a provenance value from a neighbouring literal,
    // so only report ones that look like this vocabulary.
    .filter((value) => /^(?:unavailable_|training_|internal_|post_selection_|outer_)/.test(value));

  const problems = [
    ...deadLabels.map((key) =>
      `"${key}" is translated but no backend source emits it`),
    ...unlabelled.map((value) =>
      `"${value}" is emitted by the backend but has no label`),
  ];

  if (problems.length > 0) {
    throw new Error(
      'Uncertainty provenance vocabulary disagrees with the backend. Align '
      + 'src/views/shiyan/utils/uncertaintyVocabulary.ts with the model layer:\n  '
      + problems.join('\n  '),
    );
  }
}
