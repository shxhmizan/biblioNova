"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Bookmark, LogIn } from "lucide-react";
import { api, API_MODE } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { useAuth } from "./auth-provider";

export function GuestBanner() {
  const { user, ready, openSignIn } = useAuth();
  const pathname = usePathname();
  const sessionId = pathname.match(/^\/analyze\/([^/]+)/)?.[1];
  const isAnalysisPage = /^\/analyze\/[^/]+(?:\/(?:progress|report))?\/?$/.test(pathname);
  const [saved, setSaved] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let active = true;
    function load() {
      if (sessionId && user) api.getSession(sessionId).then(s => { if (active) setSaved(Boolean(s.is_saved)); }).catch(() => {});
    }
    load();
    window.addEventListener("biblionova-session-saved", load);
    return () => { active = false; window.removeEventListener("biblionova-session-saved", load); };
  }, [sessionId, user]);
  async function save() {
    if (!user) { openSignIn(sessionId); return; }
    setBusy(true); setError("");
    try { await api.saveSession(sessionId!); setSaved(true); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save. Please try again."); }
    finally { setBusy(false); }
  }
  if (!ready || !isAnalysisPage) return null;
  if (user && saved) return <div className="mx-auto flex w-full max-w-7xl justify-end px-4 pt-3 md:px-6"><span role="status" className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/5 px-3 py-1 text-xs text-muted-foreground"><span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />Saved</span></div>;
  return <div className="mx-auto w-full max-w-7xl px-4 pt-5 md:px-6"><div className="surface-raised flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm sm:px-5">
    <p className="flex items-center gap-2.5">{user ? <Bookmark className="size-4 text-primary" /> : <LogIn className="size-4 text-primary" />}<span>{user ? "Save this guest session to your private history." : "Sign in to save your history and access more features."}</span></p>
    <Button onClick={sessionId ? save : () => openSignIn()} disabled={busy || API_MODE === "mock" && Boolean(user)} className="rounded-xl px-4">{busy ? "Saving…" : sessionId ? "Save session" : "Sign in"}</Button>
    {error && <p role="alert" className="w-full text-xs text-destructive">{error}</p>}
  </div></div>;
}

export function AccountButton({ collapsed = false, showSignOut = true }: { collapsed?: boolean; showSignOut?: boolean }) {
  const { user, ready, openSignIn, signOut } = useAuth();
  const [busy, setBusy] = React.useState(false);
  const profileName = user?.user_metadata?.full_name;
  const name = typeof profileName === "string" && profileName.trim()
    ? profileName : user?.email?.split("@")[0] || "Researcher";
  return user ? <div className="min-w-0 text-xs"><p className="max-w-32 truncate font-medium" title={name}>{collapsed ? name[0]?.toUpperCase() : name}</p>{showSignOut && <button disabled={busy} onClick={async () => { setBusy(true); try { await signOut(); } finally { setBusy(false); } }} className="mt-1 text-muted-foreground hover:text-foreground">{busy ? "Signing out…" : "Sign out"}</button>}</div> : <Button variant="ghost" size={collapsed ? "icon" : "sm"} disabled={!ready} aria-label="Sign in" title="Sign in" onClick={() => openSignIn()}><LogIn className="size-4" />{!collapsed && "Sign in"}</Button>;
}
