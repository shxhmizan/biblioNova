import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const React = require("react");
function find(tree, predicate) {
  if (!tree || typeof tree !== "object") return null;
  if (predicate(tree)) return tree;
  return [tree.props?.children].flat(Infinity).map(child => find(child, predicate)).find(Boolean);
}
function harness(items) {
  const state = [], effects = [];
  let cursor = 0, pending = [];
  const timers = new Map();
  let timerId = 0;
  const media = { matches: false };
  const document = { hidden: false };
  const element = { scrollLeft: 0, clientWidth: 800, scrollWidth: 1600, addEventListener() {}, removeEventListener() {}, firstElementChild: { getBoundingClientRect: () => ({ width: 300 }) }, scrollBy(options) { this.lastScroll = options; }, scrollTo(options) { this.lastScroll = options; } };
  const context = {
    exports: {}, document,
    window: { matchMedia: () => media, setInterval(callback) { const id = ++timerId; timers.set(id, callback); return id; }, clearInterval(id) { timers.delete(id); } },
    ResizeObserver: class { constructor(callback) { this.callback = callback; } observe() { this.callback(); } disconnect() {} },
    require(id) {
      if (id === "react") return {
        useState(initial) { const index = cursor++; if (!(index in state)) state[index] = initial; return [state[index], value => { state[index] = typeof value === "function" ? value(state[index]) : value; }]; },
        useRef(initial) { const index = cursor++; if (!(index in state)) state[index] = { current: initial }; return state[index]; },
        useEffect(callback, deps) { const index = cursor++; const previous = effects[index]; if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) pending.push(() => { previous?.cleanup?.(); effects[index] = { deps: [...deps], cleanup: callback() }; }); },
      };
      if (id === "@/components/ui/button") return { buttonVariants: () => "button", Button: ({ children, ...props }) => React.createElement("button", props, children) };
      if (id === "@/components/ui/avatar") return { Avatar: ({ children, ...props }) => React.createElement("span", props, children), AvatarFallback: ({ children }) => React.createElement("span", null, children), AvatarImage: props => React.createElement("img", props) };
      return require(id);
    },
  };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../components/about/testimonial-carousel.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, context);
  const render = () => {
    cursor = 0;
    const tree = context.exports.TestimonialCarousel({ testimonials: items });
    const track = find(tree, node => node.props?.id === "testimonials-track");
    if (track) track.props.ref.current = element;
    const next = pending; pending = []; next.forEach(callback => callback());
    return tree;
  };
  return { render, element, timers, document, reduceMotion() { media.matches = true; }, cleanup() { effects.forEach(effect => effect?.cleanup?.()); } };
}

test("renders empty photo, name and recommendation cards without endorsements", () => {
  const app = harness([]);
  const html = renderToStaticMarkup(app.render());
  assert.match(html, /What people say about BiblioNova/);
  assert.equal((html.match(/Empty testimonial card/g) ?? []).length, 4);
  assert.equal((html.match(/Photo placeholder/g) ?? []).length, 4);
  assert.equal((html.match(/Recommendation text/g) ?? []).length, 4);
  assert.match(html, /Testimonials coming soon/);
  app.cleanup();
});

test("supports supplied content safely and motion-aware navigation", () => {
  const app = harness([{ name: "<script>name</script>", image: "/photo.png", text: "A useful research tool." }]);
  app.render();
  const tree = app.render();
  const html = renderToStaticMarkup(tree);
  assert.match(html, /&lt;script&gt;name&lt;\/script&gt;/);
  assert.match(html, /A useful research tool/);
  assert.match(html, /src="\/photo.png"/);
  const previous = find(tree, node => node.props?.["aria-label"] === "Previous testimonials");
  const next = find(tree, node => node.props?.["aria-label"] === "Next testimonials");
  assert.equal(previous.props.disabled, true);
  assert.equal(next.props.disabled, false);
  next.props.onClick(); assert.equal(app.element.lastScroll.left, 320);
  assert.equal(app.element.lastScroll.behavior, "smooth");
  app.reduceMotion(); previous.props.onClick();
  assert.equal(app.element.lastScroll.left, -320);
  assert.equal(app.element.lastScroll.behavior, "instant");
  app.cleanup();
});


test("automatically advances and loops, pausing for interaction and reduced motion", () => {
  const app = harness([]);
  app.render();
  assert.equal(app.timers.size, 1);
  const tick = () => [...app.timers.values()][0]();
  tick(); assert.equal(app.element.lastScroll.left, 320);
  app.element.scrollLeft = 800;
  tick(); assert.equal(app.element.lastScroll.left, 0);
  app.element.lastScroll = null;
  app.document.hidden = true; tick(); assert.equal(app.element.lastScroll, null);
  app.document.hidden = false;
  app.reduceMotion(); tick(); assert.equal(app.element.lastScroll, null);
  app.render().props.onMouseEnter(); app.render(); assert.equal(app.timers.size, 0);
  app.render().props.onMouseLeave(); app.render(); assert.equal(app.timers.size, 1);
  app.render().props.onFocusCapture(); app.render(); assert.equal(app.timers.size, 0);
  app.render().props.onBlurCapture({ currentTarget: { contains: () => false }, relatedTarget: null });
  app.render(); assert.equal(app.timers.size, 1);
  const pause = find(app.render(), node => node.props?.["aria-label"] === "Pause testimonial carousel");
  pause.props.onClick(); app.render(); assert.equal(app.timers.size, 0);
  const play = find(app.render(), node => node.props?.["aria-label"] === "Play testimonial carousel");
  play.props.onClick(); app.render(); assert.equal(app.timers.size, 1);
  const track = find(app.render(), node => node.props?.id === "testimonials-track");
  track.props.onPointerDown(); app.render(); assert.equal(app.timers.size, 0);
  app.cleanup(); assert.equal(app.timers.size, 0);
});
