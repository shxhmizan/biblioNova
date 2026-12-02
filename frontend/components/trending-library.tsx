"use client";

import * as React from "react";
import Link from "next/link";
import { Bookmark, BookOpen, CalendarDays, Check, Clock3, Compass, Info, Library, Loader2, MessageSquare, RefreshCw, Search, Sparkles, ThumbsUp } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { PaperPreview } from "@/components/paper-media";
import { PageHeading } from "@/components/page-heading";
import { ArxivIcon, GitHubIcon } from "@/components/research-source-icons";
import { discoverPaperHref, readSavedPapers, type TrendPeriod, type TrendingFeed, type TrendingPaper } from "@/lib/trending-papers";
import { startTrendingRefresh } from "@/lib/trending-refresh";

const SAVED_KEY = "biblionova-research-library-v1";
const SAVED_EVENT = "biblionova-research-library-changed";
const PERIODS: { value: TrendPeriod; label: string }[] = [
  { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" },
];

function subscribeSaved(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(SAVED_EVENT, callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener(SAVED_EVENT, callback); };
}
function savedSnapshot() {
  try { return localStorage.getItem(SAVED_KEY); } catch { return null; }
}
function displayDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "Date unavailable";
}

function PaperSourceLinks({ paper }: { paper: TrendingPaper }) {
  const className = buttonVariants({ variant: "ghost", className: "h-9 gap-2 px-2" });
  return <div className="flex flex-wrap items-center gap-1">
    {paper.githubUrl && <a href={paper.githubUrl} target="_blank" rel="noopener noreferrer" className={className}><GitHubIcon className="size-4" />Code</a>}
    <a href={`https://arxiv.org/abs/${paper.id}`} target="_blank" rel="noopener noreferrer" className={className}><ArxivIcon className="size-4" />arXiv</a>
    <a href={`https://huggingface.co/papers/${paper.id}`} target="_blank" rel="noopener noreferrer" className={className}><MessageSquare className="size-4" />Discussion</a>
  </div>;
}

function SourceInfo() {
  return <Dialog>
    <DialogTrigger render={<Button variant="ghost" size="icon" aria-label="About sources and rankings" title="About sources and rankings" className="rounded-full text-muted-foreground"><Info className="size-4" /></Button>} />
    <DialogContent className="max-h-[85svh] gap-0 overflow-y-auto rounded-3xl p-0 sm:max-w-xl">
      <DialogHeader className="border-b border-border bg-gradient-to-br from-primary/[0.08] to-transparent px-6 pb-5 pt-7 text-left sm:px-7">
        <div aria-hidden="true" className="mb-3 flex size-10 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary"><Library className="size-5" /></div>
        <DialogTitle className="pr-5 font-editorial text-3xl leading-tight tracking-tight">About these <em className="font-normal text-primary">papers</em></DialogTitle>
        <DialogDescription className="mt-2 text-sm leading-6">A quick guide to your research feed.</DialogDescription>
      </DialogHeader>
      <div className="space-y-6 px-6 py-6 sm:px-7">
        <a href="https://huggingface.co/papers" target="_blank" rel="noopener noreferrer" className="group flex items-center gap-3 rounded-2xl border border-border bg-muted/35 p-4 transition-colors hover:border-primary/30 hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring">
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-background text-primary"><BookOpen className="size-5" /></span>
          <span><span className="block text-base font-semibold group-hover:text-primary">Hugging Face Papers</span><span className="mt-1 block text-sm leading-6 text-muted-foreground">Community picks in AI and machine learning.</span></span>
        </a>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex gap-3"><ThumbsUp aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" /><div><h3 className="text-sm font-semibold">Community ranking</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">Up to 60 papers, ranked by cumulative upvotes. Counts reflect attention, not research quality or votes gained this period.</p></div></div>
          <div className="flex gap-3"><CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" /><div><h3 className="text-sm font-semibold">Daily, weekly, monthly</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">Daily shows the latest edition. Weekly and monthly follow the current UTC calendar period.</p></div></div>
          <div className="flex gap-3"><Clock3 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" /><div><h3 className="text-sm font-semibold">Automatic refresh</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">Checked every 30 minutes while this tab is visible, and when you return. Source data uses a 30-minute cache; “Last checked” records the last successful request.</p></div></div>
          <div className="flex gap-3"><Sparkles aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" /><div><h3 className="text-sm font-semibold">Source-provided tags</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">Topic tags come from Hugging Face and may be AI-generated.</p></div></div>
        </div>
        <div className="flex gap-3 rounded-xl border border-primary/10 bg-primary/5 px-4 py-3"><Info aria-hidden="true" className="mt-1 size-4 shrink-0 text-primary" /><p className="text-sm leading-6 text-muted-foreground">This feed focuses on AI and ML. Read the original paper before drawing conclusions.</p></div>
      </div>
    </DialogContent>
  </Dialog>;
}

export function TrendingLibrary() {
  const [period, setPeriod] = React.useState<TrendPeriod>("daily");
  const [retry, setRetry] = React.useState(0);
  const [load, setLoad] = React.useState<{ period: TrendPeriod; feed?: TrendingFeed; error?: string; refreshing: boolean } | null>(null);
  const [query, setQuery] = React.useState("");
  const [savedOnly, setSavedOnly] = React.useState(false);
  const [selectedPaper, setSelectedPaper] = React.useState<TrendingPaper | null>(null);
  const [notice, setNotice] = React.useState("");
  const rawSaved = React.useSyncExternalStore(subscribeSaved, savedSnapshot, () => null);
  const saved = React.useMemo(() => readSavedPapers(rawSaved), [rawSaved]);
  const savedIds = new Set(saved.map(p => p.id));
  const current = load?.period === period ? load : null;

  React.useEffect(() => {
    return startTrendingRefresh(period, result => {
      setLoad(previous => ({
        period,
        ...result,
        feed: result.feed ?? (previous?.period === period ? previous.feed : undefined),
      }));
    });
  }, [period, retry]);

  const papers = savedOnly ? saved : current?.feed?.papers ?? [];
  const search = query.trim().toLowerCase();
  const visible = papers.filter(p => `${p.title} ${p.abstract} ${p.authors.join(" ")} ${p.keywords.join(" ")}`.toLowerCase().includes(search));
  const loading = !savedOnly && !current?.feed && !current?.error;

  function toggleSaved(paper: TrendingPaper) {
    try {
      const previous = readSavedPapers(localStorage.getItem(SAVED_KEY));
      const exists = previous.some(p => p.id === paper.id);
      if (!exists && previous.length >= 60) {
        setNotice("Your reading list holds 60 papers. Remove one to save another.");
        return;
      }
      localStorage.setItem(SAVED_KEY, JSON.stringify(exists ? previous.filter(p => p.id !== paper.id) : [paper, ...previous]));
      window.dispatchEvent(new Event(SAVED_EVENT));
      setNotice(exists ? "Removed from your reading list." : "Saved to your reading list in this browser.");
    } catch { setNotice("Could not save this paper. Check that browser storage is available."); }
  }

  return <div className="mx-auto max-w-7xl px-5 py-8 pb-12 md:px-10 md:py-12">
    <PageHeading title={<>Trending <em>research</em></>} description="Find the ideas before you begin the analysis.">
      <SourceInfo />
    </PageHeading>

    <section aria-label="Research collection" className="mt-9">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Research time period">
          {PERIODS.map(p => <Button key={p.value} variant={!savedOnly && period === p.value ? "default" : "ghost"} aria-pressed={!savedOnly && period === p.value} onClick={() => { setPeriod(p.value); setSavedOnly(false); setQuery(""); }} className="h-10 rounded-xl px-5 text-sm">{p.label}</Button>)}
        </div>
        <Button variant={savedOnly ? "default" : "outline"} aria-pressed={savedOnly} onClick={() => { setSavedOnly(v => !v); setQuery(""); }} className="h-10 gap-2 rounded-xl px-4"><Bookmark className="size-4" />Saved papers<span className="ml-1 rounded-md bg-background/20 px-1.5">{saved.length}</span></Button>
      </div>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">{savedOnly ? "Saved papers" : "Papers"}</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">{savedOnly ? `${saved.length} saved in this browser` : current?.feed ? `${current.feed.label} · ${current.feed.papers.length} papers` : ""}</p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
        {!savedOnly && <div className="flex shrink-0 items-center gap-2">
          {current?.feed && <time dateTime={current.feed.retrievedAt} title={`Last successful check: ${new Date(current.feed.retrievedAt).toLocaleString()}. Source data may be cached for 30 minutes.`} className="text-xs text-muted-foreground">Last checked {new Date(current.feed.retrievedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>}
          <Button variant="ghost" size="icon" disabled={current?.refreshing} onClick={() => setRetry(v => v + 1)} aria-label={current?.refreshing ? "Refreshing papers" : "Refresh papers"} title="Refresh papers"><RefreshCw className={`size-4 ${current?.refreshing ? "motion-safe:animate-spin" : ""}`} /></Button>
        </div>}
        <div className="relative min-w-0 flex-1 sm:w-72">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input type="search" aria-label="Search this paper selection" placeholder="Search titles, topics, authors…" value={query} onChange={e => setQuery(e.target.value)} className="h-10 rounded-xl bg-card pl-10 text-sm" />
        </div>
        </div>
      </div>
      {notice && <p role="status" className="mt-4 text-sm text-primary">{notice}</p>}
      {!savedOnly && current?.error && current.feed && <p role="alert" className="mt-4 text-sm text-muted-foreground">Couldn&apos;t refresh papers. Showing the last successful selection. Use Refresh to try again.</p>}

      {loading ? <div role="status" className="flex min-h-60 flex-col items-center justify-center gap-3 text-muted-foreground"><Loader2 className="size-6 animate-spin" /><p>Opening the research shelves…</p></div>
        : !savedOnly && current?.error && !current.feed ? <div role="alert" className="surface-raised mt-6 rounded-2xl p-8 text-center"><BookOpen className="mx-auto size-7 text-muted-foreground" /><h3 className="mt-3 text-lg font-medium">The reading desk is temporarily unavailable</h3><p className="mx-auto mt-2 max-w-lg text-base text-muted-foreground">{current.error}</p><Button variant="outline" className="mt-5 h-10 px-5" onClick={() => setRetry(v => v + 1)}>Try again</Button></div>
        : visible.length === 0 ? <div className="mt-6 rounded-2xl border border-dashed border-border px-6 py-14 text-center"><Library className="mx-auto size-8 text-muted-foreground" /><h3 className="mt-4 text-lg font-medium">{query ? "No papers match this search" : savedOnly ? "Make room for your next idea" : "No papers in this edition yet"}</h3><p className="mx-auto mt-2 max-w-md text-base leading-7 text-muted-foreground">{query ? "Try a broader keyword or clear the search to see this selection." : savedOnly ? "Bookmark papers from the daily, weekly or monthly shelves. They’ll stay here in this browser." : "Try another period or come back after the next community update."}</p>{query && <Button variant="outline" onClick={() => setQuery("")} className="mt-5 h-10 px-4">Clear search</Button>}</div>
        : <div className="mt-6 grid gap-5 lg:grid-cols-2 2xl:grid-cols-3" aria-live="polite">
          {visible.map(paper => <article key={paper.id} className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_4px_16px_-12px_var(--surface-deep)] transition-shadow hover:shadow-[0_8px_24px_-14px_var(--surface-deep)]">
            <PaperPreview paper={paper} onOpen={() => setSelectedPaper(paper)} />
            <div className="p-5">
              <h3 className="text-lg font-semibold leading-snug tracking-tight"><button type="button" onClick={() => setSelectedPaper(paper)} className="text-left underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">{paper.title}</button></h3>
              <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{paper.authors.length ? paper.authors.slice(0, 3).join(", ") + (paper.authors.length > 3 ? ` +${paper.authors.length - 3}` : "") : "Authors unavailable"}</p>
            </div>
          </article>)}
        </div>}

    </section>

    <Dialog open={selectedPaper !== null} onOpenChange={open => { if (!open) setSelectedPaper(null); }}>
      <DialogContent className="max-h-[85svh] overflow-y-auto rounded-2xl p-6 sm:max-w-4xl md:p-8">
        {selectedPaper && <>
          <DialogHeader>
            <DialogTitle className="pr-4 text-2xl leading-snug">{selectedPaper.title}</DialogTitle>
            <DialogDescription className="mt-2 text-sm leading-6">{selectedPaper.authors.join(", ") || "Authors unavailable"} · Published {displayDate(selectedPaper.publishedAt)}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5"><ThumbsUp className="size-4" />{selectedPaper.upvotes === null ? "Votes unavailable" : `${selectedPaper.upvotes.toLocaleString()} community upvotes`}</span>
            {selectedPaper.keywords.map(keyword => <span key={keyword} className="rounded-md bg-muted px-2 py-1">{keyword}</span>)}
          </div>
          {(selectedPaper.thumbnail || selectedPaper.media?.length > 0) && <div className="my-2 overflow-hidden rounded-xl border border-border"><PaperPreview key={selectedPaper.id} paper={selectedPaper} expanded /></div>}
          <div className="my-2"><h3 className="mb-3 text-sm font-semibold">Abstract</h3><p className="whitespace-pre-line text-base leading-8 text-muted-foreground">{selectedPaper.abstract || "No abstract is available. Open the original paper below."}</p></div>
          <div className="flex flex-wrap gap-3 border-t border-border pt-5">
            <Link href={discoverPaperHref(selectedPaper)} className={buttonVariants({ className: "h-10 gap-2 px-4" })}><Compass className="size-4" />Explore related papers</Link>
            <Button variant="outline" onClick={() => toggleSaved(selectedPaper)} className="h-10 gap-2 px-4">{savedIds.has(selectedPaper.id) ? <Check className="size-4" /> : <Bookmark className="size-4" />}{savedIds.has(selectedPaper.id) ? "Saved · remove" : "Save paper"}</Button>
            <PaperSourceLinks paper={selectedPaper} />
          </div>
        </>}
      </DialogContent>
    </Dialog>
  </div>;
}
