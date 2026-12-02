import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);

test("carousel wraps, supports input, autoplays, and pauses for interaction and reduced motion", () => {
  const values = [];
  const effects = [];
  const timers = new Map();
  const media = { matches: false };
  const document = { hidden: false };
  let cursor = 0;
  let nextTimer = 0;
  let pendingEffects = [];
  const context = { exports: {}, document,
    window: { matchMedia: () => media, setInterval: (callback, delay) => { assert.equal(delay, 3000); timers.set(++nextTimer, callback); return nextTimer; }, clearInterval: id => timers.delete(id) },
    require: id => {
      if (id === "react") return {
        useState: initial => { const index = cursor++; if (!(index in values)) values[index] = initial; return [values[index], value => { values[index] = typeof value === "function" ? value(values[index]) : value; }]; },
        useRef: initial => { const index = cursor++; if (!(index in values)) values[index] = { current: initial }; return values[index]; },
        useEffect: (callback, deps) => { const index = cursor++; const previous = effects[index]; if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) pendingEffects.push(() => { previous?.cleanup?.(); effects[index] = { deps: Array.from(deps), cleanup: callback() }; }); },
      };
      if (id.endsWith(".module.css")) return { default: new Proxy({}, { get: (_, key) => key }) };
      if (id === "./research-artwork") return { ResearchArtwork: () => null };
      return require(id);
    },
  };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../components/landing/research-carousel.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, context);
  const render = () => { cursor = 0; const tree = context.exports.ResearchCarousel(); const pending = pendingEffects; pendingEffects = []; pending.forEach(callback => callback()); return tree; };
  const cards = () => render().props.children[0].props.children;
  const controls = () => render().props.children[1].props.children;
  const verify = expected => {
    const slides = cards();
    assert.equal(slides.filter(slide => slide.props["aria-pressed"]).length, 1);
    assert.equal(slides[expected].props["data-offset"], 0);
    assert.equal(slides[expected].props.tabIndex, 0);
    assert.deepEqual(Array.from(slides, slide => slide.props["data-offset"]).sort((a, b) => a - b), [-2, -1, 0, 1, 2]);
  };
  verify(2);
  assert.equal(timers.size, 1);
  for (const expected of [3, 4, 0, 1, 2]) { [...timers.values()][0](); verify(expected); }
  document.hidden = true;
  [...timers.values()][0](); verify(2);
  document.hidden = false;
  media.matches = true;
  [...timers.values()][0](); verify(2);
  media.matches = false;
  render().props.onMouseEnter(); render();
  assert.equal(timers.size, 0);
  assert.match(renderToStaticMarkup(render()), /aria-live="polite"/);
  render().props.onMouseLeave(); render();
  assert.equal(timers.size, 1);
  render().props.onFocusCapture(); render();
  assert.equal(timers.size, 0);
  render().props.onBlurCapture({ currentTarget: { contains: () => true }, relatedTarget: {} }); render();
  assert.equal(timers.size, 0);
  render().props.onBlurCapture({ currentTarget: { contains: () => false }, relatedTarget: null }); render();
  assert.equal(timers.size, 1);
  assert.equal(controls().filter(child => child.type === "button").length, 2);
  for (const expected of [3, 4, 0]) { controls()[2].props.onClick(); verify(expected); }
  controls()[0].props.onClick(); verify(4);
  let prevented = false;
  render().props.onKeyDown({ key: "ArrowRight", preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true); verify(0);
  render().props.onKeyDown({ key: "ArrowLeft", preventDefault() {} }); verify(4);
  cards()[1].props.onClick(); verify(1);
  render().props.onTouchStart({ changedTouches: [{ clientX: 200 }] });
  render().props.onTouchEnd({ changedTouches: [{ clientX: 100 }] }); verify(2);
  render().props.onTouchStart({ changedTouches: [{ clientX: 100 }] });
  render().props.onTouchEnd({ changedTouches: [{ clientX: 200 }] }); verify(1);
  render().props.onTouchStart({ changedTouches: [{ clientX: 100 }] });
  render().props.onTouchEnd({ changedTouches: [{ clientX: 110 }] }); verify(1);
  render().props.onKeyDown({ key: "Tab", preventDefault: () => assert.fail("Tab must remain available") });
  verify(1);
  effects.forEach(effect => effect?.cleanup?.());
  assert.equal(timers.size, 0);
});
