"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, FileText, Upload, Users } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { Topbar } from "@/components/layout/topbar";
import { PageHeading } from "@/components/page-heading";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SessionListItem } from "@/lib/types";
import { api, API_BASE_URL } from "@/lib/api";
import { communityRequest, type HubPost } from "@/lib/community";

export default function BiblioHubPage() {
  const { user, ready, openSignIn } = useAuth();
  const [posts, setPosts] = useState<HubPost[]>([]);
  const [selected, setSelected] = useState<HubPost | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [consent, setConsent] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async (offset = 0, signal?: AbortSignal) => {
    try {
      const result = await (await communityRequest(`/bibliohub?offset=${offset}`, { signal })).json() as { items: HubPost[]; has_more: boolean };
      if (signal?.aborted) return;
      setPosts(previous => offset ? [...previous, ...result.items] : result.items);
      setHasMore(result.has_more);
    } catch (e) { if (!signal?.aborted) setError(e instanceof Error ? e.message : "Could not load analyses."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    communityRequest("/bibliohub", { signal: controller.signal })
      .then(response => response.json())
      .then((result: { items: HubPost[]; has_more: boolean }) => {
        if (!controller.signal.aborted) { setPosts(result.items); setHasMore(result.has_more); }
      })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load analyses."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [ready, user?.id]);

  useEffect(() => {
    if (!uploadOpen || !sessionId) return;
    const controller = new AbortController();
    let url: string | undefined;
    communityRequest(`/bibliohub/sessions/${sessionId}/preview`, { signal: controller.signal })
      .then(response => response.blob())
      .then(blob => { if (!controller.signal.aborted) { url = URL.createObjectURL(blob); setPreview(url); } })
      .catch(e => { if (!controller.signal.aborted) setUploadError(e instanceof Error ? e.message : "Could not preview analysis."); })
      .finally(() => { if (!controller.signal.aborted) setPreviewLoading(false); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [uploadOpen, sessionId]);

  async function openUpload() {
    if (!user) { openSignIn(); return; }
    setSessionId(""); setPreview(null); setConsent(false); setUploadError(""); setUploadOpen(true); setSessionsLoading(true);
    try { setSessions((await api.listSessions()).filter(session => session.status === "completed")); }
    catch (e) { setUploadError(e instanceof Error ? e.message : "Could not load your past sessions."); }
    finally { setSessionsLoading(false); }
  }

  return <div className="min-h-svh">
    <Topbar breadcrumb={[{ label: "BiblioHub" }]} />
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-10 md:px-6">
      <PageHeading title={<>Biblio<em>Hub</em></>} description="Explore bibliometric analyses shared by the community, and share the process behind your own research." />
      <div className="flex justify-end">
        <Button onClick={() => void openUpload()} disabled={!ready}><Upload aria-hidden="true" className="size-4" />Share past analysis</Button>
      </div>
      <section aria-labelledby="community-heading" className="space-y-5">
        <div><h2 id="community-heading" className="flex items-center gap-2 text-lg font-semibold"><Users aria-hidden="true" className="size-5 text-primary" />Community analyses</h2><p className="mt-2 text-sm text-muted-foreground">Open a card to read the analysis. Community contributions should be reviewed before reuse.</p></div>
        {error && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{error}<Button variant="outline" disabled={loading} onClick={() => { setLoading(true); setError(""); void load(); }}>Retry</Button></div>}
        {message && <p role="status" className="text-sm text-primary">{message}</p>}
        {!loading && !error && posts.length === 0 && <div className="rounded-2xl border border-dashed border-border px-6 py-16 text-center"><FileText aria-hidden="true" className="mx-auto size-9 text-primary/70" /><h3 className="mt-5 text-lg font-medium">Be the first to share an analysis</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Choose a completed analysis from your past sessions using Share past analysis above.</p></div>}
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {posts.map(post => <button key={post.id} type="button" onClick={() => { setError(""); setSelected(post); }} className="surface-raised group flex min-h-56 min-w-0 flex-col rounded-2xl p-6 text-left transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-ring">
            <div className="flex items-center justify-between gap-3"><span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText aria-hidden="true" className="size-5" /></span><ArrowUpRight aria-hidden="true" className="size-4 text-muted-foreground group-hover:text-primary" /></div>
            <h3 className="mt-5 line-clamp-2 break-words text-base font-semibold">{post.title}</h3>
            <p className="mt-2 line-clamp-2 break-words text-sm leading-6 text-muted-foreground">{post.summary}</p>
            <div className="mt-auto flex flex-wrap justify-between gap-2 pt-6 text-xs text-muted-foreground"><span>{post.file_type === "application/pdf" ? "PDF analysis" : "Research workflow"}</span><span>{post.is_owner ? "Your upload" : "Community"}</span></div>
          </button>)}
        </div>
        {loading && <p role="status" className="text-sm text-muted-foreground">Loading analyses…</p>}
        {hasMore && <Button variant="outline" disabled={loading} onClick={() => { setLoading(true); void load(posts.length); }}>Load more analyses</Button>}
      </section>
    </main>

    <Dialog open={uploadOpen} onOpenChange={open => { if (!busy) setUploadOpen(open); }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Share a past analysis</DialogTitle><DialogDescription>Choose a completed session and review its analysis snapshot before publishing. The original session stays private and unchanged.</DialogDescription></DialogHeader>
        <form className="space-y-5" onSubmit={async e => {
          e.preventDefault(); if (!sessionId || !preview || !consent || busy) return;
          setBusy(true); setUploadError(""); setMessage("");
          try {
            const post = await (await communityRequest(`/bibliohub/sessions/${sessionId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ consent: true }) })).json() as HubPost;
            setPosts(previous => [post, ...previous]); setUploadOpen(false); setMessage("Your analysis snapshot is now public on BiblioHub.");
          } catch (e) { setUploadError(e instanceof Error ? e.message : "Could not share your analysis."); }
          finally { setBusy(false); }
        }}>
          {sessionsLoading ? <p role="status" className="text-sm text-muted-foreground">Loading past analyses…</p> : sessions.length === 0 ? <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">No completed analyses are available. Complete and save an analysis to share it here.</p> : <fieldset disabled={busy} className="max-h-52 space-y-2 overflow-auto"><legend className="mb-3 text-sm font-medium">Your completed sessions</legend>{sessions.map(session => <label key={session.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${sessionId === session.id ? "border-primary bg-primary/5" : "border-border"}`}><input type="radio" name="past-session" value={session.id} checked={sessionId === session.id} className="mt-1 accent-primary" onChange={() => { setSessionId(session.id); setPreview(null); setPreviewLoading(true); setConsent(false); setUploadError(""); }} /><span className="min-w-0"><span className="block truncate text-sm font-medium">{session.name}</span><span className="mt-1 block text-xs text-muted-foreground">{new Date(session.created_at).toLocaleDateString()}</span></span></label>)}</fieldset>}
          {previewLoading && <p role="status" className="text-sm text-muted-foreground">Preparing preview from your saved results…</p>}
          {preview && <iframe title="Preview of the analysis to be shared" src={preview} className="h-[40svh] min-h-64 w-full rounded-xl border border-border" />}
          {sessionId && <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1 accent-primary" required checked={consent} disabled={busy || !preview} onChange={e => setConsent(e.target.checked)} /><span>I have reviewed this snapshot and agree to make it public. It includes the research objective, dataset summary, methods and saved findings.</span></label>}
          {uploadError && <p role="alert" className="text-sm text-destructive">{uploadError}</p>}
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" disabled={busy} onClick={() => setUploadOpen(false)}>Cancel</Button><Button type="submit" disabled={busy || !sessionId || !preview || !consent}>{busy ? "Publishing…" : "Publish analysis"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open) setSelected(null); }}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-5xl">
        {selected && <>
          <DialogHeader><DialogTitle className="break-words pr-4">{selected.title}</DialogTitle><DialogDescription className="break-words">{selected.summary}</DialogDescription></DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <p className="text-xs text-muted-foreground">Shared {new Date(selected.created_at).toLocaleDateString()} · {selected.is_owner ? "Your analysis" : "Community contribution"}</p>
          {selected.file_type === "application/pdf" ? <iframe title={`Analysis: ${selected.title}`} src={`${API_BASE_URL}/bibliohub/${selected.id}/file`} className="h-[60svh] min-h-80 w-full rounded-xl border border-border" /> : <pre className="max-h-[60svh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-muted/50 p-5 text-sm leading-7">{selected.workflow}</pre>}
          <div className="flex flex-wrap justify-between gap-3">
            {selected.filename && <a href={`${API_BASE_URL}/bibliohub/${selected.id}/file`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline" })}>Open analysis file <ArrowUpRight aria-hidden="true" className="size-4" /></a>}
            {selected.is_owner && user && <Button variant="destructive" disabled={busy} onClick={async () => {
              if (!window.confirm("Remove this analysis from the public community?")) return;
              setBusy(true); setError("");
              try { await communityRequest(`/bibliohub/${selected.id}`, { method: "DELETE" }); setPosts(previous => previous.filter(p => p.id !== selected.id)); setSelected(null); setMessage("Analysis removed from BiblioHub."); }
              catch (e) { setError(e instanceof Error ? e.message : "Could not remove analysis."); }
              finally { setBusy(false); }
            }}>Remove from BiblioHub</Button>}
          </div>
        </>}
      </DialogContent>
    </Dialog>
  </div>;
}
