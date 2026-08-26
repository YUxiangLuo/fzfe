const DEFAULT_E2E_CORS_ORIGIN = "http://frontend.e2e.test";

export function resolveE2ECorsOrigin(
  environment: NodeJS.ProcessEnv = process.env,
): string {
  return environment.E2E_FRONTEND_ORIGIN?.trim() || DEFAULT_E2E_CORS_ORIGIN;
}

const DEFAULT_AUTH_RATE_LIMIT_ENV = {
  AUTH_LOGIN_RATE_LIMIT_MAX_PER_ACCOUNT: "1000",
  AUTH_LOGIN_RATE_LIMIT_MAX_PER_IP: "5000",
  AUTH_REGISTER_RATE_LIMIT_MAX_PER_ACCOUNT: "1000",
  AUTH_REGISTER_RATE_LIMIT_MAX_PER_IP: "5000",
} as const;

export function buildE2EBackendEnv(
  overrides: NodeJS.ProcessEnv = {},
): Record<string, string> {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  const merged = {
    ...inherited,
    // E2E must not inherit a production/development CORS allowlist from the
    // backend .env that Bun automatically loads in the child process.
    CORS_ALLOWED_ORIGINS: resolveE2ECorsOrigin(),
    AUTH_LOGIN_RATE_LIMIT_MAX_PER_ACCOUNT:
      process.env.AUTH_LOGIN_RATE_LIMIT_MAX_PER_ACCOUNT
      ?? DEFAULT_AUTH_RATE_LIMIT_ENV.AUTH_LOGIN_RATE_LIMIT_MAX_PER_ACCOUNT,
    AUTH_LOGIN_RATE_LIMIT_MAX_PER_IP:
      process.env.AUTH_LOGIN_RATE_LIMIT_MAX_PER_IP
      ?? DEFAULT_AUTH_RATE_LIMIT_ENV.AUTH_LOGIN_RATE_LIMIT_MAX_PER_IP,
    AUTH_REGISTER_RATE_LIMIT_MAX_PER_ACCOUNT:
      process.env.AUTH_REGISTER_RATE_LIMIT_MAX_PER_ACCOUNT
      ?? DEFAULT_AUTH_RATE_LIMIT_ENV.AUTH_REGISTER_RATE_LIMIT_MAX_PER_ACCOUNT,
    AUTH_REGISTER_RATE_LIMIT_MAX_PER_IP:
      process.env.AUTH_REGISTER_RATE_LIMIT_MAX_PER_IP
      ?? DEFAULT_AUTH_RATE_LIMIT_ENV.AUTH_REGISTER_RATE_LIMIT_MAX_PER_IP,
    ...overrides,
  };
  return Object.fromEntries(
    Object.entries(merged).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
}
