"use client";
import * as React from "react";
import { use } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { api, ApiError } from "@/lib/api";
import type { ReportDraft } from "@/lib/types";

export default function ReportEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params); const router = useRouter();
  const [draft, setDraft] = React.useState<ReportDraft | null>(null);
  const [state, setState] = React.useState("Loading draft..."); const [conflict, setConflict] = React.useState(false);
  const [suggestions, setSuggestions] = React.useState<Record<string, string>>({});
  React.useEffect(() => { api.getReportDraft(id).then(setDraft).then(() => setState("Saved")).catch(() => api.prepareReport(id).then(setDraft).then(() => setState("Saved"))); }, [id]);
  const save = React.useCallback(async () => {
    if (!draft) return; setState("Saving...");
    try { const saved = await api.saveReportDraft(id, draft); setDraft(saved); setState("Saved"); setConflict(false); }
    catch (e) { setState(e instanceof ApiError && e.status === 409 ? "Changed in another tab" : "Save failed; your edits are still here"); setConflict(e instanceof ApiError && e.status === 409); }
  }, [draft, id]);
  React.useEffect(() => { if (!draft) return; const timer = setTimeout(save, 800); return () => clearTimeout(timer); }, [draft?.title, draft?.author, JSON.stringify(draft?.content), JSON.stringify(draft?.included_sections), save]);
  async function exportPdf() { await save(); if (!draft || conflict) return; const result = await api.exportReport(id, draft.revision + 1); window.open(`${process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000"}${result.url}`, "_blank"); }
  async function improve(key: string) { try { const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000"}/sessions/${id}/report/rewrite`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ section: key, text: draft?.content[key] ?? "" }) }); if (!response.ok) throw new Error(); const data = await response.json(); setSuggestions(s => ({...s, [key]: data.suggestion})); } catch { setState("Writing suggestion failed; your draft is unchanged"); } }
  if (!draft) return <main className="p-8 text-sm text-muted-foreground">{state}</main>;
  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 md:px-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">Research report</h1><p className="text-sm text-muted-foreground">{state}{conflict && " - reload to resolve the conflict"}</p></div><div className="flex gap-2"><Button variant="outline" onClick={() => router.back()}>Back to results</Button><Button disabled={conflict || state === "Saving..."} onClick={exportPdf}>Export PDF</Button></div></div>
    <div className="surface-raised grid gap-4 rounded-xl p-5 md:grid-cols-2"><label className="text-sm">Title<Input value={draft.title} onChange={e => setDraft({...draft, title:e.target.value})}/></label><label className="text-sm">Author<Input value={draft.author} onChange={e => setDraft({...draft, author:e.target.value})}/></label></div>
    <div className="surface-raised rounded-xl p-5"><h2 className="mb-3 font-medium">Included sections</h2><div className="flex flex-wrap gap-4">{draft.available_sections.map(key => <label key={key} className="flex items-center gap-2 text-sm"><Checkbox checked={draft.included_sections.includes(key)} onCheckedChange={checked => setDraft({...draft, included_sections: checked ? [...draft.included_sections, key] : draft.included_sections.filter(x => x !== key)})}/>{key.replace("_", " ")}</label>)}</div></div>
    {draft.available_sections.map(key => <section key={key} className="surface-raised rounded-xl p-5"><div className="mb-2 flex items-center justify-between"><h2 className="font-medium capitalize">{key.replace("_", " ")}</h2><Button variant="outline" size="sm" onClick={() => improve(key)}>Improve writing</Button></div><Textarea aria-label={`${key} narrative`} className="min-h-36" value={draft.content[key] ?? ""} onChange={e => setDraft({...draft, content:{...draft.content, [key]:e.target.value}})}/>{suggestions[key] && <div className="mt-3 rounded-md border p-3 text-sm"><p className="mb-2">Suggestion: {suggestions[key]}</p><Button size="sm" onClick={() => { setDraft({...draft, content:{...draft.content, [key]:suggestions[key]}}); setSuggestions(s => { const n={...s}; delete n[key]; return n; }); }}>Accept suggestion</Button><Button variant="ghost" size="sm" onClick={() => setSuggestions(s => { const n={...s}; delete n[key]; return n; })}>Discard</Button></div>}</section>)}
  </main>;
}
