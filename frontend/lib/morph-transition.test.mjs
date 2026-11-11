import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(readFileSync(new URL("./morph-transition.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function harness({ supported = true, reduced = false } = {}) {
  const calls = { updates: 0, snapshots: 0, skips: 0, flushes: 0 };
  const context = {
    exports: {},
    require: () => ({ flushSync: (fn) => { calls.flushes++; fn(); } }),
    window: { matchMedia: () => ({ matches: reduced }) },
    document: supported ? { startViewTransition: (fn) => {
      calls.snapshots++; fn();
      return { finished: Promise.resolve(), skipTransition: () => { calls.skips++; } };
    } } : {},
  };
  vm.runInNewContext(source, context);
  return { calls, run: () => context.exports.morphTransition(() => { calls.updates++; }) };
}

test("supported browser commits each update once and skips an interrupted morph", () => {
  const { calls, run } = harness();
  run(); run();
  assert.deepEqual(calls, { updates: 2, snapshots: 2, skips: 1, flushes: 2 });
});

for (const options of [{ supported: false }, { reduced: true }]) {
  test(`immediate fallback: ${JSON.stringify(options)}`, () => {
    const { calls, run } = harness(options);
    run();
    assert.deepEqual(calls, { updates: 1, snapshots: 0, skips: 0, flushes: 0 });
  });
}
