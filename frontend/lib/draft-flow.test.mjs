import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

test("a new demo upload can reopen and update its draft, then run the same session", async () => {
  const fixtures = {
    MOCK_SESSION_DETAIL: { id: "demo-session", name: "Demo", goal: "Example", corpus_stats: {} },
    MOCK_SESSIONS_LIST: [], MOCK_PROGRESS_TIMELINE: [], MOCK_TIMELINE_TOTAL_MS: 1000,
  };
  const context = {
    exports: {}, process: { env: { NEXT_PUBLIC_API_MODE: "mock" } },
    require: path => path === "@/lib/mock" ? fixtures : {},
    setTimeout: fn => { fn(); return 0; },
  };
  const source = ts.transpileModule(readFileSync(new URL("./api.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(source, context);
  const { api } = context.exports;
  const created = await api.uploadSession({ name: "research.bib", text: async () => "@article{one}" }, "");
  assert.equal(created.name, "research");
  const draft = await api.getSessionDraft(created.id);
  assert.equal(draft.goal, "");
  assert.equal(draft.raw_bib, "@article{one}");
  const saved = await api.saveSessionDraft(created.id, { ...draft, goal: "Map research trends" });
  const history = await api.listSessions();
  assert.equal(history.length, 1);
  assert.equal(history[0].status, "uploaded");
  assert.equal(history[0].goal, saved.goal);
  await assert.rejects(api.saveSessionDraft(created.id, draft), error => error.status === 409);
  await api.triggerAnalysis(created.id);
  assert.equal((await api.listSessions())[0].status, "running");
  await assert.rejects(api.getSessionDraft(created.id), error => error.status === 409);
});
