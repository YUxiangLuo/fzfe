import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const DISPOSABLE_DATABASE_PATTERN =
  /^(?:fangzhen_e2e(?:_[a-z0-9][a-z0-9_]*)?|fz_(?:e2e|pr|test|student_dogfood)_[a-z0-9][a-z0-9_]*)$/i;

export interface E2EManagedStorageEnvironment {
  readonly [key: string]: string | number | boolean | undefined;
  DB_DATABASE?: string;
  DB_HOST?: string;
  DB_PORT?: string | number;
  E2E_ALLOW_DB_RESET?: string | boolean;
}

interface NormalizedStorageIdentity {
  databaseName: string;
  databaseHost: string;
  databasePort: number;
}

function normalizedStorageIdentity(
  environment: E2EManagedStorageEnvironment,
): NormalizedStorageIdentity {
  const databaseName = environment.DB_DATABASE;
  const databaseHost = environment.DB_HOST;
  const databasePort = Number(environment.DB_PORT ?? 3306);
  if (
    !databaseName
    || !databaseHost
    || databaseName !== databaseName.trim()
    || databaseHost !== databaseHost.trim()
    || !Number.isInteger(databasePort)
    || databasePort <= 0
    || databasePort > 65535
  ) {
    throw new Error("Cannot resolve the database managed-storage identity.");
  }
  return { databaseName, databaseHost, databasePort };
}

export function databaseStorageNamespace(
  environment: E2EManagedStorageEnvironment,
): string {
  const { databaseName, databaseHost, databasePort } = normalizedStorageIdentity(environment);
  return createHash("sha256")
    .update(JSON.stringify([
      databaseHost.toLowerCase(),
      databasePort,
      databaseName,
    ]))
    .digest("hex")
    .slice(0, 16);
}

export function isDisposableStorageNamespaceEnabled(
  environment: E2EManagedStorageEnvironment,
): boolean {
  const { databaseName } = normalizedStorageIdentity(environment);
  return (
    (environment.E2E_ALLOW_DB_RESET === "1" || environment.E2E_ALLOW_DB_RESET === true)
    && DISPOSABLE_DATABASE_PATTERN.test(databaseName)
  );
}

export function getDatabaseManagedStorageRoot(
  managedRoot: string,
  environment: E2EManagedStorageEnvironment,
): string {
  const resolvedRoot = path.resolve(managedRoot);
  if (!isDisposableStorageNamespaceEnabled(environment)) return resolvedRoot;
  return path.join(resolvedRoot, ".db", databaseStorageNamespace(environment));
}

export function getE2EUploadCategoryRoot(
  backendDir: string,
  category: string,
  environment: E2EManagedStorageEnvironment = process.env,
): string {
  return getDatabaseManagedStorageRoot(
    path.resolve(backendDir, "uploads", category),
    environment,
  );
}

/** Validate the trusted workspace-to-category path before mkdir can follow it. */
export async function assertManagedStorageRootSafeForCreation(
  managedRoot: string,
  expectedWorkspaceRoot: string,
): Promise<void> {
  const resolvedManagedRoot = path.resolve(managedRoot);
  const resolvedWorkspaceRoot = path.resolve(expectedWorkspaceRoot);
  const relative = path.relative(resolvedWorkspaceRoot, resolvedManagedRoot);
  if (
    !relative
    || relative === ".."
    || relative.startsWith(`..${path.sep}`)
    || path.isAbsolute(relative)
  ) {
    throw new Error(`Refusing to create an E2E managed root outside the backend workspace: ${managedRoot}`);
  }

  const workspaceStats = await fs.lstat(resolvedWorkspaceRoot);
  if (!workspaceStats.isDirectory() || workspaceStats.isSymbolicLink()) {
    throw new Error(`Refusing a symbolic-link or non-directory backend workspace: ${resolvedWorkspaceRoot}`);
  }
  const canonicalWorkspace = await fs.realpath(resolvedWorkspaceRoot);
  let current = resolvedWorkspaceRoot;
  for (const component of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    let stats: Awaited<ReturnType<typeof fs.lstat>>;
    try {
      stats = await fs.lstat(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") break;
      throw error;
    }
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      throw new Error(`Refusing an E2E managed path containing a symbolic link: ${current}`);
    }
    const canonicalCurrent = await fs.realpath(current);
    const canonicalRelative = path.relative(canonicalWorkspace, canonicalCurrent);
    if (
      !canonicalRelative
      || canonicalRelative === ".."
      || canonicalRelative.startsWith(`..${path.sep}`)
      || path.isAbsolute(canonicalRelative)
    ) {
      throw new Error(`Refusing an E2E managed path outside the backend workspace: ${current}`);
    }
  }
}

/** Remove only the exact current DB namespace, never the shared category root. */
export async function removeCurrentDatabaseStorageNamespace(
  managedRoot: string,
  environment: E2EManagedStorageEnvironment,
  expectedWorkspaceRoot?: string,
): Promise<void> {
  if (!isDisposableStorageNamespaceEnabled(environment)) {
    throw new Error("Refusing to clean storage without disposable-database opt-in.");
  }

  const resolvedManagedRoot = path.resolve(managedRoot);
  const namespaceParent = path.join(resolvedManagedRoot, ".db");
  const namespacePath = getDatabaseManagedStorageRoot(resolvedManagedRoot, environment);

  for (const candidate of [resolvedManagedRoot, namespaceParent]) {
    let stats: Awaited<ReturnType<typeof fs.lstat>>;
    try {
      stats = await fs.lstat(candidate);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      throw new Error(`Refusing to clean a non-directory E2E namespace root: ${candidate}`);
    }
  }

  let namespaceStats: Awaited<ReturnType<typeof fs.lstat>>;
  try {
    namespaceStats = await fs.lstat(namespacePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!namespaceStats.isDirectory() || namespaceStats.isSymbolicLink()) {
    throw new Error(`Refusing to clean a non-directory E2E namespace: ${namespacePath}`);
  }

  const [canonicalManagedRoot, canonicalNamespace, canonicalWorkspaceRoot] = await Promise.all([
    fs.realpath(resolvedManagedRoot),
    fs.realpath(namespacePath),
    expectedWorkspaceRoot ? fs.realpath(expectedWorkspaceRoot) : Promise.resolve(null),
  ]);
  const relative = path.relative(canonicalManagedRoot, canonicalNamespace);
  if (
    !relative
    || relative === ".."
    || relative.startsWith(`..${path.sep}`)
    || path.isAbsolute(relative)
  ) {
    throw new Error(`Refusing to clean an E2E namespace outside its managed root: ${namespacePath}`);
  }
  if (canonicalWorkspaceRoot) {
    const workspaceRelative = path.relative(canonicalWorkspaceRoot, canonicalManagedRoot);
    if (
      !workspaceRelative
      || workspaceRelative === ".."
      || workspaceRelative.startsWith(`..${path.sep}`)
      || path.isAbsolute(workspaceRelative)
    ) {
      throw new Error(
        `Refusing to clean an E2E managed root outside the backend workspace: ${resolvedManagedRoot}`,
      );
    }
  }
  await fs.rm(namespacePath, { recursive: true, force: true });
}

type BackendManagedStorage = {
  databaseStorageNamespace: (environment: Record<string, unknown>) => string;
  getDatabaseManagedStorageRoot: (
    managedRoot: string,
    environment: Record<string, unknown>,
  ) => string;
  isDisposableStorageNamespaceEnabled: (environment: Record<string, unknown>) => boolean;
};

/** E2E startup parity guard for the deliberately independent cross-repo copy. */
export async function assertManagedStorageContractsAgree(
  backendDir: string,
): Promise<void> {
  const backendPath = `${backendDir}/src/utils/managed-storage.ts`;
  const backend = await import(backendPath) as BackendManagedStorage;
  const cases: E2EManagedStorageEnvironment[] = [
    {
      DB_DATABASE: "fz_e2e_storage",
      DB_HOST: "LOCALHOST",
      E2E_ALLOW_DB_RESET: "1",
    },
    {
      DB_DATABASE: "fz_test_storage",
      DB_HOST: "127.0.0.1",
      DB_PORT: 3307,
      E2E_ALLOW_DB_RESET: true,
    },
    {
      DB_DATABASE: "fz_e2e_storage",
      DB_HOST: "localhost",
      DB_PORT: 3306,
    },
    {
      DB_DATABASE: "fangzhen",
      DB_HOST: "localhost",
      DB_PORT: 3306,
      E2E_ALLOW_DB_RESET: "1",
    },
  ];

  const root = "/srv/fangzhen/uploads/reports";
  const disagreements = cases.flatMap((environment, index) => {
    const backendEnvironment = environment as Record<string, unknown>;
    const expected = {
      namespace: databaseStorageNamespace(environment),
      enabled: isDisposableStorageNamespaceEnabled(environment),
      root: getDatabaseManagedStorageRoot(root, environment),
    };
    const actual = {
      namespace: backend.databaseStorageNamespace(backendEnvironment),
      enabled: backend.isDisposableStorageNamespaceEnabled(backendEnvironment),
      root: backend.getDatabaseManagedStorageRoot(root, backendEnvironment),
    };
    return JSON.stringify(actual) === JSON.stringify(expected)
      ? []
      : [`case ${index + 1}: frontend=${JSON.stringify(expected)} backend=${JSON.stringify(actual)}`];
  });

  const defaultPort = databaseStorageNamespace(cases[0]!);
  const explicitDefaultPort = databaseStorageNamespace({ ...cases[0], DB_PORT: 3306 });
  const lowercaseHost = databaseStorageNamespace({ ...cases[0], DB_HOST: "localhost" });
  if (defaultPort !== explicitDefaultPort || defaultPort !== lowercaseHost) {
    disagreements.push("frontend normalization differs for default port or host casing");
  }

  if (disagreements.length > 0) {
    throw new Error(
      "Managed-storage namespace contracts disagree between repositories:\n  "
      + disagreements.join("\n  "),
    );
  }
}
