"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { X } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { safeNext } from "@/lib/auth-navigation";
import { clearReportDraftCache, hasUnsavedReportDrafts } from "@/lib/report-draft-storage";
import { api } from "@/lib/api";
import { communityRequest } from "@/lib/community";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AuthForm } from "./auth-form";

type AuthContextValue = {
  user: User | null;
  ready: boolean;
  openSignIn: (sessionId?: string) => void;
  completeSignIn: (next?: string) => Promise<string>;
  signOut: () => Promise<void>;
  profilePhoto: string | null;
  refreshProfilePhoto: () => void;
};
const AuthContext = React.createContext<AuthContextValue | null>(null);
const PENDING_SAVE = "biblionova-pending-save";

export function useAuth() {
  const value = React.useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is required");
  return value;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = React.useState<User | null>(null);
  const [ready, setReady] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(true);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [savingSession, setSavingSession] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const [photo, setPhoto] = React.useState<{ owner: string; url: string } | null>(null);
  const [photoRevision, refreshProfilePhoto] = React.useReducer(n => n + 1, 0);
  const profilePhoto = photo?.owner === user?.id ? photo?.url ?? null : null;

  React.useEffect(() => {
    const owner = user?.id;
    if (!owner) return;
    let active = true;
    let url: string | undefined;
    communityRequest("/account/photo").then(response => response.blob()).then(blob => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setPhoto({ owner, url });
    }).catch(() => { if (active) setPhoto(null); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [user?.id, photoRevision]);

  React.useEffect(() => {
    const supabase = getSupabase();
    let active = true;
    let previousUserId: string | undefined;
    const initialSession = supabase?.auth.getSession() ?? Promise.resolve({ data: { session: null } });
    initialSession.then(({ data }) => {
      if (active) {
        setDismissed(sessionStorage.getItem("biblionova-auth-dismissed") === "true");
        previousUserId = data.session?.user.id;
        setUser(data.session?.user ?? null); setReady(true);
      }
    }).catch(() => { if (active) setReady(true); });
    if (!supabase) return () => { active = false; };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (active && (event === "SIGNED_OUT" ||
          previousUserId && session && previousUserId !== session.user.id)) {
        clearReportDraftCache();
        window.location.assign("/analyze");
      }
      previousUserId = session?.user.id;
      if (active) { setUser(session?.user ?? null); setReady(true); }
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const completeSignIn = React.useCallback(async (next = "/analyze") => {
    let destination = safeNext(next);
    const pending = localStorage.getItem(PENDING_SAVE);
    if (pending) {
      const { id, next: returnTo } = JSON.parse(pending);
      if (typeof id !== "string" || !/^[a-zA-Z0-9-]+$/.test(id)) {
        localStorage.removeItem(PENDING_SAVE);
        throw new Error("Open your analysis and choose Save session again.");
      }
      await api.saveSession(id);
      localStorage.removeItem(PENDING_SAVE);
      destination = safeNext(returnTo);
      setNotice("Session saved to your history.");
      window.dispatchEvent(new Event("biblionova-session-saved"));
    }
    setDialogOpen(false);
    return destination;
  }, []);

  function dismissWelcome() {
    setDismissed(true);
    sessionStorage.setItem("biblionova-auth-dismissed", "true");
  }

  function openSignIn(sessionId?: string) {
    dismissWelcome();
    setSavingSession(Boolean(sessionId));
    if (sessionId) localStorage.setItem(PENDING_SAVE, JSON.stringify({ id: sessionId, next: pathname }));
    else localStorage.removeItem(PENDING_SAVE);
    setDialogOpen(true);
  }

  async function signOut() {
    const confirmation = hasUnsavedReportDrafts()
      ? "You have unsaved report edits in this browser. Sign out and discard those unsaved edits? Saved drafts remain in your account."
      : "Are you sure you want to sign out of BiblioNova?";
    if (!window.confirm(confirmation)) return;
    const { error } = await getSupabase()!.auth.signOut();
    if (error) { setNotice("Could not sign out. Please try again."); return; }
    localStorage.removeItem(PENDING_SAVE);
    // Clear rendered private data as soon as the account changes.
    window.location.assign("/analyze");
  }

  return <AuthContext.Provider value={{ user, ready, openSignIn, completeSignIn, signOut, profilePhoto, refreshProfilePhoto }}>
    {children}
    {notice && <div role="status" className="surface-raised fixed bottom-20 left-1/2 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-4 rounded-xl p-4 text-sm md:bottom-6">{notice}<Button variant="ghost" size="icon-sm" aria-label="Dismiss notification" onClick={() => setNotice("")}><X /></Button></div>}
    {ready && !user && !dismissed && !dialogOpen && pathname === "/analyze" && (
      <aside aria-label="Sign in to BiblioNova" className="auth-suggestion bg-card text-card-foreground shadow-lg fixed right-4 bottom-20 z-40 max-h-[75svh] w-[300px] max-w-[calc(100%-2rem)] overflow-y-auto rounded-xl border border-border p-5 md:right-6 md:bottom-6">
        <Button className="absolute top-2 right-2" variant="ghost" size="icon-sm" aria-label="Dismiss sign-in suggestion" onClick={dismissWelcome}><X /></Button>
        <AuthForm compact next={pathname} />
      </aside>
    )}
    <Dialog open={dialogOpen} onOpenChange={(open) => {
      setDialogOpen(open);
      if (!open) localStorage.removeItem(PENDING_SAVE);
    }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto rounded-2xl p-5 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{savingSession ? "Sign in to save this session" : "Welcome to BiblioNova"}</DialogTitle>
          <DialogDescription>{savingSession ? "Keep your analysis, results, and report in your private history." : "Pick up your research wherever you left off."}</DialogDescription>
        </DialogHeader>
        <AuthForm compact next={pathname} />
      </DialogContent>
    </Dialog>
  </AuthContext.Provider>;
}
