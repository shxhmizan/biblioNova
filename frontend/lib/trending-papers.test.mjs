import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path, extra = {}) {
  const context = { exports: {}, URL, Date, Response, AbortSignal, ...extra };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, context);
  return context.exports;
}
const helpers = load("./trending-papers.ts");
const { trendingRequest, normalizeTrendingPapers, readSavedPapers, discoverPaperHref } = helpers;
const sourcePaper = (id, upvotes, extra = {}) => ({ paper: {
  id, upvotes, title: `Research ${id}`, summary: "An original abstract.",
  authors: [{ name: "Researcher" }], publishedAt: "2026-11-19T00:00:00Z",
  submittedOnDailyAt: "2026-11-20T00:00:00Z", ...extra,
} });

test("UTC calendar periods handle ISO week-year boundaries and never request the global sort", () => {
  for (const [day, expected] of [["2027-01-01", "2026-W53"], ["2025-12-29", "2026-W01"], ["2026-11-21", "2026-W47"]]) {
    const { url } = trendingRequest("weekly", new Date(`${day}T12:00:00Z`));
    assert.equal(new URL(url).searchParams.get("week"), expected);
    assert.equal(new URL(url).searchParams.has("sort"), false);
  }
  const now = new Date("2026-11-21T12:00:00Z");
  assert.equal(new URL(trendingRequest("monthly", now).url).searchParams.get("month"), "2026-11");
  assert.equal(new URL(trendingRequest("daily", now).url).searchParams.has("date"), false);
});

test("normalizes real feed shape, preserves missing metrics and ranks without changing source data", () => {
  const input = [sourcePaper("2611.12345", null), sourcePaper("2611.12346", 4), sourcePaper("2611.12347", 20), sourcePaper("2611.12346", 4), sourcePaper("bad/id", 900)];
  const before = JSON.stringify(input);
  const result = normalizeTrendingPapers(input);
  assert.equal(result.length, 3);
  assert.equal(result[0].id, "2611.12347");
  assert.equal(result[2].upvotes, null);
  assert.equal(result[0].abstract, "An original abstract.");
  assert.equal(result[0].featuredAt, "2026-11-20T00:00:00.000Z");
  assert.equal(result[0].authors[0], "Researcher");
  assert.equal(JSON.stringify(input), before);
  assert.throws(() => normalizeTrendingPapers({ error: "bad" }));
  assert.throws(() => normalizeTrendingPapers([{ changedSchema: true }]));
  assert.equal(normalizeTrendingPapers([]).length, 0);
});

test("daily means the latest featured edition even if the source mixes dates", () => {
  const result = normalizeTrendingPapers([
    sourcePaper("2611.12345", 1),
    sourcePaper("2611.12346", 100, { submittedOnDailyAt: "2026-11-19T00:00:00Z" }),
    sourcePaper("2611.12347", 200, { submittedOnDailyAt: null }),
  ], "daily");
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "2611.12345");
  assert.throws(() => normalizeTrendingPapers([sourcePaper("2611.12347", 200, { submittedOnDailyAt: null })], "daily"));
});

test("saved papers survive serialization and reject malformed storage and unsafe links", () => {
  const p = normalizeTrendingPapers([sourcePaper("2611.12345", 1, { githubRepo: "javascript:alert(1)", ai_keywords: ["AI"] })])[0];
  assert.equal(p.githubUrl, null);
  assert.equal(readSavedPapers(JSON.stringify([p]))[0].abstract, p.abstract);
  assert.equal(readSavedPapers(JSON.stringify([p]))[0].authors[0], "Researcher");
  assert.equal(readSavedPapers("not JSON").length, 0);
  assert.equal(readSavedPapers('{"id":"oops"}').length, 0);
  assert.equal(readSavedPapers(null).length, 0);
  const safe = normalizeTrendingPapers([sourcePaper("2611.12345", 1, { githubRepo: "https://github.com/org/repo" })])[0];
  assert.equal(safe.githubUrl, "https://github.com/org/repo");
  assert.equal(new URL(discoverPaperHref({ title: "AI & science? #1" }), "https://example.com").searchParams.get("query"), "AI & science? #1");
});

test("preserves source images and video galleries across feed and saved-paper formats", () => {
  const video = "https://cdn-uploads.huggingface.co/production/uploads/author/demo.mp4";
  const image = "https://cdn-uploads.huggingface.co/production/uploads/author/figure.png";
  const thumbnail = "https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2611.12345.png";
  const entry = sourcePaper("2611.12345", 10, { mediaUrls: [video, image] });
  entry.thumbnail = thumbnail;
  entry.mediaUrls = [video, image];
  const p = normalizeTrendingPapers([entry])[0];
  assert.equal(p.thumbnail, thumbnail);
  assert.equal(p.media.length, 2);
  assert.equal(p.media[0].type, "video");
  assert.equal(p.media[1].type, "image");
  const restored = readSavedPapers(JSON.stringify([p]))[0];
  assert.equal(restored.thumbnail, thumbnail);
  assert.equal(restored.media[0].url, video);
  const legacy = { ...p };
  delete legacy.thumbnail;
  delete legacy.media;
  assert.equal(readSavedPapers(JSON.stringify([legacy]))[0].thumbnail, null);
  assert.equal(readSavedPapers(JSON.stringify([legacy]))[0].media.length, 0);
});

test("rejects unsafe media URLs and unsupported file types without losing the paper", () => {
  const invalid = [
    "javascript:alert(1)", "http://cdn-uploads.huggingface.co/demo.mp4",
    "https://cdn-uploads.huggingface.co.attacker.test/demo.mp4",
    "https://user:password@cdn-uploads.huggingface.co/demo.mp4",
    "https://cdn-uploads.huggingface.co:8080/demo.mp4",
    "https://cdn-uploads.huggingface.co/demo.html",
    "https://cdn-uploads.huggingface.co/demo.svg",
  ];
  const entry = sourcePaper("2611.12345", 10, { mediaUrls: invalid });
  entry.thumbnail = invalid[0];
  const p = normalizeTrendingPapers([entry])[0];
  assert.equal(p.id, "2611.12345");
  assert.equal(p.thumbnail, null);
  assert.equal(p.media.length, 0);
});

test("API bounds period choices, caches public source requests, and returns useful upstream errors", async () => {
  const calls = [];
  let fail = false;
  const { GET } = load("../app/api/trending/route.ts", {
    require: () => helpers,
    fetch: async (url, options) => {
      calls.push([url, options]);
      return fail ? new Response("Rate limited", { status: 429 }) : Response.json([sourcePaper("2611.12345", 10)]);
    },
  });
  const invalid = await GET(new Request("https://example.com/api/trending?period=yearly"));
  assert.equal(invalid.status, 400);
  assert.equal(calls.length, 0);
  const response = await GET(new Request("https://example.com/api/trending?period=monthly"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).papers[0].id, "2611.12345");
  assert.equal(new URL(calls[0][0]).hostname, "huggingface.co");
  assert.equal(calls[0][1].next.revalidate, 1800);
  fail = true;
  const unavailable = await GET(new Request("https://example.com/api/trending"));
  assert.equal(unavailable.status, 502);
  assert.match((await unavailable.json()).error, /try again/);
});
