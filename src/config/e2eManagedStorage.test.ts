import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
  databaseStorageNamespace,
  getDatabaseManagedStorageRoot,
  isDisposableStorageNamespaceEnabled,
} from "../../tests/e2e/helpers/managed-storage";

const disposableEnvironment = {
  DB_DATABASE: "fz_e2e_managed_storage",
  DB_HOST: "LOCALHOST",
  E2E_ALLOW_DB_RESET: "1",
} as const;

describe("E2E managed storage namespace", () => {
  test("normalizes host casing and the effective default MySQL port", () => {
    const expected = databaseStorageNamespace(disposableEnvironment);
    expect(databaseStorageNamespace({
      ...disposableEnvironment,
      DB_HOST: "localhost",
      DB_PORT: 3306,
    })).toBe(expected);
  });

  test("scopes only explicitly opted-in disposable databases", () => {
    const root = path.resolve("uploads/reports");
    expect(isDisposableStorageNamespaceEnabled(disposableEnvironment)).toBe(true);
    expect(getDatabaseManagedStorageRoot(root, disposableEnvironment)).toBe(
      path.join(root, ".db", databaseStorageNamespace(disposableEnvironment)),
    );

    for (const environment of [
      { ...disposableEnvironment, E2E_ALLOW_DB_RESET: undefined },
      { ...disposableEnvironment, E2E_ALLOW_DB_RESET: "0" },
      { ...disposableEnvironment, DB_DATABASE: "fangzhen" },
    ]) {
      expect(isDisposableStorageNamespaceEnabled(environment)).toBe(false);
      expect(getDatabaseManagedStorageRoot(root, environment)).toBe(root);
    }
  });

  test("changes the namespace across host, port, or database identities", () => {
    const baseline = databaseStorageNamespace(disposableEnvironment);
    expect(databaseStorageNamespace({
      ...disposableEnvironment,
      DB_HOST: "127.0.0.1",
    })).not.toBe(baseline);
    expect(databaseStorageNamespace({
      ...disposableEnvironment,
      DB_PORT: 3307,
    })).not.toBe(baseline);
    expect(databaseStorageNamespace({
      ...disposableEnvironment,
      DB_DATABASE: "fz_e2e_managed_storage_other",
    })).not.toBe(baseline);
  });
});
