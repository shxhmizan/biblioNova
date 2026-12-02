import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(readFileSync(new URL("./trending-refresh.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function setup() {
  let now = 1_000_000;
  const events = { focus: new Set(), visibilitychange: new Set() };
  const intervals = new Map();
  const timeouts = new Map();
  const requests = [];
  const updates = [];
  let timerId = 0;
  const document = {
    visibilityState: "visible",
    addEventListener: (name, callback) => events[name].add(callback),
    removeEventListener: (name, callback) => events[name].delete(callback),
  };
  const window = {
    addEventListener: (name, callback) => events[name].add(callback),
    removeEventListener: (name, callback) => events[name].delete(callback),
    setInterval: (callback, ms) => { intervals.set(++timerId, { callback, ms }); return timerId; },
    clearInterval: id => intervals.delete(id),
    setTimeout: callback => { timeouts.set(++timerId, callback); return timerId; },
    clearTimeout: id => timeouts.delete(id),
  };
  const context = {
    exports: {}, window, document, AbortController, Error,
    Date: { now: () => now },
    fetch: (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })),
  };
  vm.runInNewContext(source, context);
  const stop = context.exports.startTrendingRefresh("weekly", update => updates.push(update));
  return {
    requests, updates, intervals, timeouts, events, document, stop,
    advance: ms => { now += ms; },
    emit: name => { for (const callback of events[name]) callback(); },
    tick: () => { for (const { callback } of intervals.values()) callback(); },
    settle: async (index, body = { period: "weekly", papers: [], retrievedAt: "2026-11-21T00:00:00Z" }, ok = true) => {
      requests[index].resolve({ ok, json: async () => body });
      await new Promise(resolve => setImmediate(resolve));
    },
  };
}

test("loads immediately, refreshes every 30 minutes and skips hidden tabs", async () => {
  const s = setup();
  assert.equal(s.requests.length, 1);
  assert.equal(s.requests[0].url, "/api/trending?period=weekly");
  assert.equal(s.requests[0].options.cache, "no-store");
  assert.equal([...s.intervals.values()][0].ms, 30 * 60_000);
  assert.equal(s.updates[0].refreshing, true);
  await s.settle(0);
  assert.equal(s.updates.at(-1).feed.period, "weekly");
  s.advance(30 * 60_000);
  s.document.visibilityState = "hidden";
  s.tick();
  assert.equal(s.requests.length, 1);
  s.document.visibilityState = "visible";
  s.emit("visibilitychange");
  assert.equal(s.requests.length, 2);
  await s.settle(1);
  s.advance(30 * 60_000);
  s.tick();
  assert.equal(s.requests.length, 3);
  s.stop();
  await s.settle(2);
});

test("deduplicates focus/visibility events, overlapping requests and rapid returns", async () => {
  const s = setup();
  s.advance(60_000);
  s.emit("focus");
  assert.equal(s.requests.length, 1); // Initial request is still in flight.
  await s.settle(0);
  s.emit("focus");
  s.emit("visibilitychange");
  assert.equal(s.requests.length, 2);
  await s.settle(1);
  s.advance(20_000);
  s.emit("focus");
  assert.equal(s.requests.length, 2);
  s.stop();
});

test("reports refresh failures without replacing the previous successful feed", async () => {
  const s = setup();
  await s.settle(0);
  s.advance(30 * 60_000);
  s.tick();
  await s.settle(1, { error: "Source temporarily unavailable" }, false);
  const error = s.updates.at(-1);
  assert.equal(error.refreshing, false);
  assert.equal(error.error, "Source temporarily unavailable");
  assert.equal(Object.hasOwn(error, "feed"), false); // UI retains the last successful feed.
  s.stop();
});

test("cleanup aborts pending work, removes subscriptions and rejects late updates", async () => {
  const s = setup();
  const count = s.updates.length;
  s.stop();
  assert.equal(s.requests[0].options.signal.aborted, true);
  assert.equal(s.intervals.size, 0);
  assert.equal(s.events.focus.size, 0);
  assert.equal(s.events.visibilitychange.size, 0);
  await s.settle(0);
  assert.equal(s.updates.length, count);
  assert.equal(s.timeouts.size, 0);
});

test("a timed-out request stops refreshing and permits a later retry", async () => {
  const s = setup();
  [...s.timeouts.values()][0]();
  assert.equal(s.requests[0].options.signal.aborted, true);
  s.requests[0].reject(new Error("Request timed out"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.updates.at(-1).error, "Request timed out");
  s.advance(60_000);
  s.emit("focus");
  assert.equal(s.requests.length, 2);
  s.stop();
  await s.settle(1);
});
