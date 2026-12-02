"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function UpdatePassword() {
  const { user, ready } = useAuth();
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const { error } = await getSupabase()!.auth.updateUser({ password });
    if (error) { setError(error.message); setBusy(false); }
    else router.replace("/analyze");
  }
  return <main className="app-canvas flex min-h-svh items-center justify-center px-6"><section className="surface-raised w-full max-w-sm space-y-5 rounded-2xl p-8"><h1 className="text-2xl font-semibold">Choose a new password</h1>{!ready ? <p>Checking your reset link…</p> : !user ? <p className="text-sm text-muted-foreground">Open the reset link from your email, or <Link href="/login" className="underline">request a new one</Link>.</p> : <form className="space-y-4" onSubmit={submit}><label htmlFor="new-password" className="text-sm">New password</label><Input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={e => setPassword(e.target.value)} className="h-11" />{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button type="submit" disabled={busy} className="h-11 w-full">{busy ? "Updating…" : "Update password"}</Button></form>}</section></main>;
}
