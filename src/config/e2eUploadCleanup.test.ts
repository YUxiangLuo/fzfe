import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { cleanupUploadArtifacts } from "../../tests/e2e/setup/setup-utils";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      fs.rm(root, { recursive: true, force: true }),
    ),
  );
});

describe("E2E upload cleanup", () => {
  test("removes only the current database namespace and keeps every shared entry", async () => {
    const backendRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "fzfe-e2e-upload-cleanup-"),
    );
    temporaryRoots.push(backendRoot);

    const managedDirs = ["manuals", "datasets", "reports", "exports", "temp"];
    for (const dirName of managedDirs) {
      const directory = path.join(backendRoot, "uploads", dirName);
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(path.join(directory, "dogfood-sentinel.txt"), "keep");
      await fs.writeFile(path.join(directory, "student-e2e-notes.txt"), "keep");
      await fs.writeFile(path.join(directory, "e2e-stale-fixture.txt"), "remove");
      await fs.writeFile(path.join(directory, "1-e2e-shiyan-stale-dataset.csv"), "remove");
      await fs.mkdir(path.join(directory, "e2e-stale-directory"));
      await fs.writeFile(
        path.join(directory, "e2e-stale-directory", "nested.txt"),
        "remove",
      );
      const scopedDirectory = path.join(directory, ".db", "4d1616ef0ca689df");
      await fs.mkdir(scopedDirectory, { recursive: true });
      await fs.writeFile(path.join(scopedDirectory, "database-owned.txt"), "remove");
      const otherScopedDirectory = path.join(directory, ".db", "other-database");
      await fs.mkdir(otherScopedDirectory, { recursive: true });
      await fs.writeFile(path.join(otherScopedDirectory, "sentinel.txt"), "keep");
    }

    await cleanupUploadArtifacts(backendRoot, {
      E2E_ALLOW_DB_RESET: "1",
      DB_DATABASE: "fz_test_upload_cleanup",
      DB_HOST: "127.0.0.1",
      DB_PORT: "3306",
    });

    for (const dirName of managedDirs) {
      const directory = path.join(backendRoot, "uploads", dirName);
      expect(await fs.readFile(
        path.join(directory, "dogfood-sentinel.txt"),
        "utf8",
      )).toBe("keep");
      expect(await fs.readFile(
        path.join(directory, "student-e2e-notes.txt"),
        "utf8",
      )).toBe("keep");
      expect(await fs.readFile(
        path.join(directory, "e2e-stale-fixture.txt"),
        "utf8",
      )).toBe("remove");
      expect(await fs.readFile(
        path.join(directory, "1-e2e-shiyan-stale-dataset.csv"),
        "utf8",
      )).toBe("remove");
      expect(await fs.readFile(
        path.join(directory, "e2e-stale-directory", "nested.txt"),
        "utf8",
      )).toBe("remove");
      expect(await fs.exists(path.join(directory, ".db", "4d1616ef0ca689df"))).toBe(false);
      expect(await fs.readFile(
        path.join(directory, ".db", "other-database", "sentinel.txt"),
        "utf8",
      )).toBe("keep");

      const rebuiltFixture = path.join(directory, "e2e-rebuilt-fixture.txt");
      await fs.writeFile(rebuiltFixture, "rebuilt");
      expect(await fs.readFile(rebuiltFixture, "utf8")).toBe("rebuilt");
    }
  });

  test("retains the disposable-database mutation guard", async () => {
    const backendRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "fzfe-e2e-upload-guard-"),
    );
    temporaryRoots.push(backendRoot);

    await expect(
      cleanupUploadArtifacts(backendRoot, {
        E2E_ALLOW_DB_RESET: "1",
        DB_DATABASE: "fangzhen",
      }),
    ).rejects.toThrow("unsafe DB_DATABASE");
  });

  test("refuses to follow a symlinked database namespace root", async () => {
    const backendRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "fzfe-e2e-upload-symlink-"),
    );
    const outsideRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "fzfe-e2e-upload-outside-"),
    );
    temporaryRoots.push(backendRoot, outsideRoot);

    const manualsDirectory = path.join(backendRoot, "uploads", "manuals");
    await fs.mkdir(manualsDirectory, { recursive: true });
    await fs.writeFile(path.join(outsideRoot, "sentinel.txt"), "keep");
    await fs.symlink(outsideRoot, path.join(manualsDirectory, ".db"));

    await expect(cleanupUploadArtifacts(backendRoot, {
      E2E_ALLOW_DB_RESET: "1",
      DB_DATABASE: "fz_test_upload_cleanup",
      DB_HOST: "127.0.0.1",
      DB_PORT: "3306",
    })).rejects.toThrow("non-directory E2E namespace root");
    expect(await fs.readFile(path.join(outsideRoot, "sentinel.txt"), "utf8")).toBe("keep");
  });

  test("refuses a managed category reached through a symlinked uploads parent", async () => {
    const backendRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "fzfe-e2e-upload-parent-link-"),
    );
    const outsideRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "fzfe-e2e-upload-parent-outside-"),
    );
    temporaryRoots.push(backendRoot, outsideRoot);
    await fs.symlink(outsideRoot, path.join(backendRoot, "uploads"), "dir");

    await fs.writeFile(path.join(outsideRoot, "sentinel.txt"), "keep");

    await expect(cleanupUploadArtifacts(backendRoot, {
      E2E_ALLOW_DB_RESET: "1",
      DB_DATABASE: "fz_test_upload_cleanup",
      DB_HOST: "127.0.0.1",
      DB_PORT: "3306",
    })).rejects.toThrow("symbolic link");
    expect(await fs.readdir(outsideRoot)).toEqual(["sentinel.txt"]);
    expect(await fs.readFile(path.join(outsideRoot, "sentinel.txt"), "utf8")).toBe("keep");
  });
});
