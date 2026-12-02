import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const target = () => ({ events: new Map(), addEventListener(name, callback) { this.events.set(name, callback); }, removeEventListener(name) { this.events.delete(name); } });

test("GSAP hero uses layered 3D entrances and smooth pointer tilt, and cleans up", () => {
  const title = {};
  const visual = {};
  const words = [{}, {}, {}];
  const details = [{}, {}];
  const magneticContent = {};
  const cta = { ...target(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 50 }), querySelector: () => magneticContent };
  const hero = { ...target(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }),
    querySelector: selector => selector === "h1" ? title : selector === "[data-magnetic-cta]" ? cta : visual,
    querySelectorAll: selector => selector === "h1 > *" ? words : details };
  const window = target();
  const entrances = [];
  const tilts = [];
  let cleanup;
  let innerCleanup;
  let killed = 0;
  let reverted = false;
  const gsap = {
    registerPlugin() {},
    matchMedia: () => ({ add: (query, callback) => { assert.equal(query, "(prefers-reduced-motion: no-preference)"); innerCleanup = callback(); }, revert: () => { innerCleanup(); reverted = true; } }),
    fromTo: (elements, from, to) => entrances.push({ elements, from, to }),
    quickTo: (element, property, options) => { const item = { element, property, options, value: 0 }; tilts.push(item); const apply = value => { item.value = value; }; apply.tween = { kill: () => { killed++; } }; return apply; },
  };
  const context = { exports: {}, window, document: { querySelector: () => hero }, require: id => {
    if (id === "react") return { useLayoutEffect: effect => { cleanup = effect(); } };
    if (id === "gsap") return { gsap };
    if (id === "gsap/ScrollTrigger") return { ScrollTrigger: {} };
    throw new Error(`Unexpected module: ${id}`);
  } };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../components/landing/hero-motion.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  context.exports.HeroMotion();
  assert.equal(entrances[0].elements, words);
  assert.equal(entrances[0].from.rotationX, 75);
  assert.equal(entrances[0].to.rotationX, 0);
  assert.ok(entrances[0].to.stagger > 0);
  hero.events.get("pointermove")({ clientX: 1200, clientY: 800, pointerType: "mouse" });
  assert.deepEqual(tilts.slice(0, 4).map(item => item.value), [-6, 7.5, -1.5, 2]);
  assert.ok(tilts.slice(0, 4).every(item => item.options.duration >= 1));
  cta.events.get("pointermove")({ clientX: 200, clientY: 50, pointerType: "mouse" });
  assert.deepEqual(tilts.slice(4).map(item => item.value), [6, 4]);
  assert.ok(tilts.slice(4).every(item => item.element === magneticContent));
  cta.events.get("pointerleave")();
  assert.ok(tilts.slice(4).every(item => item.value === 0));
  hero.events.get("pointermove")({ clientX: 0, clientY: 0, pointerType: "touch" });
  assert.equal(tilts[0].value, -6);
  hero.events.get("pointerleave")();
  assert.ok(tilts.every(item => item.value === 0));
  cleanup();
  assert.equal(hero.events.size, 0);
  assert.equal(window.events.size, 0);
  assert.equal(cta.events.size, 0);
  assert.equal(killed, 6);
  assert.equal(reverted, true);
});
