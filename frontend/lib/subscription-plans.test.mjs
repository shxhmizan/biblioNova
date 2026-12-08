import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const planContext = { exports: {} };
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("./plans.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, planContext);
const source = ts.transpileModule(readFileSync(new URL("../components/landing/subscription-plans.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;

test("three priced plans select details and link to authenticated plan management", () => {
  const values = [];
  let cursor = 0;
  const context = { exports: {}, require: id => {
    if (id === "@/lib/plans") return planContext.exports;
    if (id === "react") return {
      useState: initial => { const index = cursor++; if (!(index in values)) values[index] = initial; return [values[index], value => { values[index] = value; }]; },
      useRef: () => ({ current: null }), useLayoutEffect() {},
    };
    if (id === "gsap") return { gsap: {} };
    if (id === "gsap/ScrollTrigger") return { ScrollTrigger: {} };
    if (id.endsWith(".module.css")) return { default: {} };
    return require(id);
  } };
  vm.runInNewContext(source, context);
  const render = () => { cursor = 0; return context.exports.SubscriptionPlans(); };
  const cards = () => render().props.children[3].props.children[1];
  assert.equal(cards().length, 3);
  const button = index => cards()[index].props.children.at(-1);
  assert.equal(button(1).props["aria-pressed"], true);
  button(2).props.onClick();
  assert.equal(button(2).props["aria-pressed"], true);
  assert.equal(button(1).props["aria-pressed"], false);
  let html = renderToStaticMarkup(render());
  assert.match(html, /Shared workspaces, team seats and institutional administration are not included/);
  cards()[0].props.onMouseEnter();
  assert.equal(cards()[0].props["data-highlighted"], true);
  assert.equal(button(2).props["aria-pressed"], true, "hover must not change the selected plan");
  cards()[1].props.onFocusCapture();
  assert.equal(cards()[1].props["data-highlighted"], true);
  cards()[1].props.onBlurCapture({ currentTarget: { contains: () => false }, relatedTarget: null });
  render().props.children[3].props.onMouseLeave();
  assert.equal(cards()[2].props["data-highlighted"], true);
  button(0).props.onClick();
  html = renderToStaticMarkup(render());
  assert.match(html, /Start free with basic bibliometric analysis/);
  assert.match(html, /RM29/);
  assert.match(html, /RM99/);
  assert.match(html, /3 analysis runs/);
  assert.match(html, /100 analysis runs/);
  assert.match(html, /href="\/settings"/);
  assert.doesNotMatch(html, /Pricing to be announced|Coming soon/);
  assert.match(html, /Find your fit/);
  assert.match(html, /Get Explorer/);
  assert.match(html, /Get Researcher/);
  assert.match(html, /Get Lab/);
  assert.match(html, /href="\/settings\?plan=researcher#billing"/);
  assert.match(html, /href="\/settings\?plan=lab#billing"/);
  assert.match(html, /href="\/analyze"/);
  assert.match(html, /Report generation locked/);
  assert.match(html, /analysis runs \/ week/);
  assert.match(html, /<details/);
  assert.match(html, /scope="col">Lab/);
  const properties = new Map();
  const currentTarget = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }), style: { setProperty: (key, value) => properties.set(key, value), removeProperty: key => properties.delete(key) } };
  cards()[0].props.onPointerMove({ clientX: 100, clientY: 50, pointerType: "mouse", currentTarget });
  assert.equal(properties.get("--plan-light-x"), "100%");
  assert.equal(properties.get("--plan-tilt-y"), "2.5deg");
  cards()[0].props.onPointerLeave({ currentTarget });
  assert.equal(properties.size, 0);
  cards()[0].props.onPointerMove({ clientX: 100, clientY: 50, pointerType: "touch", currentTarget });
  assert.equal(properties.size, 0);
});

test("plan morph follows card bounds, updates on resize, and honours reduced motion", () => {
  const glow = {};
  const cards = [0, 1, 2].map(i => ({ offsetLeft: i * 320, offsetTop: 0, offsetWidth: 300, offsetHeight: 520 }));
  const icons = [{}, {}, {}];
  const grid = { querySelector: () => glow, querySelectorAll: selector => selector === "[data-plan-card]" ? cards : icons };
  const calls = [];
  const media = { matches: false, addEventListener() {}, removeEventListener() {} };
  const cleanups = [];
  const entrances = [];
  let reverted = false;
  let resize;
  let killed;
  let refs = 0;
  const context = { exports: {}, window: { matchMedia: () => media },
    ResizeObserver: class { constructor(callback) { resize = callback; } observe() {} disconnect() {} },
    require: id => {
      if (id === "@/lib/plans") return planContext.exports;
    if (id === "react") return { useState: initial => [initial, () => {}], useRef: () => ({ current: refs++ === 0 ? grid : false }), useLayoutEffect: effect => { cleanups.push(effect()); } };
      if (id === "gsap") return { gsap: { registerPlugin() {}, matchMedia: () => ({ add: (_query, callback) => callback(), revert: () => { reverted = true; } }), fromTo: (element, from, to) => entrances.push({ element, from, to }), to: (element, options) => calls.push({ element, options }), killTweensOf: elements => { killed = elements; } } };
      if (id === "gsap/ScrollTrigger") return { ScrollTrigger: {} };
      if (id.endsWith(".module.css")) return { default: {} };
      return require(id);
    },
  };
  vm.runInNewContext(source, context);
  context.exports.SubscriptionPlans();
  assert.equal(entrances.length, 2);
  assert.equal(entrances[0].to.scrollTrigger.once, true);
  assert.equal(calls[0].element, glow);
  assert.equal(calls[0].options.x, 320);
  assert.equal(calls[0].options.duration, 0, "position the initial highlight without flying in");
  assert.equal(calls[2].element, icons[1]);
  assert.ok(calls[2].options.attr.d.includes("C88"), "the selected diamond morphs to a squircle");
  media.matches = true;
  cards[1].offsetTop = 550;
  resize();
  assert.equal(calls[4].options.y, 550);
  assert.ok(calls.slice(4).every(call => call.options.duration === 0));
  cleanups.forEach(cleanup => cleanup?.());
  assert.equal(killed.length, 4);
  assert.equal(reverted, true);
});
