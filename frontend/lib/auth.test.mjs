import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";

function load(file, globals = {}) {
  const source = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const context = { exports: {}, URL, ...globals };
  vm.runInNewContext(source, context);
  return context.exports;
}
const { safeNext } = load("./auth-navigation.ts");

test("auth redirects preserve local analysis paths and reject external destinations", () => {
  assert.equal(safeNext("/analyze/abc/report?revision=1"), "/analyze/abc/report?revision=1");
  for (const value of ["https://evil.test", "//evil.test", "/\\evil.test", "/login", "/auth/callback", "/a\nLocation: evil", null, ["/analyze"], {}]) {
    assert.equal(safeNext(value), "/analyze", String(value));
  }
});

function authClient(session = null, error = null) {
  const stored = new Map();
  const api = load("./supabase.ts", {
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-key" } },
    require: () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session }, error }) } }) }),
    crypto: webcrypto,
    localStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) },
  });
  return api;
}

test("guest requests use a persistent high entropy browser token", async () => {
  const api = authClient();
  const first = await api.authHeaders();
  const second = await api.authHeaders();
  assert.match(first["X-Guest-Token"], /^[a-f0-9]{64}$/);
  assert.equal(second["X-Guest-Token"], first["X-Guest-Token"]);
  assert.equal(first.Authorization, undefined);
  assert.notEqual((await authClient().authHeaders())["X-Guest-Token"], first["X-Guest-Token"]);
});

test("authenticated requests carry bearer identity and guest proof for saving", async () => {
  const headers = await authClient({ access_token: "verified-by-backend" }).authHeaders();
  assert.equal(headers.Authorization, "Bearer verified-by-backend");
  assert.match(headers["X-Guest-Token"], /^[a-f0-9]{64}$/);
});

test("session refresh errors stop the request rather than falling back to guest", async () => {
  await assert.rejects(authClient(null, new Error("expired")).authHeaders(), /expired/);
});
