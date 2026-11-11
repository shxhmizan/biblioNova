import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const context = { exports: {} };
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("./workspace-trends.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, context);
const { workspaceTrends } = context.exports;
test("groups session names, ranks by frequency then recency, and preserves input", () => {
  const sessions = [
    { name: "  AI   Education ", created_at: "2026-11-01" },
    { name: "ai education", created_at: "2026-11-10" },
    { name: "Healthcare", created_at: "2026-11-11" },
    { name: "Robotics", created_at: "2026-11-09" },
    { name: " ", created_at: "2026-11-11" },
  ];
  const before = JSON.stringify(sessions);
  const result = workspaceTrends(sessions);
  assert.equal(result.length, 3);
  assert.equal(result[0].name, "ai education");
  assert.equal(result[0].count, 2);
  assert.equal(result[1].name, "Healthcare");
  assert.equal(JSON.stringify(sessions), before);
});
test("handles an empty archive and limits the menu to five entries", () => {
  assert.equal(workspaceTrends([]).length, 0);
  assert.equal(workspaceTrends(Array.from({ length: 9 }, (_, i) => ({ name: `Topic ${i}`, created_at: "2026-11-11" }))).length, 5);
});
