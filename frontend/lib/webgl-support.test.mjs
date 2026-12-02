import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function probe(document) {
  const context = { exports: {}, document };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL("./webgl-support.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  return context.exports.supportsWebGL2();
}

test("WebGL2 availability probe releases its GPU context", () => {
  let released = 0;
  assert.equal(probe({ createElement: () => ({ getContext: name => {
    assert.equal(name, "webgl2");
    return { getExtension: () => ({ loseContext: () => released++ }) };
  } }) }), true);
  assert.equal(released, 1);
});
test("missing or blocked WebGL2 keeps the existing 2D renderer available", () => {
  assert.equal(probe({ createElement: () => ({ getContext: () => null }) }), false);
  assert.equal(probe({ createElement: () => ({ getContext: () => { throw new Error("blocked"); } }) }), false);
  assert.equal(probe(undefined), false);
});
