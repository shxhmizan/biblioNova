import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);

test("background smoothly follows the pointer, settles, resets, and respects reduced motion", () => {
  const properties = new Map();
  const events = new Map();
  const windowEvents = new Map();
  const mediaEvents = new Map();
  const frames = new Map();
  let nextFrame = 0;
  let cleanup;
  const hero = {
    dataset: {},
    style: { setProperty: (key, value) => properties.set(key, value), removeProperty: key => properties.delete(key) },
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 1000, height: 500 }),
    addEventListener: (key, value) => events.set(key, value),
    removeEventListener: key => events.delete(key),
  };
  const media = { matches: false, addEventListener: (key, value) => mediaEvents.set(key, value), removeEventListener: key => mediaEvents.delete(key) };
  const context = {
    exports: {},
    Element: class { closest() { return true; } },
    window: { matchMedia: () => media, addEventListener: (key, value) => windowEvents.set(key, value), removeEventListener: key => windowEvents.delete(key) },
    requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame: id => frames.delete(id),
    require: id => {
      if (id === "react") return { useRef: () => ({ current: { parentElement: hero } }), useEffect: effect => { cleanup = effect(); } };
      if (id.endsWith(".module.css")) return { default: {} };
      if (id === "./hero-scene") return { HeroScene: () => null };
      return require(id);
    },
  };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../components/landing/interactive-background.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, context);
  context.exports.InteractiveBackground();
  const move = (clientX, clientY) => events.get("pointermove")({ clientX, clientY });
  let time = 0;
  const flush = () => { time += 1000 / 60; const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(time)); };
  move(200, 100);
  move(1100, 550);
  assert.equal(frames.size, 1);
  flush();
  const firstX = Number.parseFloat(properties.get("--pointer-x"));
  assert.ok(firstX > 100 && firstX < 1000, "the follower eases toward the target instead of jumping");
  flush();
  assert.ok(Number.parseFloat(properties.get("--pointer-x")) > firstX);
  for (let i = 0; i < 120 && frames.size; i++) flush();
  assert.equal(frames.size, 0, "stop scheduling frames once the follower settles");
  assert.equal(properties.get("--pointer-x"), "1000px");
  assert.equal(properties.get("--pointer-y"), "500px");
  assert.equal(properties.get("--shift-x"), "28px");
  assert.equal(properties.get("--shift-y"), "20px");
  assert.equal(hero.dataset.pointerActive, "true");
  events.get("pointermove")({ clientX: 200, clientY: 100, target: new context.Element() });
  assert.equal(hero.dataset.pointerActive, undefined, "hide the lens over interactive controls");
  assert.equal(frames.size, 0);
  move(1100, 550); flush();
  events.get("pointerup")({ pointerType: "mouse" });
  assert.equal(hero.dataset.pointerActive, "true");
  events.get("pointerup")({ pointerType: "touch" });
  assert.equal(hero.dataset.pointerActive, undefined);
  events.get("pointermove")({ clientX: 200, clientY: 100, pointerType: "touch" });
  assert.equal(frames.size, 0, "do not show a cursor follower for touch input");
  move(300, 200);
  events.get("pointerleave")();
  assert.equal(frames.size, 0);
  assert.equal(properties.get("--shift-x"), "0px");
  move(500, 300);
  media.matches = true;
  mediaEvents.get("change")();
  assert.equal(frames.size, 0);
  move(800, 400);
  assert.equal(frames.size, 0);
  media.matches = false;
  move(600, 300);
  flush();
  assert.equal(properties.get("--shift-x"), "0px");
  assert.equal(properties.get("--shift-y"), "0px");
  windowEvents.get("blur")();
  assert.equal(hero.dataset.pointerActive, undefined);
  move(500, 300);
  cleanup();
  assert.equal(frames.size, 0);
  assert.equal(events.size, 0);
  assert.equal(mediaEvents.size, 0);
  assert.equal(windowEvents.size, 0);
  assert.equal(properties.size, 0);
});
