/**
 * Canonical definition of a disposable database. The backend keeps an
 * independent copy in `scripts/test-database-reset-guard.ts` because the two
 * repositories cannot import from each other; `assertDisposableDatabaseGuardsAgree`
 * below is run by `tests/e2e/run.ts` on every E2E invocation so the copies
 * cannot drift apart again.
 */
const SAFE_E2E_DATABASE =
  /^(?:fangzhen_e2e(?:_[a-z0-9][a-z0-9_]*)?|fz_(?:e2e|pr|test|student_dogfood)_[a-z0-9][a-z0-9_]*)$/i;

const LOCAL_DATABASE_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export const DISPOSABLE_DATABASE_NAMES = "fangzhen_e2e, fangzhen_e2e_*, fz_e2e_*, fz_pr_*, fz_test_*, fz_student_dogfood_*";

/** Shared contract both guards must agree on. */
export const DISPOSABLE_DATABASE_CONTRACT = {
  allowed: [
    "fangzhen_e2e",
    "fangzhen_e2e_quiz",
    "fangzhen_e2e_pr_42",
    "fz_e2e_local",
    "fz_pr_42",
    "fz_test_browser",
    "fz_student_dogfood_20260730",
  ],
  rejected: [
    "",
    "fangzhen",
    "fangzhen001",
    "fangzhen_dev",
    "production",
    "mysql",
    "fz_development",
    "fangzhen_e2e_",
    "fangzhen_e2ex",
    "fz_e2e",
    "fz_e2e_",
    "fz_e2e__",
    "fz_pr",
    "fz_pr_",
    "fz_test",
    "fz_test_",
    "fz_student_dogfood",
    "fz_student_dogfood_",
    "fz_pr_candidate-with-dash",
  ],
} as const;

const BASE_DISPOSABLE_ENVIRONMENT = {
  E2E_ALLOW_DB_RESET: "1",
  DB_DATABASE: "fz_e2e_contract",
  DB_HOST: "127.0.0.1",
} as const;

/** Host/environment cases used to keep both repositories' guards in parity. */
export const DISPOSABLE_DATABASE_ENVIRONMENT_CONTRACT = [
  { name: "local development", env: BASE_DISPOSABLE_ENVIRONMENT, allowed: true },
  {
    name: "missing host",
    env: { ...BASE_DISPOSABLE_ENVIRONMENT, DB_HOST: undefined },
    allowed: false,
  },
  {
    name: "remote host without override",
    env: { ...BASE_DISPOSABLE_ENVIRONMENT, DB_HOST: "db.internal" },
    allowed: false,
  },
  {
    name: "remote host with current override",
    env: {
      ...BASE_DISPOSABLE_ENVIRONMENT,
      DB_HOST: "db.internal",
      DB_RESET_ALLOW_REMOTE: "1",
    },
    allowed: true,
  },
  {
    name: "remote host with deprecated override",
    env: {
      ...BASE_DISPOSABLE_ENVIRONMENT,
      DB_HOST: "db.internal",
      DB_SETUP_ALLOW_REMOTE: "1",
    },
    allowed: true,
  },
  {
    name: "production without override",
    env: { ...BASE_DISPOSABLE_ENVIRONMENT, NODE_ENV: "production" },
    allowed: false,
  },
  {
    name: "production with current override",
    env: {
      ...BASE_DISPOSABLE_ENVIRONMENT,
      NODE_ENV: "production",
      DB_RESET_ALLOW_PROD: "1",
    },
    allowed: true,
  },
  {
    name: "production with deprecated override",
    env: {
      ...BASE_DISPOSABLE_ENVIRONMENT,
      NODE_ENV: "production",
      DB_SETUP_ALLOW_PROD: "1",
    },
    allowed: true,
  },
  {
    name: "Bun production without override",
    env: { ...BASE_DISPOSABLE_ENVIRONMENT, BUN_ENV: "PrOdUcTiOn" },
    allowed: false,
  },
  {
    name: "Bun production with current override",
    env: {
      ...BASE_DISPOSABLE_ENVIRONMENT,
      BUN_ENV: "production",
      DB_RESET_ALLOW_PROD: "1",
    },
    allowed: true,
  },
  {
    name: "remote production with only remote override",
    env: {
      ...BASE_DISPOSABLE_ENVIRONMENT,
      DB_HOST: "db.internal",
      NODE_ENV: "production",
      DB_RESET_ALLOW_REMOTE: "1",
    },
    allowed: false,
  },
  {
    name: "remote production with both current overrides",
    env: {
      ...BASE_DISPOSABLE_ENVIRONMENT,
      DB_HOST: "db.internal",
      NODE_ENV: "production",
      DB_RESET_ALLOW_REMOTE: "1",
      DB_RESET_ALLOW_PROD: "1",
    },
    allowed: true,
  },
] as const;

function hasExplicitOverride(...values: Array<string | undefined>): boolean {
  return values.some((value) => value === "1");
}

function isProductionRuntime(
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return [env.NODE_ENV, env.BUN_ENV]
    .some((value) => String(value ?? "").toLowerCase() === "production");
}

export function isDisposableE2EDatabase(database: string): boolean {
  return SAFE_E2E_DATABASE.test(database);
}

export function assertSafeE2EDatabaseMutation(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  if (env.E2E_ALLOW_DB_RESET !== "1") {
    throw new Error(
      "Refusing to reset the database. Set E2E_ALLOW_DB_RESET=1 only for a dedicated E2E database.",
    );
  }

  const database = env.DB_DATABASE?.trim();
  if (!database || !SAFE_E2E_DATABASE.test(database)) {
    throw new Error(
      `Refusing to reset unsafe DB_DATABASE=${JSON.stringify(database ?? "")}. `
      + `Allowed names: ${DISPOSABLE_DATABASE_NAMES}.`,
    );
  }

  if (
    isProductionRuntime(env)
    && !hasExplicitOverride(env.DB_RESET_ALLOW_PROD, env.DB_SETUP_ALLOW_PROD)
  ) {
    throw new Error(
      "Refusing to run E2E database mutations in production. Set DB_RESET_ALLOW_PROD=1 to override.",
    );
  }

  const databaseHost = env.DB_HOST?.trim() ?? "";
  if (!databaseHost) {
    throw new Error("DB_HOST is required for E2E database mutations.");
  }
  if (
    !LOCAL_DATABASE_HOSTS.has(databaseHost.toLowerCase())
    && !hasExplicitOverride(env.DB_RESET_ALLOW_REMOTE, env.DB_SETUP_ALLOW_REMOTE)
  ) {
    throw new Error(
      `Refusing to run E2E database mutations against remote host "${databaseHost}". `
      + "Set DB_RESET_ALLOW_REMOTE=1 to override.",
    );
  }

  return database;
}

type BackendDatabaseGuard = (
  env: Readonly<Record<string, string | undefined>>,
) => unknown;

/**
 * Fails fast when the backend guard would accept or reject a database name
 * differently from this one. Without it the two copies silently diverge, which
 * is how `fangzhen_e2e_*` and `fz_student_dogfood_*` ended up being accepted by
 * the runner but refused by the backend.
 */
export async function assertDisposableDatabaseGuardsAgree(
  backendDir: string,
): Promise<void> {
  const guardPath = `${backendDir}/scripts/test-database-reset-guard.ts`;
  let assertBackendGuard: BackendDatabaseGuard;
  try {
    ({ assertE2eDatabaseResetAllowed: assertBackendGuard } = await import(guardPath));
  } catch (error) {
    throw new Error(
      `Cannot load the backend disposable-database guard at ${guardPath}: `
      + `${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const accepts = (
    guard: BackendDatabaseGuard,
    env: Readonly<Record<string, string | undefined>>,
  ): boolean => {
    try {
      guard(env);
      return true;
    } catch {
      return false;
    }
  };

  const localEnvironment = {
    E2E_ALLOW_DB_RESET: "1",
    DB_HOST: "127.0.0.1",
  } as const;

  const disagreements = [
    ...DISPOSABLE_DATABASE_CONTRACT.allowed
      .filter((database) => !accepts(assertBackendGuard, {
        ...localEnvironment,
        DB_DATABASE: database,
      }))
      .map((database) => `${JSON.stringify(database)} is allowed here but refused by the backend`),
    ...DISPOSABLE_DATABASE_CONTRACT.rejected
      .filter((database) => accepts(assertBackendGuard, {
        ...localEnvironment,
        DB_DATABASE: database,
      }))
      .map((database) => `${JSON.stringify(database)} is refused here but allowed by the backend`),
    ...DISPOSABLE_DATABASE_ENVIRONMENT_CONTRACT.flatMap(({ name, env, allowed }) => {
      const frontendAllowed = accepts(assertSafeE2EDatabaseMutation, env);
      const backendAllowed = accepts(assertBackendGuard, env);
      const failures: string[] = [];
      if (frontendAllowed !== allowed) {
        failures.push(`${name} is ${allowed ? "required to be allowed" : "required to be refused"} here`);
      }
      if (backendAllowed !== allowed) {
        failures.push(`${name} is ${allowed ? "required to be allowed" : "required to be refused"} by the backend`);
      }
      if (frontendAllowed !== backendAllowed) {
        failures.push(`${name} is handled differently by the frontend and backend guards`);
      }
      return failures;
    }),
  ];

  if (disagreements.length > 0) {
    throw new Error(
      "Disposable-database guards disagree between the repositories. "
      + `Align ${guardPath} with tests/e2e/helpers/database-safety.ts:\n  `
      + disagreements.join("\n  "),
    );
  }
}

export const assertSafeE2EDatabaseReset = assertSafeE2EDatabaseMutation;

export function assertMatchingE2EBackendRuntime(
  payload: unknown,
  expectedDatabase: string,
): void {
  const envelope = (
    payload
    && typeof payload === "object"
    && !Array.isArray(payload)
    && "data" in payload
  )
    ? (payload as { data: unknown }).data
    : payload;
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    throw new Error("Invalid E2E backend runtime identity.");
  }

  const runtime = envelope as Record<string, unknown>;
  if (
    runtime.app !== "fangzhen-be"
    || runtime.e2eServer !== true
    || runtime.database !== expectedDatabase
  ) {
    throw new Error(
      "Refusing to use the backend because its runtime identity does not match "
      + `the dedicated E2E target (expected database ${expectedDatabase}).`,
    );
  }
}

export async function assertE2EBackendIdentity(
  origin = process.env.E2E_BACKEND_ORIGIN,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const expectedDatabase = assertSafeE2EDatabaseMutation(env);
  if (!origin) {
    throw new Error("E2E_BACKEND_ORIGIN is required to verify the backend identity.");
  }

  const response = await fetch(new URL("/api/v1/runtime-info", origin));
  if (!response.ok) {
    throw new Error(
      `Cannot verify E2E backend identity at ${origin}: HTTP ${response.status}.`,
    );
  }
  const payload = await response.json() as unknown;
  assertMatchingE2EBackendRuntime(payload, expectedDatabase);
}
