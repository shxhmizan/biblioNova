import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const context = { exports: {} };
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("./paper-search-options.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, context);
const { yearRangeError } = context.exports;
test("allows optional, inclusive, and bounded year ranges", () => {
  for (const [from, to] of [["", ""], ["2020", ""], ["", "2026"], ["2026", "2026"], ["1900", "2100"]]) assert.equal(yearRangeError(from, to), null);
});
test("rejects backwards, partial, fractional, and out-of-bounds years", () => {
  for (const [from, to] of [["2026", "2020"], ["20", ""], ["2020.5", "2026"], ["1899", ""], ["", "2101"], ["abc", ""]]) assert.ok(yearRangeError(from, to));
});
test("custom result limits accept any whole number within the supported range", () => {
  const { resultLimitError, MAX_SEARCH_RESULTS } = context.exports;
  assert.equal(MAX_SEARCH_RESULTS, 40_000);
  for (const n of [5, 25, 750, 5000, 40_000]) assert.equal(resultLimitError(n), null);
  for (const n of [Number.NaN, Number.POSITIVE_INFINITY, 0, 4, 40_001, 10.5]) assert.ok(resultLimitError(n));
});
