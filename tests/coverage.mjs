import { execFileSync } from "node:child_process";
import { CoverageReport } from "monocart-coverage-reports";
import { build } from "vite";
import { globSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";

const root = process.cwd();
const files = globSync(["src/**/*.js", "src/**/*.jsx", "server/**/*.js"]);
const report = new CoverageReport({
  outputDir: "coverage",
  reports: ["v8", "console-details"],
  entryFilter: (e) =>
    e.url.startsWith("file://" + root + "/server/") ||
    e.url.includes("/assets/index-"),
  sourceFilter: (source) => files.includes(source),
});
const out = path.resolve(".coverage-build");
const nodeDir = path.resolve(".coverage-node");
rmSync(nodeDir, { recursive: true, force: true });
await build({
  build: { outDir: out, sourcemap: true, minify: false },
  logLevel: "error",
});
process.env.DIST_DIR = ".coverage-build";
process.env.COVERAGE_DIR = nodeDir;
const pages = [];
const chunks = [];
globalThis.snapshot = async (p) => {
  const entries = await p.coverage.stopJSCoverage();
  chunks.push(
    ...entries.filter((e) => e.url.includes("/assets/index-") && e.source),
  );
  await p.coverage.startJSCoverage({ resetOnNavigation: true });
};
globalThis.trackPage = async (p) => {
  pages.push(p);
  await p.coverage.startJSCoverage({ resetOnNavigation: true });
};
globalThis.endCoverage = async () => {
  for (const p of pages) await globalThis.snapshot(p);
  for (const e of chunks)
    await report.add([
      { ...e, url: "file://" + out + new URL(e.url).pathname },
    ]);
};
execFileSync(process.execPath, ["tests/migration.mjs"], {
  env: { ...process.env, NODE_V8_COVERAGE: nodeDir },
});
await import("./mcp.mjs");
await report.addFromDir(nodeDir);
const result = await report.generate();
const seen = new Set(result.files.map((f) => f.sourcePath));
assert.deepEqual(
  files.filter((f) => !seen.has(f)),
  [],
  "Hay fuentes sin medir",
);
const { covered, total } = result.summary.lines;
assert.ok(covered / total >= 0.85, "Se requiere 85% de cobertura de líneas");
