import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);

test("landing navigation preserves sign-in and closes disclosures on links, Escape, and outside clicks", () => {
  const events = new Map();
  const windowEvents = new Map();
  const sections = [
    { bounds: { top: -1000, bottom: 76 }, dataset: { navTone: "dark", hero: "" }, getBoundingClientRect() { return this.bounds; } },
    { bounds: { top: 76, bottom: 1200 }, dataset: { navTone: "light" }, getBoundingClientRect() { return this.bounds; } },
  ];
  const menus = [0, 1].map(() => ({ open: true, focused: false, removeAttribute() { this.open = false; }, querySelector() { return { focus: () => { this.focused = true; } }; } }));
  const header = { dataset: { tone: "dark" }, getBoundingClientRect: () => ({ bottom: 72 }), closest: () => ({ querySelectorAll: () => sections }), querySelectorAll: () => menus.filter(menu => menu.open), querySelector: () => menus.find(menu => menu.open), contains: node => node.inside };
  let cleanup;
  let accountProps;
  let frame;
  let disconnected = false;
  class Node { constructor(inside) { this.inside = inside; } }
  const context = { exports: {}, Node, window: { innerHeight: 900, addEventListener: (name, callback) => windowEvents.set(name, callback), removeEventListener: name => windowEvents.delete(name) },
    requestAnimationFrame: callback => { frame = callback; return 1; }, cancelAnimationFrame: () => { frame = null; },
    ResizeObserver: class { observe() {} disconnect() { disconnected = true; } },
    document: { addEventListener: (name, callback) => events.set(name, callback), removeEventListener: name => events.delete(name) }, require: id => {
    if (id === "react") return { useRef: () => ({ current: header }), useEffect: effect => { cleanup = effect(); } };
    if (id === "next/link") return { default: props => require("react").createElement("a", props, props.children) };
    if (id === "@/components/brand-logo") return { BrandLogo: () => null };
    if (id === "@/components/auth/guest-banner") return { AccountButton: props => { accountProps = props; return null; } };
    if (id.endsWith(".module.css")) return { default: {} };
    return require(id);
  } };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../components/landing/landing-header.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, context);
  const tree = context.exports.LandingHeader();
  frame();
  assert.equal(header.dataset.tone, "light", "recognise a restored light section even with a small gap below the navbar");
  assert.equal(header.dataset.overHero, "false");
  sections[0].bounds = { top: 72, bottom: 1000 };
  sections[1].bounds = { top: 1000, bottom: 2000 };
  windowEvents.get("pageshow")(); frame();
  assert.equal(header.dataset.tone, "dark");
  assert.equal(header.dataset.overHero, "true", "opening section uses a transparent navigation background");
  sections[0].bounds = { top: -1000, bottom: 76 };
  sections[1].bounds = { top: 76, bottom: 1200 };
  windowEvents.get("hashchange")(); frame();
  assert.equal(header.dataset.tone, "light");
  assert.equal(header.dataset.overHero, "false", "restore a readable background on later sections");
  const html = renderToStaticMarkup(tree);
  assert.match(html, /aria-label="Main navigation"/);
  assert.match(html, /aria-label="Mobile navigation"/);
  assert.match(html, /href="#plans"/);
  assert.match(html, /href="\/sessions"/);
  assert.equal(accountProps.showSignOut, false);
  events.get("pointerdown")({ target: new Node(true) });
  assert.ok(menus.every(menu => menu.open));
  tree.props.onKeyDown({ key: "Escape" });
  assert.ok(menus.every(menu => !menu.open));
  assert.equal(menus[0].focused, true);
  menus.forEach(menu => { menu.open = true; });
  events.get("pointerdown")({ target: new Node(false) });
  assert.ok(menus.every(menu => !menu.open));
  menus.forEach(menu => { menu.open = true; });
  tree.props.children[0].props.onClick();
  assert.ok(menus.every(menu => !menu.open));
  cleanup();
  assert.equal(events.size, 0);
  assert.equal(windowEvents.size, 0);
  assert.equal(disconnected, true);
});
