import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function cache() {
  const storage = {
    "biblionova-report-draft:project-a:1.1": "private text",
    "biblionova-report-draft:project-b:brief": "another draft",
    "biblionova-guest-token": "guest-proof",
    theme: "dark",
    removeItem(key) {
      delete this[key];
    },
  };
  const context = { exports: {}, localStorage: storage };
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(
        new URL("./report-draft-storage.ts", import.meta.url),
        "utf8",
      ),
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    context,
  );
  return { api: context.exports, storage };
}
test("project deletion clears only its own browser recovery drafts", () => {
  const { api, storage } = cache();
  api.clearReportDraftCache("project-a");
  assert.equal(storage["biblionova-report-draft:project-a:1.1"], undefined);
  assert.equal(
    storage["biblionova-report-draft:project-b:brief"],
    "another draft",
  );
  assert.equal(storage["biblionova-guest-token"], "guest-proof");
});
test("account changes clear private report recovery text without clearing unrelated preferences", () => {
  const { api, storage } = cache();
  assert.equal(api.hasUnsavedReportDrafts(), true);
  api.clearReportDraftCache();
  assert.equal(api.hasUnsavedReportDrafts(), false);
  assert.equal(storage.theme, "dark");
  assert.equal(storage["biblionova-guest-token"], "guest-proof");
});
