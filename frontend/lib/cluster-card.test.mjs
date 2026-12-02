import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
test("paper count button toggles the full list and preserves DOI links", () => {
  let expanded = false;
  const linkContext = { exports: {}, URL };
  const compile = (file, jsx) => ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx },
  }).outputText;
  vm.runInNewContext(compile("./cluster-paper-link.ts"), linkContext);
  const context = { exports: {}, require: (id) => {
    if (id === "react") return { useId: () => "papers-list", useState: () => [expanded, value => { expanded = value; }] };
    if (id === "@/lib/chart-colors") return { categoricalColor: () => "blue" };
    if (id === "@/lib/cluster-paper-link") return linkContext.exports;
    return require(id);
  } };
  vm.runInNewContext(compile("../components/cluster-card.tsx", ts.JsxEmit.ReactJSX), context);
  const cluster = { cluster_id: 1, label: "Systems", size: 21, top_keywords: ["systems"],
    papers: Array.from({ length: 21 }, (_, i) => ({ id: `id${i}`, title: `Paper ${i}`, doi: `10.1234/${i}`, url: "" })) };
  const render = () => context.exports.ClusterCard({ cluster, mode: "light" });
  const initial = render();
  assert.match(renderToStaticMarkup(initial), /aria-expanded="false"/);
  assert.match(renderToStaticMarkup(initial), /id="papers-list" hidden=""/);
  const button = initial.props.children[0].props.children.find(child => child.type === "button");
  button.props.onClick();
  const html = renderToStaticMarkup(render());
  assert.match(html, /aria-expanded="true"/);
  assert.doesNotMatch(html, /hidden=""/);
  assert.equal((html.match(/href="https:\/\/doi.org\//g) || []).length, 21);
  assert.match(html, /Paper 20/);
  render().props.children[0].props.children.find(child => child.type === "button").props.onClick();
  assert.match(renderToStaticMarkup(render()), /aria-expanded="false"/);
});
