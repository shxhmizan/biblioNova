import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = ts.transpileModule(readFileSync(new URL("../components/auth/auth-form.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function elements(node) {
  if (!node || typeof node !== "object") return [];
  return [node, ...[node.props?.children].flat(Infinity).flatMap(elements)];
}
function setup(mode, siteKey = "test-site-key") {
  let cursor = 0;
  const values = [], calls = [];
  const Turnstile = () => null;
  const Input = () => null;
  const context = { exports: {}, process: { env: { NEXT_PUBLIC_TURNSTILE_SITE_KEY: siteKey } }, window: { location: { origin: "http://localhost:3000" } }, require: id => {
    if (id === "react") return { useState: initial => { const index = cursor++; if (!(index in values)) values[index] = initial; return [values[index], value => { values[index] = typeof value === "function" ? value(values[index]) : value; }]; }, useId: () => "auth" };
    if (id === "next/navigation") return { useRouter: () => ({ replace() {} }) };
    if (id === "./auth-provider") return { useAuth: () => ({ completeSignIn: async () => "/analyze" }) };
    if (id === "./turnstile") return { Turnstile };
    if (id === "@/components/ui/input") return { Input };
    if (id === "@/lib/auth-navigation") return { safeNext: value => value };
    if (id === "@/lib/supabase") return { getSupabase: () => ({ auth: Object.fromEntries(["signInWithPassword", "signUp", "resetPasswordForEmail"].map(method => [method, async (...args) => { calls.push([method, args]); return { data: { session: null }, error: new Error("Fixture rejection") }; }])) }) };
    if (id === "next/link") return { default: () => null };
    if (id.startsWith("@/components")) return new Proxy({}, { get: () => () => null });
    return require(id);
  } };
  vm.runInNewContext(source, context);
  const render = () => { cursor = 0; return elements(context.exports.AuthForm({ initialMode: mode })); };
  const change = (suffix, value) => render().find(element => element.type === Input && element.props.id === `auth-${suffix}`).props.onChange({ target: { value } });
  const submit = () => render().find(element => element.type === "form").props.onSubmit({ preventDefault() {} });
  return { render, change, submit, calls, Turnstile };
}
for (const mode of ["login", "signup", "reset"]) {
  test(`${mode} requires human verification and sends a fresh token to Supabase`, async () => {
    const form = setup(mode === "reset" ? "login" : mode);
    form.change("email", "user@example.com");
    form.change("password", "password123");
    if (mode === "reset") form.render().find(element => element.type === "button" && element.props.children === "Forgot password?").props.onClick();
    await form.submit();
    assert.equal(form.calls.length, 0, "missing captcha must not reach Supabase");
    const widget = () => form.render().find(element => element.type === form.Turnstile);
    widget().props.onToken("verified-token");
    const key = widget().key;
    await form.submit();
    assert.equal(form.calls.length, 1);
    const [method, args] = form.calls[0];
    assert.equal(method, mode === "login" ? "signInWithPassword" : mode === "signup" ? "signUp" : "resetPasswordForEmail");
    assert.equal(mode === "reset" ? args[1].captchaToken : args[0].options.captchaToken, "verified-token");
    assert.notEqual(widget().key, key, "consumed token must remount the widget");
    await form.submit();
    assert.equal(form.calls.length, 1);
  });
}
test("unconfigured captcha does not display a fake verification widget", () => {
  const form = setup("login", "");
  assert.equal(form.render().some(element => element.type === form.Turnstile), false);
});
