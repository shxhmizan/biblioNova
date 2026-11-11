"use client";

import * as React from "react";
import { ArrowRight, CalendarDays, Layers, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { MAX_SEARCH_RESULTS, MIN_SEARCH_RESULTS, resultLimitError, yearRangeError } from "@/lib/paper-search-options";

const EXAMPLES = ["agentic AI in healthcare", "virtual reality in education", "sustainable energy systems", "large language model evaluation"];
const LIMITS = [100, 500, 1000, 5000];

function QueryInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [focused, setFocused] = React.useState(false);
  const [example, setExample] = React.useState("");
  React.useEffect(() => {
    if (focused || value) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: ReturnType<typeof setTimeout>;
    let index = 0, position = 0, deleting = false;
    function tick() {
      if (preference.matches) return;
      if (document.hidden) { timer = setTimeout(tick, 1000); return; }
      position += deleting ? -1 : 1;
      setExample(EXAMPLES[index].slice(0, position));
      let delay = deleting ? 30 : 65;
      if (position === EXAMPLES[index].length) { deleting = true; delay = 1800; }
      else if (position === 0) { deleting = false; index = (index + 1) % EXAMPLES.length; delay = 300; }
      timer = setTimeout(tick, delay);
    }
    function restart() {
      clearTimeout(timer);
      index = 0; position = 0; deleting = false;
      if (!preference.matches) timer = setTimeout(tick, 150);
    }
    restart();
    preference.addEventListener("change", restart);
    return () => { clearTimeout(timer); preference.removeEventListener("change", restart); };
  }, [focused, value]);
  return <div className="relative">
    <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-4 size-5 text-muted-foreground" />
    <Input id="research-query" aria-label="Research area" maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} placeholder={focused ? "What would you like to research?" : ""} className="h-14 rounded-xl bg-background/60 pl-12 pr-4 text-sm shadow-none focus-visible:bg-card" />
    {!value && !focused && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-12 right-4 flex min-w-0 items-center overflow-hidden text-sm text-muted-foreground">
      <span className="truncate motion-reduce:hidden">Try “{example}<span className="typing-caret" />”</span>
      <span className="hidden truncate motion-reduce:block">Try “{EXAMPLES[0]}”</span>
    </div>}
  </div>;
}

export function PaperSearchForm({ query, onQueryChange, yearFrom, onYearFromChange, yearTo, onYearToChange, maxResults, onMaxResultsChange, onSearch, canSearch }: {
  query: string; onQueryChange: (value: string) => void;
  yearFrom: string; onYearFromChange: (value: string) => void;
  yearTo: string; onYearToChange: (value: string) => void;
  maxResults: number; onMaxResultsChange: (value: number) => void;
  onSearch: () => void; canSearch: boolean;
}) {
  const currentYear = new Date().getFullYear();
  const rangeError = yearRangeError(yearFrom, yearTo);
  const limitError = resultLimitError(maxResults);
  const presets = [
    { label: "Any time", from: "", to: "" },
    { label: "Last 5 years", from: String(currentYear - 4), to: String(currentYear) },
    { label: "Last 10 years", from: String(currentYear - 9), to: String(currentYear) },
  ];
  return <form onSubmit={(event) => { event.preventDefault(); if (canSearch && !rangeError && !limitError) onSearch(); }} className="space-y-6">
    <QueryInput value={query} onChange={onQueryChange} />
    <div className="rounded-xl border border-border/80 bg-background/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-medium"><CalendarDays className="size-4 text-muted-foreground" />Publication period <span className="text-xs font-normal text-muted-foreground">Optional</span></h3>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Publication period presets">
          {presets.map((preset) => <button key={preset.label} type="button" aria-pressed={yearFrom === preset.from && yearTo === preset.to} onClick={() => { onYearFromChange(preset.from); onYearToChange(preset.to); }} className={`rounded-md px-2.5 py-1 text-xs transition-colors ${yearFrom === preset.from && yearTo === preset.to ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted"}`}>{preset.label}</button>)}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="space-y-1.5"><label htmlFor="year-from" className="text-xs text-muted-foreground">Start year</label><Input id="year-from" type="number" inputMode="numeric" min={1900} max={2100} step={1} value={yearFrom} onChange={(e) => onYearFromChange(e.target.value)} placeholder="Any year" aria-invalid={!!rangeError} aria-describedby={rangeError ? "year-error" : undefined} className="h-10 bg-card shadow-none" /></div>
        <div className="space-y-1.5"><label htmlFor="year-to" className="text-xs text-muted-foreground">End year</label><Input id="year-to" type="number" inputMode="numeric" min={1900} max={2100} step={1} value={yearTo} onChange={(e) => onYearToChange(e.target.value)} placeholder="Present" aria-invalid={!!rangeError} aria-describedby={rangeError ? "year-error" : undefined} className="h-10 bg-card shadow-none" /></div>
      </div>
      {rangeError && <p id="year-error" role="alert" className="mt-2 text-xs text-destructive">{rangeError}</p>}
    </div>
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor="paper-limit" className="flex items-center gap-2 text-sm font-medium"><Layers className="size-4 text-muted-foreground" />Result limit</label>
        <div className="flex items-center gap-2">
          <Input id="paper-limit" type="number" inputMode="numeric" min={MIN_SEARCH_RESULTS} max={MAX_SEARCH_RESULTS} step={1} value={Number.isNaN(maxResults) ? "" : maxResults} onChange={(e) => onMaxResultsChange(e.target.value === "" ? Number.NaN : Number(e.target.value))} aria-invalid={!!limitError} aria-describedby={limitError ? "paper-limit-error" : "paper-limit-hint"} className="h-10 w-32 bg-card text-right shadow-none" />
          <span className="text-sm text-muted-foreground">papers</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Result limit presets">
        <span className="mr-1 text-xs text-muted-foreground">Quick select</span>
        {[...LIMITS, MAX_SEARCH_RESULTS].map((limit) => <button key={limit} type="button" aria-pressed={maxResults === limit} onClick={() => onMaxResultsChange(limit)} className={`rounded-lg border px-3 py-1.5 text-xs tabular-nums transition-colors ${maxResults === limit ? "border-primary/30 bg-primary/5 font-medium text-primary" : "border-border bg-card text-muted-foreground hover:bg-muted"}`}>
          {limit === MAX_SEARCH_RESULTS ? "Maximum · 40,000" : limit.toLocaleString()}
        </button>)}
      </div>
      {limitError ? <p id="paper-limit-error" role="alert" className="text-xs text-destructive">{limitError}</p> : <p id="paper-limit-hint" className="text-xs leading-5 text-muted-foreground">Choose any number from 5 to 40,000. Larger searches take longer; available matches and source limits may return fewer papers.</p>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      <span className="text-xs text-muted-foreground">{limitError ? "Set your result limit" : `Up to ${maxResults.toLocaleString()} papers`}</span>
      <Button type="submit" disabled={!canSearch || !!rangeError || !!limitError} className="ml-auto h-10 gap-3 rounded-xl px-5">Search papers <ArrowRight className="size-4" /></Button>
    </div>
  </form>;
}
