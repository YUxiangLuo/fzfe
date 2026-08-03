import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveE2EBackendDir } from "../../helpers/backend-dir";
import { assertE2EBackendIdentity } from "../../helpers/database-safety";
import { STUDENT_USERNAME } from "./constants";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FE_DIR = path.resolve(__dirname, "../../../..");
const BE_DIR = resolveE2EBackendDir(FE_DIR);

/**
 * This is deliberately a test-only database reset, not a product API. Official
 * Completed attempts are immutable in production, but each Playwright test
 * must start without attempts left by the preceding test. The disposable-DB
 * guard and runtime identity check both have to pass before this script may
 * remove the target student's rows.
 */
const RESET_STUDENT_EXPERIMENTS_SCRIPT = String.raw`
import fs from "node:fs/promises";
import path from "node:path";
import mysql from "mysql2/promise";
import { assertE2eDatabaseResetAllowed } from "./scripts/test-database-reset-guard.ts";
import { getDatabaseManagedStorageRoot } from "./src/utils/managed-storage.ts";

assertE2eDatabaseResetAllowed(process.env);

const username = process.env.E2E_TARGET_USERNAME?.trim();
if (!username) throw new Error("E2E_TARGET_USERNAME is required");

const conn = await mysql.createConnection({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD ?? "",
  database: process.env.DB_DATABASE,
  charset: "utf8mb4",
});

const reportRoot = getDatabaseManagedStorageRoot(
  path.resolve(process.cwd(), "uploads", "reports"),
  {
    DB_DATABASE: process.env.DB_DATABASE,
    DB_HOST: process.env.DB_HOST,
    ...(process.env.DB_PORT ? { DB_PORT: Number(process.env.DB_PORT) } : {}),
    E2E_ALLOW_DB_RESET: process.env.E2E_ALLOW_DB_RESET,
  },
);
const trainedModelsRoot = path.resolve(process.cwd(), "py", "trained_models");
const guidedTrainingRoot = path.resolve(process.cwd(), "py", "guided_training");
const productionPreparationRoot = path.resolve(
  process.cwd(),
  "py",
  "production_preparation",
);

const isInside = (candidate, root) => {
  const relative = path.relative(root, path.resolve(candidate));
  return relative.length > 0
    && !relative.startsWith("..")
    && !path.isAbsolute(relative);
};

const assertNoSymlinkEscape = async (candidate, root) => {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  let rootStats;
  try {
    rootStats = await fs.lstat(resolvedRoot);
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
  if (!rootStats.isDirectory() || rootStats.isSymbolicLink()) {
    throw new Error("Refusing to clean through a non-directory managed root: " + resolvedRoot);
  }

  let current = resolvedCandidate;
  while (isInside(current, resolvedRoot)) {
    try {
      const stats = await fs.lstat(current);
      if (stats.isSymbolicLink()) {
        throw new Error("Refusing to clean through a symbolic link: " + current);
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  const [canonicalRoot, canonicalParent] = await Promise.all([
    fs.realpath(resolvedRoot),
    fs.realpath(path.dirname(resolvedCandidate)).catch((error) => {
      if (error?.code === "ENOENT") return null;
      throw error;
    }),
  ]);
  if (canonicalParent && canonicalParent !== canonicalRoot && !isInside(canonicalParent, canonicalRoot)) {
    throw new Error("Refusing to clean an artifact that escapes its managed root: " + resolvedCandidate);
  }
};

const collectStudentArtifactEntries = async (root, experimentPrefixes) => {
  try {
    const entries = await fs.readdir(root);
    return entries
      .filter((entry) => experimentPrefixes.some((prefix) => entry.startsWith(prefix)))
      .map((entry) => path.resolve(root, entry));
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
};

let studentId;
let experimentIds = [];
let artifactCandidates = [];

try {
  await conn.beginTransaction();
  const [students] = await conn.query(
    "SELECT user_id FROM users WHERE username = ? LIMIT 1 FOR UPDATE",
    [username],
  );
  studentId = Number(students[0]?.user_id);
  if (!Number.isInteger(studentId) || studentId <= 0) {
    throw new Error("Cannot find E2E student " + username);
  }

  const [experiments] = await conn.query(
    "SELECT experiment_id FROM experiment_status WHERE student_id = ? ORDER BY experiment_id",
    [studentId],
  );
  experimentIds = experiments.map((row) => Number(row.experiment_id));

  if (experimentIds.length > 0) {
    const placeholders = experimentIds.map(() => "?").join(", ");
    const [reports] = await conn.query(
      "SELECT pdf_file_path FROM experiment_reports "
        + "WHERE experiment_id IN (" + placeholders + ")",
      experimentIds,
    );
    const [runs] = await conn.query(
      "SELECT artifact_path, production_artifact_path FROM model_training_runs "
        + "WHERE experiment_id IN (" + placeholders + ")",
      experimentIds,
    );
    const [guidedSessions] = await conn.query(
      "SELECT artifact_dir FROM model_guided_training_sessions "
        + "WHERE experiment_id IN (" + placeholders + ")",
      experimentIds,
    );
    const [productionSessions] = await conn.query(
      "SELECT artifact_dir FROM model_production_preparation_sessions "
        + "WHERE experiment_id IN (" + placeholders + ")",
      experimentIds,
    );

    artifactCandidates = [
      ...reports.map((row) => ({ path: row.pdf_file_path, root: reportRoot })),
      ...runs.flatMap((row) => [
        { path: row.artifact_path, root: trainedModelsRoot },
        { path: row.production_artifact_path, root: trainedModelsRoot },
      ]),
      ...guidedSessions.map((row) => ({
        path: row.artifact_dir,
        root: guidedTrainingRoot,
      })),
      ...productionSessions.map((row) => ({
        path: row.artifact_dir,
        root: productionPreparationRoot,
      })),
    ];

    // All report, grade, quiz, event, guided-session, preparation-session and
    // model-run rows are declared ON DELETE CASCADE from experiment_status.
    await conn.query("DELETE FROM experiment_status WHERE student_id = ?", [studentId]);
  }

  await conn.commit();
} catch (error) {
  await conn.rollback().catch(() => {});
  throw error;
} finally {
  await conn.end();
}

const experimentPrefixes = experimentIds.map(
  (experimentId) => "exp" + experimentId + "-student" + studentId + "-",
);
artifactCandidates.push(
  ...(await collectStudentArtifactEntries(trainedModelsRoot, experimentPrefixes))
    .map((entry) => ({ path: entry, root: trainedModelsRoot })),
  ...(await collectStudentArtifactEntries(guidedTrainingRoot, experimentPrefixes))
    .map((entry) => ({ path: entry, root: guidedTrainingRoot })),
  ...(await collectStudentArtifactEntries(productionPreparationRoot, experimentPrefixes))
    .map((entry) => ({ path: entry, root: productionPreparationRoot })),
);

const uniqueCandidates = new Map();
for (const candidate of artifactCandidates) {
  if (typeof candidate.path !== "string" || !candidate.path.trim()) continue;
  const resolvedPath = path.resolve(candidate.path);
  if (!isInside(resolvedPath, candidate.root)) {
    throw new Error("Refusing to remove E2E artifact outside managed root: " + resolvedPath);
  }
  uniqueCandidates.set(resolvedPath, candidate.root);
}

for (const artifactPath of uniqueCandidates.keys()) {
  await assertNoSymlinkEscape(artifactPath, uniqueCandidates.get(artifactPath));
  await fs.rm(artifactPath, { recursive: true, force: true });
}

console.log(JSON.stringify({
  username,
  student_id: studentId,
  deleted_experiments: experimentIds.length,
  deleted_artifacts: uniqueCandidates.size,
}));
`;

export async function resetStudentExperimentsForE2E(): Promise<void> {
  await assertE2EBackendIdentity();
  execFileSync("bun", ["-e", RESET_STUDENT_EXPERIMENTS_SCRIPT], {
    cwd: BE_DIR,
    env: {
      ...process.env,
      E2E_TARGET_USERNAME: STUDENT_USERNAME,
    },
    stdio: "pipe",
  });
}
