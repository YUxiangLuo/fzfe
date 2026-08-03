import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveE2EBackendDir } from "./backend-dir";
import { assertSafeE2EDatabaseMutation } from "./database-safety";

export interface E2EDatabaseStatement {
  sql: string;
  params?: unknown[];
}

const RESULT_MARKER = "__FZ_E2E_DATABASE_RESULT__";
const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(CURRENT_DIR, "../../..");
const BACKEND_DIR = resolveE2EBackendDir(FRONTEND_DIR);

const DATABASE_RUNNER = `
import mysql from "mysql2/promise";

const statements = JSON.parse(process.env.FZ_E2E_DATABASE_STATEMENTS ?? "[]");
const connection = await mysql.createConnection({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? "3306"),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  charset: "utf8mb4",
});

const results = [];
try {
  for (const statement of statements) {
    const [result] = await connection.query(statement.sql, statement.params ?? []);
    results.push(result);
  }
} finally {
  await connection.end();
}

const payload = ${JSON.stringify(RESULT_MARKER)} + JSON.stringify(results) + "\\n";
await new Promise((resolve, reject) => {
  process.stdout.write(payload, (error) => error ? reject(error) : resolve());
});
process.exit(0);
`;

/**
 * Run database statements in the disposable E2E database and return each raw
 * mysql2 result. Keeping this oracle outside the HTTP layer prevents an API and
 * its UI/export consumer from agreeing on the same wrong value.
 */
export function runE2EDatabaseStatements<T extends unknown[] = unknown[]>(
  statements: E2EDatabaseStatement[],
): T {
  assertSafeE2EDatabaseMutation();

  const output = execFileSync("bun", ["-e", DATABASE_RUNNER], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      FZ_E2E_DATABASE_STATEMENTS: JSON.stringify(statements),
    },
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  const markerIndex = output.lastIndexOf(RESULT_MARKER);
  if (markerIndex < 0) {
    throw new Error(`Database oracle did not return its result marker: ${output}`);
  }

  return JSON.parse(output.slice(markerIndex + RESULT_MARKER.length).trim()) as T;
}

export function queryE2EDatabase<Row extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Row[] {
  const [rows] = runE2EDatabaseStatements<[Row[]]>([{ sql, params }]);
  return rows;
}
