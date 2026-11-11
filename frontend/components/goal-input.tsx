"use client";

import * as React from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { GoalSuggestionResponse } from "@/lib/types";

export function GoalInput({ value, onChange, file, bibtex = "", action }: {
  value: string;
  onChange: (value: string) => void;
  file?: File;
  bibtex?: string;
  action?: React.ReactNode;
}) {
  const source = file ?? bibtex;
  const [pending, setPending] = React.useState(false);
  const [result, setResult] = React.useState<{ source: File | string; data?: GoalSuggestionResponse; error?: string } | null>(null);
  const current = result?.source === source ? result : null;

  async function suggest() {
    setPending(true);
    setResult(null);
    try {
      if (file && file.size > 10_000_000) throw new Error("Choose a file smaller than 10 MB for AI goal suggestions.");
      const rawBib = file ? new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()) : bibtex;
      const data = await api.suggestGoals(rawBib);
      setResult({ source, data });
    } catch (err) {
      setResult({ source, error: err instanceof ApiError ? err.message : err instanceof TypeError ? "Could not read the file as UTF-8 or reach the server. You can write your own goal." : err instanceof Error ? err.message : "Could not generate goals. You can write your own goal." });
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <Textarea aria-label="Research goal" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Describe what you want to investigate in your papers, or ask AI to suggest a goal below."
        className="min-h-36 resize-none bg-card/35 p-3 leading-relaxed" maxLength={2000} />
      <div className="mt-1.5 text-xs text-muted-foreground">{value.length} characters</div>
      <div className="mt-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" onClick={suggest} disabled={pending || !source}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {pending ? "Reading your corpus…" : current?.data ? "Generate again" : "Suggest goals from my papers"}
        </Button>
        {action}
        </div>
        {current?.error && <p role="alert" className="text-sm text-destructive">{current.error}</p>}
        {current?.data && <div className="motion-panel space-y-3" aria-live="polite">
          <p className="text-xs text-muted-foreground">Based on {current.data.record_count} valid records, with {current.data.sampled_count} sampled titles and available abstracts. {current.data.abstracts_available} records have abstracts. {current.data.skipped_count > 0 && `${current.data.skipped_count} invalid or duplicate entries were skipped.`}</p>
          {current.data.suggestions.map((suggestion, index) => (
            <button key={index} type="button" onClick={() => onChange(suggestion.goal)} aria-pressed={value === suggestion.goal}
              className={`w-full space-y-2 rounded-xl border p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring ${value === suggestion.goal ? "border-primary bg-primary/5" : "border-border bg-card/65"}`}>
              <span className="block text-sm font-semibold text-foreground">{suggestion.title}</span>
              <span className="block text-sm text-foreground">{suggestion.goal}</span>
              <span className="block text-xs text-muted-foreground">{suggestion.reason}</span>
              <span className="block break-words text-[11px] text-muted-foreground">Supporting records: {suggestion.supporting_record_ids.join(", ")}</span>
              <span className="block text-xs font-medium text-primary">Use this goal →</span>
            </button>
          ))}
        </div>}
      </div>
    </div>
  );
}
