import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const context = { exports: {}, TextDecoder };
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("./report-stream.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, context);

test("preview SSE handles split UTF-8, comments, complete frames and clear snapshots", async () => {
  const bytes = new TextEncoder().encode(': keepalive\n\ndata: {"items":[{"text":"研究"}]}\n\ndata: {"items":[]}\n\ndata: {"items":');
  const received = [];
  const response = new Response(new ReadableStream({ start(controller) {
    for (const value of bytes) controller.enqueue(Uint8Array.of(value));
    controller.close();
  } }));
  await context.exports.readReportStream(response, (items) => received.push(JSON.parse(JSON.stringify(items))));
  assert.deepEqual(received, [[{ text: "研究" }], []]);
});

test("preview reader rejects unauthenticated streams", async () => {
  await assert.rejects(context.exports.readReportStream(new Response(null, { status: 401 }), () => {}), /unavailable/);
});


test("malformed frames close the preview subscription", async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('data: invalid JSON\n\n')); },
    cancel() { cancelled = true; },
  }));
  await assert.rejects(context.exports.readReportStream(response, () => {}));
  assert.equal(cancelled, true);
});
