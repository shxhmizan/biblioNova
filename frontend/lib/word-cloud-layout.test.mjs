import assert from "node:assert/strict";
import { test } from "node:test";
import { cloudHeight, layoutWordCloud, normalizeCloudWords } from "./word-cloud-layout.ts";

const measure = (text, size) => text.length * size * 0.54;
const military = ["ai", "military", "agentic", "agent", "intelligence", "agents", "war", "enabled", "wireless"]
  .map((text, i) => ({ text, weight: [270, 138, 121, 90, 48, 72, 49, 11, 11][i] }));

function assertFits(words, width, height) {
  for (const word of words) {
    assert.ok(word.x >= 0 && word.y >= 0);
    assert.ok(word.x + word.width <= width + 0.01);
    assert.ok(word.y + word.height <= height + 0.01);
    assert.ok(word.fontSize >= 12);
  }
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
    const a = words[i], b = words[j];
    assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x ||
      a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.text} overlaps ${b.text}`);
  }
}

test("nine terms use larger type and compact bounds on desktop and mobile", () => {
  for (const width of [280, 480, 900, 1400]) {
    const height = cloudHeight(width, military.length);
    const placed = layoutWordCloud(military, width, height, measure);
    assert.equal(placed.length, military.length);
    assertFits(placed, width, height);
    const right = Math.max(...placed.map(w => w.x + w.width));
    const left = Math.min(...placed.map(w => w.x));
    assert.ok((right - left) / width > 0.7, `cloud too narrow at ${width}px`);
    if (width >= 900) assert.ok(Math.max(...placed.map(w => w.fontSize)) > 80);
  }
});

test("layout is deterministic and does not mutate data or frequencies", () => {
  const snapshot = structuredClone(military);
  const first = layoutWordCloud(military, 900, 230, measure);
  assert.deepEqual(first, layoutWordCloud([...military].reverse(), 900, 230, measure));
  assert.deepEqual(military, snapshot);
  for (const word of first) assert.equal(word.weight, military.find(w => w.text === word.text).weight);
});

test("dense clouds pack all 50 terms without overlaps", () => {
  const words = Array.from({ length: 50 }, (_, i) => ({ text: `research topic ${i}`, weight: 60 - i }));
  const placed = layoutWordCloud(words, 900, 340, measure);
  assert.equal(placed.length, words.length);
  assertFits(placed, 900, 340);
});

test("empty, single-word, invalid, duplicate, and unplaceable input is handled", () => {
  assert.deepEqual(layoutWordCloud([], 500, 200, measure), []);
  assert.deepEqual(layoutWordCloud(military, 0, 200, measure), []);
  assert.deepEqual(normalizeCloudWords([
    { text: "  artificial   intelligence ", weight: 4 },
    { text: "Artificial intelligence", weight: 3 },
    { text: "", weight: 2 }, { text: "bad", weight: NaN }, { text: "zero", weight: 0 },
  ]), [{ text: "artificial intelligence", weight: 4 }]);
  const single = layoutWordCloud([{ text: "artificial intelligence", weight: 2 }], 280, 150, measure);
  assert.equal(single.length, 1);
  assertFits(single, 280, 150);
  assert.equal(layoutWordCloud([{ text: "x".repeat(1000), weight: 2 }], 100, 100, measure).length, 0);
});
