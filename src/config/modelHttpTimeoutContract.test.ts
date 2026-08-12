import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { MODEL_HTTP_TIMEOUT_CONTRACT } from "../generated/model-http-timeouts";
import {
  parseTimeoutContract,
  renderNginxTimeouts,
  type TimeoutContract,
} from "../../scripts/generate-model-http-timeouts";

const ROOT = path.resolve(import.meta.dir, "../..");
const cloneContract = (): TimeoutContract =>
  structuredClone(MODEL_HTTP_TIMEOUT_CONTRACT);

describe("generated model HTTP timeout contract", () => {
  test("preserves model and ADF transport ordering", () => {
    const contract = parseTimeoutContract(cloneContract());
    const cleanupMs =
      contract.model.processTerminationGraceDefaultMs
      + contract.model.responseReserveMs;

    expect(contract.model.operationDeadlineHardCapMs + cleanupMs).toBeLessThanOrEqual(
      contract.model.nginxReadTimeoutMs,
    );
    expect(contract.model.nginxReadTimeoutMs).toBeLessThan(
      contract.model.browserRequestTimeoutMs,
    );
    expect(contract.adf.executionTimeoutMs + cleanupMs).toBeLessThanOrEqual(
      contract.adf.nginxReadTimeoutMs,
    );
    expect(contract.adf.nginxReadTimeoutMs).toBeLessThan(
      contract.adf.browserRequestTimeoutMs,
    );
  });

  test("rejects unsupported versions, unknown fields, unsafe integers, and broken inequalities", () => {
    expect(() => parseTimeoutContract({
      ...cloneContract(),
      policyVersion: 2,
    })).toThrow("policyVersion must be 1");

    expect(() => parseTimeoutContract({
      ...cloneContract(),
      extra: true,
    })).toThrow("root keys must be exactly");

    const unsafe = cloneContract();
    unsafe.model.browserRequestTimeoutMs = Number.MAX_SAFE_INTEGER + 1;
    expect(() => parseTimeoutContract(unsafe)).toThrow("positive safe integer");

    const broken = cloneContract();
    broken.adf.browserRequestTimeoutMs = broken.adf.nginxReadTimeoutMs;
    expect(() => parseTimeoutContract(broken)).toThrow(
      "ADF browser budget must exceed nginx",
    );
  });

  test("nginx markers contain the generated exact-second directives", async () => {
    const nginx = await readFile(path.resolve(ROOT, "nginx-fangzhen"), "utf8");
    const contract = parseTimeoutContract(cloneContract());
    expect(nginx.match(/# timeout-contract:model-nginx-read/g)).toHaveLength(1);
    expect(nginx.match(/# timeout-contract:adf-nginx-read/g)).toHaveLength(1);
    expect(nginx).toContain(
      "# timeout-contract:model-nginx-read\n\t    proxy_read_timeout "
      + `${contract.model.nginxReadTimeoutMs / 1000}s;`,
    );
    expect(nginx).toContain(
      "# timeout-contract:adf-nginx-read\n\t    proxy_read_timeout "
      + `${contract.adf.nginxReadTimeoutMs / 1000}s;`,
    );
    expect(renderNginxTimeouts(nginx, contract)).toBe(nginx);
  });

  test("rejects duplicate or orphan nginx marker comments globally", async () => {
    const nginx = await readFile(path.resolve(ROOT, "nginx-fangzhen"), "utf8");
    const orphanDuplicate = `${nginx}\n# timeout-contract:model-nginx-read\n`;

    expect(() => renderNginxTimeouts(
      orphanDuplicate,
      parseTimeoutContract(cloneContract()),
    )).toThrow("Expected exactly one global nginx marker: timeout-contract:model-nginx-read");
  });

  test("rejects timeout markers moved outside their intended location", async () => {
    const nginx = await readFile(path.resolve(ROOT, "nginx-fangzhen"), "utf8");
    const markedDirective = [
      "\t    # timeout-contract:model-nginx-read",
      `\t    proxy_read_timeout ${MODEL_HTTP_TIMEOUT_CONTRACT.model.nginxReadTimeoutMs / 1000}s;`,
    ].join("\n");
    const moved = nginx
      .replace(markedDirective, "")
      .replace(
        "location ^~ /api/ {",
        `location ^~ /api/ {\n${markedDirective}`,
      );

    expect(() => renderNginxTimeouts(
      moved,
      parseTimeoutContract(cloneContract()),
    )).toThrow(
      "Expected marker timeout-contract:model-nginx-read and its proxy_read_timeout inside location ^~ /api/v1/models/",
    );
  });

  test("rejects a renamed or missing intended nginx location", async () => {
    const nginx = await readFile(path.resolve(ROOT, "nginx-fangzhen"), "utf8");
    const wrongLocation = nginx.replace(
      "location = /api/v1/tools/adf {",
      "location = /api/v1/tools/adf-renamed {",
    );

    expect(() => renderNginxTimeouts(
      wrongLocation,
      parseTimeoutContract(cloneContract()),
    )).toThrow("Expected exactly one nginx location: location = /api/v1/tools/adf");
  });

  test("refuses nginx budgets that do not convert to whole seconds", async () => {
    const nginx = await readFile(path.resolve(ROOT, "nginx-fangzhen"), "utf8");
    const contract = cloneContract();
    contract.model.nginxReadTimeoutMs += 1;

    expect(() => renderNginxTimeouts(nginx, parseTimeoutContract(contract))).toThrow(
      "must convert to whole nginx seconds",
    );
  });
});
