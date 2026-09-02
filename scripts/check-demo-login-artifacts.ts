import { readdir } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const PRODUCTION_DIR = path.resolve(ROOT, "dist");
const DEMO_DIR = path.resolve(ROOT, "dist-demo");

async function readLoginBundle(buildDir: string): Promise<string> {
  const loginHtmlPath = path.resolve(buildDir, "login.html");
  const loginHtmlFile = Bun.file(loginHtmlPath);
  if (!await loginHtmlFile.exists()) {
    throw new Error(`Missing login entry at ${loginHtmlPath}; build both production and demo assets first.`);
  }

  const loginHtml = await loginHtmlFile.text();
  const source = loginHtml.match(/<script[^>]+src="([^"]*\/assets\/login-[^"]+\.js)"/)?.[1];
  if (!source) {
    throw new Error(`Cannot locate the hashed login bundle in ${loginHtmlPath}.`);
  }

  const bundlePath = path.resolve(buildDir, source.replace(/^\/+/, ""));
  return Bun.file(bundlePath).text();
}

async function readJavaScriptAssets(buildDir: string): Promise<string> {
  const assetsDir = path.resolve(buildDir, "assets");
  const entries = await readdir(assetsDir, { withFileTypes: true }).catch((error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read build assets at ${assetsDir}: ${reason}`);
  });
  const contents = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
      .map((entry) => Bun.file(path.resolve(assetsDir, entry.name)).text()),
  );
  return contents.join("\n");
}

function assertIncludes(haystack: string, values: readonly string[], label: string): void {
  for (const value of values) {
    if (!haystack.includes(value)) {
      throw new Error(`${label} is missing expected demo marker ${JSON.stringify(value)}.`);
    }
  }
}

function assertExcludes(haystack: string, values: readonly string[], label: string): void {
  for (const value of values) {
    if (haystack.includes(value)) {
      throw new Error(`${label} unexpectedly contains demo value ${JSON.stringify(value)}.`);
    }
  }
}

const [productionLogin, productionAssets, demoLogin] = await Promise.all([
  readLoginBundle(PRODUCTION_DIR),
  readJavaScriptAssets(PRODUCTION_DIR),
  readLoginBundle(DEMO_DIR),
]);

const demoHint = "演示版：已按所选身份自动填入演示账号";

// The student number also appears in an unrelated teacher CSV template, so it is
// checked in the production login entry rather than across every application chunk.
assertExcludes(productionLogin, ["20240001", "111111"], "Production login bundle");
assertExcludes(
  productionAssets,
  [
    "20240150",
    "20240300",
    "teacher1",
    "assistant1",
    "password123",
    demoHint,
    "VITE_DEMO_LOGIN",
  ],
  "Production JavaScript assets",
);
assertIncludes(
  demoLogin,
  [
    "20240001",
    "20240150",
    "20240300",
    "teacher1",
    "assistant1",
    "111111",
    "password123",
    demoHint,
  ],
  "Demo login bundle",
);

console.log("Production assets exclude demo login data and demo assets contain the seed student pool and every fixed role credential.");
