/**
 * Verifies that `formatTrainingErrorMessage`'s English anchors still match the
 * backend errors they were written for.
 *
 * The anchors are English fragments of Python `raise ValueError(...)` messages,
 * living in `fzfe/src/views/shiyan/pages/models/components/modelTrainingCopy.ts`
 * while the strings they match live in `fzbe/py`. Nothing links them: rewording
 * a Python message silently drops the student back to the generic
 * "模型训练失败，请检查数据窗口和参数后重试。" with no other symptom.
 *
 * Only this direction is checked. The backend raises far more errors than the
 * client maps, and that is by design — the unmapped ones are already blocked by
 * client-side input validation or fall through to the safe generic copy.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Each entry is a literal fragment of a backend message that one of the
 * anchors in `formatTrainingErrorMessage` relies on. Anchors matching client
 * or transport conditions (`Failed to fetch`, `timeout`) are excluded: no
 * backend source emits them.
 */
export const BACKEND_ERROR_ANCHORS = [
  'Training range must be at least as large as the moving average window',
  'forecast did not cover the configured evaluation range',
  'd must be >= 0',
  'max_p and max_q must be >= 0',
  'Invalid train range',
  'Training range is empty',
  'Invalid eval range',
  'Evaluation range is empty',
  'must be after training end',
  'shorter than look_back',
  'Direct LSTM requires at least 4 training windows after',
  'Selected LSTM features are too complex for the available',
  'LSTM numeric columns contain missing, non-numeric, or non-finite values',
  'LSTM target feature must be numeric',
  "feature_types values must be 'numeric' or 'categorical'",
  'exceeds the saved LSTM horizon',
] as const;

const SKIPPED_DIRECTORIES = new Set([
  'venv',
  '__pycache__',
  'trained_models',
  'guided_training',
  'production_preparation',
  '.ruff_cache',
]);

async function collectPythonSources(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const entryPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
      files.push(...await collectPythonSources(entryPath));
    } else if (entry.isFile() && entry.name.endsWith('.py')) {
      files.push(entryPath);
    }
  }
  return files;
}

export async function assertTrainingErrorAnchorsMatchBackend(
  backendDir: string,
): Promise<void> {
  const files = await collectPythonSources(path.join(backendDir, 'py'));
  if (files.length === 0) {
    throw new Error(`No backend Python sources found under ${backendDir}/py.`);
  }
  const source = (await Promise.all(files.map((file) => readFile(file, 'utf8')))).join('\n');

  const anchorFile = path.join(
    path.dirname(new URL(import.meta.url).pathname),
    '../../../src/views/shiyan/pages/models/components/modelTrainingCopy.ts',
  );
  const anchorSource = await readFile(anchorFile, 'utf8');

  const problems: string[] = [];
  for (const anchor of BACKEND_ERROR_ANCHORS) {
    if (!source.includes(anchor)) {
      problems.push(
        `"${anchor}" is matched by formatTrainingErrorMessage but no backend `
        + 'source raises it; students now get the generic training-failure copy',
      );
    }
    if (!anchorSource.includes(anchor.replace(/\\/g, ''))) {
      problems.push(
        `"${anchor}" is listed here but formatTrainingErrorMessage no longer `
        + 'matches it; drop it from this table or restore the mapping',
      );
    }
  }

  if (problems.length > 0) {
    throw new Error(
      'Training-error anchors disagree with the backend messages they map:\n  '
      + problems.join('\n  '),
    );
  }
}
