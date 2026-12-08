"use client";
import { FeatureLock } from "@/components/billing/feature-lock";
import { usePlanAccess } from "@/lib/use-plan-access";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, ChevronDown, FileText, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeading } from "@/components/page-heading";
import {
  reportRequest,
  type AnalysisChoice,
  type Project,
  type ProjectSummary,
} from "@/lib/report-generation";

export default function ReportGeneration() {
  const router = useRouter();
  const access = usePlanAccess();
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [analyses, setAnalyses] = React.useState<AnalysisChoice[]>([]);
  const [selected, setSelected] = React.useState("");
  const [recommendation, setRecommendation] = React.useState("");
  const [direction, setDirection] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [external, setExternal] = React.useState(false);
  const [error, setError] = React.useState("");
  const [ready, setReady] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [offset, setOffset] = React.useState(0);
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    Promise.all([
      reportRequest<{ items: ProjectSummary[] }>(""),
      reportRequest<{ items: AnalysisChoice[] }>("/analyses"),
    ])
      .then(([p, a]) => {
        setProjects(p.items);
        setAnalyses(a.items);
        setSelected(params.get("analysis") || a.items[0]?.id || "");
        setRecommendation(params.get("recommendation") || "");
        setReady(true);
      })
      .catch((e) => setError(e.message));
  }, []);
  const analysis = analyses.find((a) => a.id === selected);
  async function create() {
    if (!access.has("reports")) return;
    setBusy(true);
    setError("");
    try {
      const project = await reportRequest<Project>("", "POST", {
        analysis_id: selected,
        direction: direction.slice(0, 300),
        recommendation_index:
          recommendation === "" ? null : Number(recommendation),
      });
      await reportRequest(`/${project.id}/conversation`, "POST", {
        revision: project.revision,
        text:
          direction +
          (recommendation !== ""
            ? `\nUse the selected direction: ${analysis?.recommendations[Number(recommendation)]?.topic || ""}`
            : ""),
        request_key: crypto.randomUUID(),
        consent,
        external_search: external,
      });
      router.push(`/reports/${project.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-4xl px-5 py-8 md:px-8 md:py-12">
      <PageHeading title={<>Research <em>reports</em></>} description="Turn a completed analysis into an evidence-grounded proposal." />
      {access.ready && !access.has("reports") && <FeatureLock title="Report generation requires Researcher or Lab" />}
      {error && <p role="alert" className="mb-5 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm">{error}</p>}
      {!ready && !error && <p role="status" className="py-10 text-sm text-muted-foreground">Loading your analyses and saved reports…</p>}
      {ready && access.has("reports") && analyses.length === 0 && (
        <section className="surface-raised rounded-3xl p-8 text-center">
          <BookOpen className="mx-auto mb-4 size-8 text-primary" />
          <h2 className="text-lg font-semibold">Start with an analysis</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Complete an analysis of your papers, then use its findings and sources to create a report.</p>
          <Link className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-primary" href="/analyze">Go to analysis <ArrowRight className="size-4" /></Link>
        </section>
      )}
      {ready && access.has("reports") && analyses.length > 0 && (
        <form className="surface-raised space-y-6 rounded-3xl p-5 md:p-8" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <div>
            <div className="mb-3 flex items-center gap-2 text-xs font-medium text-primary"><Sparkles className="size-4" /> Chapters 1–2 · Introduction & literature review</div>
            <h2 className="text-xl font-semibold tracking-tight">What would you like to write?</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Describe your research idea, or let the assistant suggest a direction.</p>
          </div>
          <label className="block text-sm font-medium">
            Based on your analysis
            <select aria-label="Completed analysis" disabled={busy} className="mt-2 block w-full rounded-xl border border-border bg-background px-3 py-3 text-sm font-normal" value={selected} onChange={(e) => { setSelected(e.target.value); setRecommendation(""); }}>
              {analyses.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          {analyses.length >= 30 && <Button type="button" variant="ghost" onClick={async () => {
            const more = await reportRequest<{ items: AnalysisChoice[] }>(`/analyses?offset=${analyses.length}`);
            setAnalyses((a) => [...a, ...more.items]);
          }}>Find more analyses</Button>}
          <div>
            <label htmlFor="new-report-request" className="sr-only">Your research request</label>
            <textarea id="new-report-request" aria-label="Your research request" className="block min-h-36 w-full resize-y rounded-2xl border border-border bg-background p-4 text-sm leading-7 outline-none placeholder:text-muted-foreground focus:border-primary/50 focus:ring-2 focus:ring-primary/10" rows={4} value={direction} disabled={busy} maxLength={6000} onChange={(e) => setDirection(e.target.value)} placeholder="e.g. Write a proposal about trustworthy AI in education. Focus on the research problem, related studies and evidence gaps." />
            <div className="mt-3 flex flex-wrap gap-2" aria-label="Suggested research requests">
              {[
                ["Suggest a research direction", "Choose a promising research direction from this analysis and write Chapters 1–2."],
                ["Include a conceptual figure", "Create a research proposal with suitable papers and an evidence-supported conceptual figure."],
              ].map(([label, text]) => <button type="button" disabled={busy} key={label} className="rounded-full border border-border px-3 py-2 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-foreground disabled:opacity-50" onClick={() => setDirection(text)}>{label}</button>)}
            </div>
          </div>
          <details className="group rounded-xl border border-border/70 px-4 py-3 text-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between font-medium">Research options <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
            <div className="mt-4 space-y-4 border-t pt-4">
              <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" disabled={busy} checked={external} onChange={(e) => setExternal(e.target.checked)} /><span>Find additional public sources<span className="mt-1 block text-xs leading-5 text-muted-foreground">Otherwise, the assistant starts with your existing collection.</span></span></label>
              <label className="block text-sm">Research direction (optional)
                <select aria-label="Starting recommendation" disabled={busy} className="mt-2 block w-full rounded-xl border bg-background p-3 text-sm" value={recommendation} onChange={(e) => setRecommendation(e.target.value)}>
                  <option value="">Let my request guide the direction</option>
                  {analysis?.recommendations.map((r, i) => <option key={i} value={i}>{r.topic}</option>)}
                </select>
              </label>
              <p className="text-xs text-muted-foreground">UiTM-style layout with author–date citations. You can edit the draft before exporting.</p>
            </div>
          </details>
          <label className="flex items-start gap-3 text-xs leading-5 text-muted-foreground"><input className="mt-1 shrink-0" type="checkbox" disabled={busy} checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>Allow selected research content to be sent to the AI provider, within this report’s spending limit.</span></label>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
            <p className="text-xs text-muted-foreground">Your analysis stays saved. Each report has its own draft.</p>
            <Button className="h-11 rounded-xl px-5" type="submit" disabled={busy || !selected || !consent || !direction.trim()}>{busy ? "Opening your workspace…" : "Start writing"}<ArrowRight className="size-4" /></Button>
          </div>
        </form>
      )}
      <section className="mt-10 space-y-4">
        <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Recent reports</h2><span className="text-xs text-muted-foreground">Saved automatically</span></div>
        {ready && !projects.length && <p className="rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">Your reports will appear here. Come back any time to continue writing.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {projects.map((p) => <Link key={p.id} href={`/reports/${p.id}`} className="surface-raised group flex gap-3 rounded-2xl p-5 transition-colors hover:border-primary/40"><FileText className="mt-1 size-5 shrink-0 text-primary" /><div className="min-w-0"><h3 className="line-clamp-2 text-sm font-medium">{p.title || "Untitled research proposal"}</h3><p className="mt-2 text-xs text-muted-foreground">Revision {p.revision} · {new Date(p.updated_at).toLocaleDateString()}</p></div><ArrowRight className="ml-auto mt-1 size-4 shrink-0 text-muted-foreground group-hover:text-primary" /></Link>)}
        </div>
        {projects.length >= 30 && <Button type="button" variant="outline" onClick={async () => { const next = offset + 30; const result = await reportRequest<{ items: ProjectSummary[] }>(`?offset=${next}`); setProjects((p) => [...p, ...result.items]); setOffset(next); }}>Load more reports</Button>}
      </section>
    </div>
  );
}
