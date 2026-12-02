import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const context = { exports: {}, URL };
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("./cluster-paper-link.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, context);
const link = (paper) => context.exports.clusterPaperLink({ id: "id", title: "A paper", doi: "", url: "", ...paper });

test("DOI takes priority and URL punctuation stays in the DOI path", () => {
  for (const prefix of ["", "doi: ", "https://doi.org/", "http://dx.doi.org/"]) {
    const result = link({ doi: `${prefix}10.1234/a?b#c`, url: "https://example.org" });
    assert.equal(result.href, "https://doi.org/10.1234/a%3Fb%23c");
    assert.equal(result.label, "DOI");
  }
});
test("source URLs are used when a valid DOI is unavailable", () => {
  assert.equal(link({ doi: "invalid", url: "https://example.org/paper" }).href, "https://example.org/paper");
  assert.equal(link({ url: "https://example.org/paper" }).label, "Source");
});
test("unsafe or missing links use explicitly labelled title search", () => {
  for (const url of ["", "javascript:alert(1)", "data:text/html,bad", "https://user:pass@example.org"]) {
    assert.equal(link({ url }).label, "Search by title");
    assert.equal(link({ url }).href, "https://scholar.google.com/scholar?q=A%20paper");
  }
  assert.equal(link({ title: "" }), null);
});
