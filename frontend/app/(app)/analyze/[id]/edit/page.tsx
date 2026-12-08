"use client";
import { AnalysisPlanNotice } from "@/components/billing/analysis-plan-notice";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Save } from "lucide-react";
import { Topbar } from "@/components/layout/topbar";
import { GoalInput } from "@/components/goal-input";
import { UploadDropzone } from "@/components/upload-dropzone";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LinkButton } from "@/components/link-button";
import { api, ApiError } from "@/lib/api";
import type { SessionDraft } from "@/lib/types";
import { useAuth } from "@/components/auth/auth-provider";

export default function EditSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const router = useRouter();
  const { user, openSignIn } = useAuth();
  const [draft, setDraft] = React.useState<SessionDraft | null>(null);
  const [name, setName] = React.useState("");
  const [goal, setGoal] = React.useState("");
  const [rawBib, setRawBib] = React.useState("");
  const [filename, setFilename] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const readVersion = React.useRef(0);

  function applyDraft(value: SessionDraft) {
    setDraft(value); setName(value.name); setGoal(value.goal); setRawBib(value.raw_bib); setFilename(value.filename);
  }
  React.useEffect(() => {
    let cancelled = false;
    api.getSessionDraft(id).then((value) => { if (!cancelled) applyDraft(value); })
      .catch((err) => { if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load this draft."); });
    return () => { cancelled = true; };
  }, [id]);

  const dirty = draft && (name !== draft.name || goal !== draft.goal || rawBib !== draft.raw_bib || filename !== draft.filename);
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function replaceFile(picked: File | null) {
    const version = ++readVersion.current;
    if (!picked) { setFile(null); setRawBib(draft?.raw_bib ?? ""); setFilename(draft?.filename ?? ""); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      if (picked.size > 10_000_000) throw new Error("Choose a file smaller than 10 MB.");
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await picked.arrayBuffer());
      if (!content.trim()) throw new Error("The file is empty.");
      if (version === readVersion.current) { setFile(picked); setFilename(picked.name); setRawBib(content); }
    } catch (err) {
      setError(err instanceof TypeError ? "The file must be valid UTF-8 BibTeX." : err instanceof Error ? err.message : "Could not read file.");
    } finally { setBusy(false); }
  }

  async function save(run = false) {
    if (!draft) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const saved = await api.saveSessionDraft(id, { name: name.trim(), goal: goal.trim(), filename, raw_bib: rawBib, updated_at: draft.updated_at });
      applyDraft(saved);
      if (run) {
        await api.triggerAnalysis(id);
        router.push(`/analyze/${id}/progress`);
      } else if (!user) { openSignIn(id); }
      else { setNotice("Draft saved. You can return to it from Sessions."); }
    } catch (err) { setError(err instanceof ApiError ? err.message : "Could not save or start this draft. Please try again."); }
    finally { setBusy(false); }
  }

  return <div className="min-h-svh">
    <Topbar breadcrumb={[{ label: "Sessions", href: "/sessions" }, { label: "Edit draft" }]} status={draft ? "uploaded" : undefined} />
    <div className="mx-auto max-w-4xl space-y-6 px-5 py-10 md:px-10">
      <header><p className="font-editorial text-sm font-semibold tracking-widest text-primary">Draft session</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Continue your research brief</h1><p className="mt-2 text-sm text-muted-foreground">Edit your dataset and goal, save for later, or start analysis.</p></header>
      <AnalysisPlanNotice />
      {error && <div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{error}</div>}
      {!draft ? error ? <LinkButton href="/sessions" variant="outline">Back to Sessions</LinkButton> : <p role="status">Loading draft…</p> : <>
        <fieldset disabled={busy} className="space-y-5 disabled:opacity-70">
          <section className="space-y-3 rounded-2xl border bg-card p-5 sm:p-6">
            <label htmlFor="draft-name" className="text-sm font-medium">Session name</label>
            <Input id="draft-name" value={name} maxLength={255} onChange={(e) => setName(e.target.value)} className="h-10" />
            <p className="font-mono text-xs text-muted-foreground">#{id.slice(0, 8)} · {dirty ? "Unsaved changes" : "Saved draft"}</p>
          </section>
          <section className="space-y-4 rounded-2xl border bg-card p-5 sm:p-6">
            <h2 className="font-medium">Dataset</h2>
            <p className="text-sm text-muted-foreground">{rawBib.trim() ? filename : "This older search draft has no saved papers. Add a BibTeX file to continue."}</p>
            {rawBib === draft.raw_bib && draft.corpus_stats.valid_count !== undefined && <p className="text-xs text-muted-foreground">{draft.corpus_stats.valid_count} valid records · {draft.corpus_stats.skipped_count ?? 0} skipped</p>}
            <details><summary className="cursor-pointer text-sm text-primary">Replace dataset with a .bib file</summary><div className="mt-3"><UploadDropzone file={file} onFileChange={replaceFile} compact /></div></details>
            <details><summary className="cursor-pointer text-sm text-primary">View or edit BibTeX source</summary><label htmlFor="draft-bibtex" className="sr-only">BibTeX source</label><Textarea id="draft-bibtex" value={rawBib} maxLength={10_000_000} onChange={(e) => setRawBib(e.target.value)} className="mt-3 h-64 resize-y overflow-auto font-mono text-xs [field-sizing:fixed]" /></details>
            <p className="text-xs text-muted-foreground">Saving checks the BibTeX and reports skipped entries. Replacing the file changes only this draft.</p>
          </section>
          <section className="rounded-2xl border bg-card p-5 sm:p-6">
            <h2 className="mb-4 font-medium">Research goal</h2>
            <GoalInput value={goal} onChange={setGoal} bibtex={rawBib} action={<div className="ml-auto flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => save()} disabled={busy || !name.trim()}><Save className="size-4" /> Save draft</Button>
              <Button onClick={() => save(true)} disabled={busy || !name.trim() || !goal.trim() || !rawBib.trim()}>{busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />} Run Analysis</Button>
            </div>} />
          </section>
        </fieldset>
        {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
        {!dirty && (draft.corpus_stats.skipped?.length ?? 0) > 0 && <details className="rounded-xl border p-4 text-sm"><summary className="cursor-pointer">Review skipped records</summary><ul className="mt-3 list-disc space-y-2 pl-5">{draft.corpus_stats.skipped?.map((entry, index) => <li key={index}>{entry.key || "Unknown key"}: {entry.reason}</li>)}</ul></details>}
      </>}
    </div>
  </div>;
}
