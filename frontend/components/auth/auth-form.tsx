"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSupabase } from "@/lib/supabase";
import { safeNext } from "@/lib/auth-navigation";
import { useAuth } from "./auth-provider";
import { Turnstile } from "./turnstile";

export function AuthForm({ initialMode = "login", compact = false, next = "/analyze" }: {
  initialMode?: "login" | "signup"; compact?: boolean; next?: string;
}) {
  const router = useRouter();
  const { completeSignIn } = useAuth();
  const [mode, setMode] = React.useState<"login" | "signup" | "reset">(initialMode);
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [error, setError] = React.useState("");
  const id = React.useId();
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  const [captchaToken, setCaptchaToken] = React.useState("");
  const [captchaAttempt, setCaptchaAttempt] = React.useState(0);

  const emailReady = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const showPassword = mode !== "reset" && emailReady;
  const controlClass = compact ? "h-11 rounded-lg bg-background shadow-none" : "h-11 rounded-xl";

  function changeMode(value: typeof mode) { setMode(value); setError(""); setMessage(""); setCaptchaToken(""); setCaptchaAttempt(value => value + 1); }
  function callbackUrl() {
    return `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext(next))}`;
  }
  async function google() {
    setBusy(true); setError("");
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error("Sign-in is not configured yet. You can continue as a guest.");
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google", options: { redirectTo: callbackUrl() },
      });
      if (error) throw error;
    } catch (e) { setError(e instanceof Error ? e.message : "Google sign-in failed. Please try again."); setBusy(false); }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !emailReady || (mode !== "reset" && !password)) return;
    if (siteKey && !captchaToken) { setError("Complete human verification to continue."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error("Sign-in is not configured yet. You can continue as a guest.");
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/auth/update-password")}`,
          captchaToken: captchaToken || undefined,
        });
        if (error) throw error;
        setMessage("If this email has an account, a password reset link will arrive shortly.");
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { data: { full_name: name.trim() }, emailRedirectTo: callbackUrl(), captchaToken: captchaToken || undefined },
        });
        if (error) throw error;
        if (data.session) router.replace(await completeSignIn(next));
        else setMessage("Check your email to confirm your account, then return here to sign in. Your guest analysis stays in this browser.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken: captchaToken || undefined } });
        if (error) throw error;
        router.replace(await completeSignIn(next));
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to sign in. Please try again."); }
    finally { setBusy(false); setCaptchaToken(""); setCaptchaAttempt(value => value + 1); }
  }

  return <div className={compact ? "space-y-4" : "space-y-5"}>
    <div className={`${compact ? "space-y-2" : "space-y-3"} text-center`}>
      <Link href="/" aria-label="BiblioNova home" className="inline-flex"><BrandLogo compact className={compact ? "[&>svg]:h-6 [&>svg]:w-8" : "[&>svg]:h-8 [&>svg]:w-10"} /></Link>
      <div><h1 className={`${compact ? "text-base tracking-tight" : "text-3xl tracking-tight"} font-semibold`}>{mode === "signup" ? "Make room for your next discovery." : mode === "reset" ? "Reset your password" : compact ? "Your research, saved." : "Welcome back."}</h1>
      <p className={`${compact ? "mt-1 text-xs leading-5" : "mt-2 text-sm leading-6"} text-muted-foreground`}>{mode === "reset" ? "We’ll email you a link to choose a new password." : compact ? "Sign in to save your research." : "Save your history and return to the ideas that matter."}</p></div>
    </div>
    {mode !== "reset" && <>
      <Button variant="outline" className={`h-11 w-full ${compact ? "rounded-lg shadow-none" : "rounded-xl"}`} onClick={google} disabled={busy}>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4"><path fill="currentColor" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.32 2.98-7.36ZM12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.07v2.59A10 10 0 0 0 12 22ZM6.41 13.92A6 6 0 0 1 6.1 12c0-.67.11-1.32.31-1.92V7.49H3.07A10 10 0 0 0 2 12c0 1.61.39 3.14 1.07 4.51l3.34-2.59ZM12 5.96c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.49l3.34 2.59C7.2 7.72 9.4 5.96 12 5.96Z" /></svg>
        Continue with Google
      </Button>
      <div className="flex items-center gap-3 text-[11px] text-muted-foreground"><div className="h-px flex-1 bg-border" />or use your email<div className="h-px flex-1 bg-border" /></div>
    </>}
    <form onSubmit={submit} className="space-y-3">
      {mode === "signup" && <div className="space-y-1.5"><label htmlFor={`${id}-name`} className="text-xs font-medium">Name</label><Input id={`${id}-name`} autoComplete="name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder="Your name" className={controlClass} /></div>}
      <div className="space-y-1.5"><label htmlFor={`${id}-email`} className="text-xs font-medium">Email address</label><Input id={`${id}-email`} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@university.edu" className={controlClass} /></div>
      {showPassword && <div className="space-y-1.5"><div className="flex items-center justify-between"><label htmlFor={`${id}-password`} className="text-xs font-medium">Password</label>{mode === "login" && <button type="button" className="text-xs text-muted-foreground hover:text-primary" onClick={() => changeMode("reset")}>Forgot password?</button>}</div><Input id={`${id}-password`} type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={mode === "signup" ? 8 : 1} value={password} onChange={e => setPassword(e.target.value)} placeholder={mode === "signup" ? "At least 8 characters" : "Enter your password"} className={controlClass} /></div>}
      {siteKey && <Turnstile key={`${mode}-${captchaAttempt}`} siteKey={siteKey} onToken={setCaptchaToken} />}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {message && <p role="status" className="rounded-xl bg-primary/10 p-3 text-sm leading-6">{message}</p>}
      <Button type="submit" disabled={busy || !emailReady || (mode !== "reset" && !password) || Boolean(siteKey && !captchaToken)} className={`h-11 w-full ${compact ? "rounded-lg shadow-sm" : "rounded-xl"}`}>{busy && <Loader2 className="size-4 animate-spin" />}{mode === "signup" ? "Create account" : mode === "reset" ? "Send reset link" : "Continue with email"}{!busy && <ArrowRight className="size-4" />}</Button>
    </form>
    <p className="text-center text-xs text-muted-foreground">{mode === "login" ? "New to BiblioNova? " : "Already have an account? "}<button className="font-medium text-foreground underline-offset-4 hover:underline" onClick={() => changeMode(mode === "login" ? "signup" : "login")}>{mode === "login" ? "Create an account" : "Sign in"}</button></p>
    {!compact && <div className="border-t border-border pt-4 text-center"><Link href={safeNext(next)} className="text-sm text-muted-foreground hover:text-foreground">Continue as a guest →</Link></div>}
  </div>;
}
