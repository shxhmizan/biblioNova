import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import * as realThree from "three";

const require = createRequire(import.meta.url);
const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const eventTarget = () => ({ events: new Map(), addEventListener(key, callback) { this.events.set(key, callback); }, removeEventListener(key) { this.events.delete(key); } });

test("Three.js hero refracts the scene through a lens, pauses offscreen, and disposes on unmount", () => {
  const properties = new Map();
  const hero = { ...eventTarget(), dataset: {}, style: { getPropertyValue: key => properties.get(key) || "" }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }), querySelector: () => ({}) };
  const canvas = { ...eventTarget(), parentElement: { parentElement: hero } };
  const media = { ...eventTarget(), matches: false };
  const document = { ...eventTarget(), hidden: false };
  let cleanup;
  let visibility;
  let scene;
  let lensScene;
  const renderers = [];
  let reverted = false;
  let disposed = 0;
  let webglAvailable = true;
  class Renderer {
    constructor() { if (!webglAvailable) throw new Error("WebGL unavailable"); renderers.push(this); }
    setPixelRatio() {}
    getPixelRatio() { return 1; }
    setSize() {}
    setRenderTarget() {}
    render(value) { if (value.name === "research-universe") scene = value; else lensScene = value; }
    setAnimationLoop(callback) { this.loop = callback; }
    dispose() { disposed++; }
  }
  const shaderContext = { exports: {} };
  vm.runInNewContext(compile("../components/landing/hero-shaders.ts"), shaderContext);
  const context = { exports: {}, performance: { now: () => 100 }, document,
    window: { innerWidth: 1200, devicePixelRatio: 1, matchMedia: () => media },
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { constructor(callback) { visibility = callback; } observe() {} disconnect() {} },
    require: id => {
      if (id === "react") return { useRef: () => ({ current: canvas }), useEffect: effect => { cleanup = effect(); } };
      if (id === "three") return { ...realThree, WebGLRenderer: Renderer };
      if (id === "gsap") return { gsap: { registerPlugin() {}, matchMedia: () => ({ add: (_query, callback) => callback(), revert: () => { reverted = true; } }), fromTo() {}, to() {} } };
      if (id === "gsap/ScrollTrigger") return { ScrollTrigger: {} };
      if (id === "./hero-shaders") return shaderContext.exports;
      if (id.endsWith(".module.css")) return { default: {} };
      return require(id);
    },
  };
  vm.runInNewContext(compile("../components/landing/hero-scene.tsx"), context);
  context.exports.HeroScene();
  const renderer = renderers[0];
  assert.equal(hero.dataset.webglReady, "true");
  assert.ok(scene.isScene);
  const water = scene.children.find(child => child.material?.isShaderMaterial);
  const nodes = [];
  scene.traverse(child => { if (child.isInstancedMesh) nodes.push(child); });
  assert.equal(nodes[0].count, 88);
  const pages = [];
  scene.traverse(child => { if (child.name === "floating-research-page") pages.push(child); });
  assert.equal(pages.length, 3);
  assert.equal(new Set(pages.map(page => page.position.z)).size, 3, "research pages occupy separate depth layers");
  assert.equal(scene.getObjectByName("knowledge-core").geometry.parameters.radius, .5);
  const lens = lensScene.children[0];
  assert.ok(lens.material.fragmentShader.includes("refraction"));
  assert.ok(!water.material.fragmentShader.includes("uTrail"), "remove the boat wake simulation");
  assert.equal(water.material.transparent, false, "the water must render before the opaque 3D nodes");
  assert.equal(water.material.uniforms.uAspect.value, 1.5);
  properties.set("--pointer-x", "600px"); properties.set("--pointer-y", "400px");
  hero.dataset.pointerActive = "true";
  renderer.loop();
  assert.equal(lens.material.uniforms.uLens.value.x, .5);
  assert.equal(lens.material.uniforms.uLens.value.y, .5);
  assert.ok(lens.material.uniforms.uLens.value.z > 0);
  assert.equal(typeof renderer.loop, "function");
  visibility([{ isIntersecting: false }]); assert.equal(renderer.loop, null);
  visibility([{ isIntersecting: true }]); assert.equal(typeof renderer.loop, "function");
  document.hidden = true;
  document.events.get("visibilitychange")(); assert.equal(renderer.loop, null);
  document.hidden = false;
  media.matches = true;
  media.events.get("change")(); assert.equal(renderer.loop, null);
  assert.equal(water.material.uniforms.uTime.value, 0);
  cleanup();
  assert.equal(hero.dataset.webglReady, undefined);
  assert.equal(hero.events.size, 0);
  assert.equal(canvas.events.size, 0);
  assert.equal(renderer.loop, null);
  assert.equal(reverted, true);
  assert.equal(disposed, 1);
  webglAvailable = false;
  context.exports.HeroScene();
  assert.equal(cleanup, undefined);
  assert.equal(hero.dataset.webglReady, undefined);
});

test("scroll effects fill text, blur the image, tilt the report, and reset for reduced motion", () => {
  const makeElement = bounds => ({ ...eventTarget(), bounds, properties: new Map(), getBoundingClientRect() { return this.bounds; }, style: { setProperty(key, value) { this.element.properties.set(key, value); }, removeProperty(key) { this.element.properties.delete(key); } } });
  const heading = makeElement({ top: 900 });
  const scene = makeElement({ top: 1000, height: 800 });
  const preview = makeElement({ top: 100, left: 50, width: 400, height: 300 });
  for (const element of [heading, scene, preview]) element.style.element = element;
  const root = { querySelectorAll: () => [heading], querySelector: selector => selector === "[data-scroll-scene]" ? scene : preview };
  const window = { ...eventTarget(), innerHeight: 1000, matchMedia: () => media };
  const media = { ...eventTarget(), matches: false };
  // Multiple listeners for the same media event are supported by the browser.
  const mediaListeners = new Set();
  media.addEventListener = (_, callback) => mediaListeners.add(callback);
  media.removeEventListener = (_, callback) => mediaListeners.delete(callback);
  let cleanup;
  let frame;
  const classes = new Set(["existing-app-class"]);
  const fillTweens = [];
  const classList = { contains: key => classes.has(key), add: key => classes.add(key), remove: key => classes.delete(key) };
  const context = { exports: {}, document: { querySelector: () => root, documentElement: { classList } }, window,
    requestAnimationFrame: callback => { frame = callback; return 1; }, cancelAnimationFrame: () => { frame = null; },
    require: id => {
      if (id === "react") return { useEffect: effect => { cleanup = effect(); } };
      if (id === "gsap") return { gsap: { killTweensOf() {}, to: (element, options) => { fillTweens.push(options); element.style.setProperty("--text-fill", options["--text-fill"]); } } };
      if (id.endsWith(".module.css")) return { default: { snapViewport: "landing-snap" } };
      return require(id);
    },
  };
  vm.runInNewContext(compile("../components/landing/scroll-effects.tsx"), context);
  context.exports.ScrollEffects();
  assert.equal(classes.has("landing-snap"), true);
  assert.equal(heading.properties.get("--text-fill"), "0%");
  assert.equal(scene.properties.get("--scene-blur"), "0px");
  assert.equal(scene.properties.get("--scene-inset"), "28px");
  assert.equal(scene.properties.get("--scene-radius"), "90px");
  heading.bounds.top = 400; scene.bounds.top = 100;
  window.events.get("scroll")(); frame();
  assert.equal(heading.properties.get("--text-fill"), "100%");
  assert.equal(fillTweens[0].duration, 2.6, "fill colour gradually after scrolling rather than jumping");
  const tweenCount = fillTweens.length;
  window.events.get("scroll")(); frame();
  assert.equal(fillTweens.length, tweenCount, "do not restart the animation when its target is unchanged");
  assert.equal(scene.properties.get("--scene-blur"), "4.5px");
  assert.ok(Number.parseFloat(scene.properties.get("--scene-radius")) < 10);
  preview.events.get("pointermove")({ clientX: 450, clientY: 400, pointerType: "mouse" });
  assert.equal(preview.properties.get("--report-tilt-x"), "-2.5deg");
  assert.equal(preview.properties.get("--report-tilt-y"), "3.5deg");
  media.matches = true;
  mediaListeners.forEach(callback => callback()); frame();
  assert.equal(scene.properties.get("--scene-blur"), "0px");
  assert.equal(scene.properties.get("--scene-radius"), "0px");
  assert.equal(preview.properties.size, 0);
  cleanup();
  assert.equal(classes.has("landing-snap"), false, "restore normal scrolling when leaving the landing page");
  assert.equal(classes.has("existing-app-class"), true);
  assert.equal(window.events.size, 0);
  assert.equal(mediaListeners.size, 0);
  assert.equal(preview.events.size, 0);
});
