"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { useAuth } from "@/components/auth/auth-provider";

export default function AuthCallback() {
  const router = useRouter();
  const { completeSignIn } = useAuth();
  const started = React.useRef(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function finish() {
      const params = new URLSearchParams(window.location.search);
      if (params.has("error")) throw new Error("Sign-in was cancelled or the link expired. Please try again.");
      const supabase = getSupabase();
      if (!supabase) throw new Error("Sign-in is not configured.");
      // getSession waits for the SDK's PKCE callback exchange before returning.
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) throw new Error("This sign-in link expired or was opened in a different browser. Please sign in again.");
      if (params.get("next") === "/auth/update-password") {
        router.replace("/auth/update-password");
        return;
      }
      router.replace(await completeSignIn(params.get("next") ?? "/analyze"));
    }
    finish().catch(e => setError(e instanceof Error ? e.message : "Sign-in could not be completed."));
  }, [completeSignIn, router]);
  return <main className="app-canvas flex min-h-svh items-center justify-center px-6"><div className="surface-raised max-w-md space-y-5 rounded-2xl p-8 text-center">{error ? <><h1 className="text-xl font-semibold">Let’s try that again</h1><p role="alert" className="text-sm leading-6 text-muted-foreground">{error}</p><Link href="/login" className="text-sm text-primary underline">Return to sign in</Link></> : <><Loader2 className="mx-auto size-6 animate-spin text-primary" /><h1 className="text-xl font-semibold">Finishing your sign-in…</h1><p className="text-sm text-muted-foreground">Bringing you back to your research.</p></>}</div></main>;
}
