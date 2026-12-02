import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const source = ts.transpileModule(readFileSync(new URL("./session-search.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const context = { exports: {} };
vm.runInNewContext(source, context);
const { findSessions, matchesSessionFilter } = context.exports;
const sessions = [
  { id: "abc12345", name: "Education", filename: "schools.bib", goal: "Explore AI gaps", status: "completed", created_at: "2026-11-10" },
  { id: "def12345", name: "Healthcare", filename: "medicine.bib", goal: "Review agents", status: "awaiting_selection", created_at: "2026-11-11" },
  { id: "ghi12345", name: "Education", filename: "schools.bib", goal: "Explore AI gaps", status: "failed", created_at: "2026-11-09" },
];
const ids = (result) => Array.from(result, (s) => s.id);

test("search matches words across fields without case sensitivity", () => {
  assert.deepEqual(ids(findSessions(sessions, "  EDUCATION ai  ", "all", "newest")), ["abc12345", "ghi12345"]);
  assert.deepEqual(ids(findSessions(sessions, "MEDICINE.BIB", "all", "newest")), ["def12345"]);
  assert.deepEqual(ids(findSessions(sessions, "abc123", "all", "newest")), ["abc12345"]);
  assert.equal(findSessions(sessions, "missing", "all", "newest").length, 0);
});

test("filters combine with search and account for all statuses", () => {
  assert.deepEqual(ids(findSessions(sessions, "draft", "all", "newest")), ["def12345"]);
  assert.deepEqual(ids(findSessions(sessions, "education", "completed", "newest")), ["abc12345"]);
  assert.deepEqual(ids(findSessions(sessions, "", "drafts", "newest")), ["def12345"]);
  assert.deepEqual(ids(findSessions(sessions, "", "attention", "newest")), ["ghi12345"]);
  for (const status of ["uploaded", "awaiting_selection", "searching", "running", "completed", "failed", "needs_clarification"]) {
    assert.equal(["completed", "drafts", "active", "attention"].filter((filter) => matchesSessionFilter({ status }, filter)).length, 1);
  }
});

test("sorting does not mutate server data", () => {
  const before = ids(sessions);
  assert.deepEqual(ids(findSessions(sessions, "", "all", "newest")), ["def12345", "abc12345", "ghi12345"]);
  assert.deepEqual(ids(findSessions(sessions, "", "all", "oldest")), ["ghi12345", "abc12345", "def12345"]);
  assert.deepEqual(ids(findSessions(sessions, "", "all", "name")), ["abc12345", "ghi12345", "def12345"]);
  assert.deepEqual(ids(sessions), before);
});

test("drafts open the editor, completed sessions open results, others open progress", () => {
  const { sessionHref } = context.exports;
  for (const status of ["uploaded", "awaiting_selection"]) assert.equal(sessionHref({ id: "session", status }), "/analyze/session/edit");
  assert.equal(sessionHref({ id: "session", status: "completed" }), "/analyze/session");
  for (const status of ["running", "searching", "failed", "needs_clarification"]) assert.equal(sessionHref({ id: "session", status }), "/analyze/session/progress");
});
