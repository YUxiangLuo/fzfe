import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
  assertDisposableDatabaseGuardsAgree,
  assertSafeE2EDatabaseMutation,
  assertSafeE2EDatabaseReset,
  assertMatchingE2EBackendRuntime,
  DISPOSABLE_DATABASE_CONTRACT,
  DISPOSABLE_DATABASE_ENVIRONMENT_CONTRACT,
} from "../../tests/e2e/helpers/database-safety";
import { resolveE2EBackendDir } from "../../tests/e2e/helpers/backend-dir";

const ROOT = path.resolve(import.meta.dir, "../..");

describe("E2E database reset safety", () => {
  test.each([...DISPOSABLE_DATABASE_CONTRACT.allowed])(
    "allows an explicitly opted-in dedicated database: %s",
    (database) => {
      expect(
        assertSafeE2EDatabaseReset({
          E2E_ALLOW_DB_RESET: "1",
          DB_DATABASE: database,
          DB_HOST: "127.0.0.1",
        }),
      ).toBe(database);
    },
  );

  test("requires explicit destructive-test opt-in", () => {
    expect(() =>
      assertSafeE2EDatabaseReset({
        DB_DATABASE: "fz_e2e_local",
        DB_HOST: "127.0.0.1",
      }),
    ).toThrow("E2E_ALLOW_DB_RESET=1");
  });

  test("uses the same guard for reset and non-reset E2E mutations", () => {
    const env = {
      E2E_ALLOW_DB_RESET: "1",
      DB_DATABASE: "fz_e2e_mutations",
      DB_HOST: "127.0.0.1",
    };
    expect(assertSafeE2EDatabaseMutation(env)).toBe("fz_e2e_mutations");
    expect(assertSafeE2EDatabaseReset(env)).toBe("fz_e2e_mutations");
  });

  test.each([...DISPOSABLE_DATABASE_CONTRACT.rejected])(
    "rejects an unsafe database name: %s",
    (database) => {
      expect(() =>
        assertSafeE2EDatabaseReset({
          E2E_ALLOW_DB_RESET: "1",
          DB_DATABASE: database,
          DB_HOST: "127.0.0.1",
        }),
      ).toThrow("unsafe DB_DATABASE");
    },
  );

  test.each([...DISPOSABLE_DATABASE_ENVIRONMENT_CONTRACT])(
    "enforces the shared host/environment contract: $name",
    ({ env, allowed }) => {
      if (allowed) {
        expect(() => assertSafeE2EDatabaseReset(env)).not.toThrow();
      } else {
        expect(() => assertSafeE2EDatabaseReset(env)).toThrow();
      }
    },
  );

  test("stays in parity with the backend name, host, and production guard", async () => {
    const backendDir = resolveE2EBackendDir(ROOT);
    await expect(assertDisposableDatabaseGuardsAgree(backendDir)).resolves.toBeUndefined();
  });

  test("accepts only the expected dedicated database on an E2E backend", () => {
    expect(() =>
      assertMatchingE2EBackendRuntime({
        data: {
          app: "fangzhen-be",
          e2eServer: true,
          database: "fz_e2e_local",
        },
      }, "fz_e2e_local"),
    ).not.toThrow();

    for (const runtime of [
      null,
      { app: "other", e2eServer: true, database: "fz_e2e_local" },
      { app: "fangzhen-be", e2eServer: false, database: "fz_e2e_local" },
      { app: "fangzhen-be", e2eServer: true, database: "fangzhen001" },
    ]) {
      expect(() =>
        assertMatchingE2EBackendRuntime(runtime, "fz_e2e_local"),
      ).toThrow();
    }
  });
});
