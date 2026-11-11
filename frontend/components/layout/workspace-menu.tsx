"use client";

import * as React from "react";
import { api } from "@/lib/api";
import { workspaceTrends } from "@/lib/workspace-trends";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { SessionListItem } from "@/lib/types";
import { BookOpen, Compass, Menu, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function WorkspaceMenu({ onDiscover, onChooseTopic }: { onDiscover: () => void; onChooseTopic: (topic: string) => void }) {
  const [open, setOpen] = React.useState(false);
  const [sessions, setSessions] = React.useState<SessionListItem[] | null>(null);
  const [error, setError] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api.listSessions().then((data) => { if (!cancelled) setSessions(data); }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [open]);
  const trends = workspaceTrends(sessions ?? []);
  return <><nav aria-label="Research navigation" className="flex shrink-0 items-center justify-end gap-2 px-5 py-3 md:px-8">
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="sm" className="gap-2 rounded-full text-muted-foreground"><BookOpen className="size-4" />Quick start</Button>} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Quick start</DialogTitle>
          <DialogDescription>From your literature corpus to a research report in three steps.</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-4 pl-5 text-sm leading-6 text-muted-foreground">
          <li><strong className="font-medium text-foreground">Build your dataset.</strong> Upload a BibTeX file or search OpenAlex and arXiv for papers.</li>
          <li><strong className="font-medium text-foreground">Set your research goal.</strong> Write your own question or ask AI for suggestions based on your papers.</li>
          <li><strong className="font-medium text-foreground">Run analysis.</strong> Explore trends, themes, potential gaps, and future research, then review and export your report.</li>
        </ol>
      </DialogContent>
    </Dialog>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Open research menu" className="size-9 rounded-full text-muted-foreground hover:bg-muted"><Menu className="size-4" /></Button>} />
      <DropdownMenuContent align="end" sideOffset={8} className="w-48 rounded-xl border border-border bg-popover p-1.5 shadow-lg">
        <DropdownMenuItem onClick={onDiscover} className="gap-3 rounded-lg px-3 py-2.5"><Compass className="size-4" />Discover</DropdownMenuItem>
        <DropdownMenuItem onClick={() => { setSessions(null); setError(false); setOpen(true); }} className="gap-3 rounded-lg px-3 py-2.5"><TrendingUp className="size-4" />Trending</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </nav>
  <Dialog open={open} onOpenChange={setOpen}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle className="flex items-center gap-2"><TrendingUp className="size-4 text-primary" />Trending in your workspace</DialogTitle>
        <DialogDescription>Ranked by how often each session name appears in your archive. These reflect your workspace activity, not public research trends.</DialogDescription></DialogHeader>
      {error ? <p role="alert" className="text-sm text-destructive">Could not load workspace trends. Close and reopen this panel to try again.</p> : sessions === null ? <p role="status" className="text-sm text-muted-foreground">Loading workspace activity…</p> : trends.length === 0 ? <p className="py-5 text-sm text-muted-foreground">No sessions yet. Discover papers to start your research archive.</p> : <ol className="space-y-2">
        {trends.map((topic, index) => <li key={topic.name}><button type="button" onClick={() => { setOpen(false); onChooseTopic(topic.name); }} className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
          <span className="text-xs text-muted-foreground">{index + 1}</span><span className="min-w-0 flex-1 break-words text-sm font-medium">{topic.name}</span><span className="shrink-0 text-xs text-muted-foreground">{topic.count} {topic.count === 1 ? "session" : "sessions"}</span>
        </button></li>)}
      </ol>}
    </DialogContent>
  </Dialog>
  </>;
}
