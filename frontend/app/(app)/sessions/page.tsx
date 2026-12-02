"use client";

import * as React from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { findSessions, matchesSessionFilter, sessionHref, type SessionFilter, type SessionSort } from "@/lib/session-search";
import { ArrowRight, ChevronLeft, ChevronRight, FolderOpen, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { Topbar } from "@/components/layout/topbar";
import { PageHeading } from "@/components/page-heading";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LinkButton } from "@/components/link-button";
import { api } from "@/lib/api";
import { useAuth } from "@/components/auth/auth-provider";
import { API_MODE } from "@/lib/api";
import {
  AGENT_LABELS,
  SPECIALIST_AGENTS,
  type SessionListItem,
} from "@/lib/types";

const FILTERS: { value: SessionFilter; label: string }[] = [
  { value: "all", label: "All sessions" }, { value: "completed", label: "Completed" },
  { value: "active", label: "In progress" }, { value: "drafts", label: "Drafts" },
  { value: "attention", label: "Needs attention" },
];
const PAGE_SIZE = 10;

const AGENT_INITIALS: Record<string, string> = {
  bibliometric_analyst: "BA",
  science_mapping: "SM",
  text_mining: "TM",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function SessionsPage() {
  const { user, ready, openSignIn } = useAuth();
  const [sessions, setSessions] = React.useState<SessionListItem[] | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);

  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<SessionFilter>("all");
  const [sort, setSort] = React.useState<SessionSort>("newest");
  const [page, setPage] = React.useState(0);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const filtered = React.useMemo(() => findSessions(sessions ?? [], query, filter, sort), [sessions, query, filter, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const load = React.useCallback(() => {
    if (!ready) return;
    const request = !user && API_MODE !== "mock" ? Promise.resolve([]) : api.listSessions();
    request.then((items) => {
      setSessions(items);
      setLoadError(null);
    }).catch(() => setLoadError("Couldn't load your sessions. Please try again."));
  }, [ready, user]);

  React.useEffect(load, [load]);

  async function handleDelete(id: string) {
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteSession(id);
      setDeletingId(null);
      load();
    } catch {
      setDeleteError("Couldn't delete this session. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="min-h-svh">
      <Topbar breadcrumb={[{ label: "Sessions" }]} />

      <div className="mx-auto max-w-7xl px-4 py-8 md:px-6">
        <div className="mb-7">
          <PageHeading title={<>Analysis <em>sessions</em></>} description="Return to a completed evidence trail or continue work in progress.">
            <LinkButton href="/analyze" className="rounded-xl"><Plus className="size-4" /> New analysis</LinkButton>
          </PageHeading>
        </div>
        {loadError && <div role="alert" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-destructive/30 p-4 text-sm"><p>{loadError}</p><Button variant="outline" onClick={load}>Try again</Button></div>}
        {sessions === null && !loadError && (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        )}

        {sessions?.length === 0 && (
          <div className="surface-inset flex flex-col items-center gap-3 rounded-2xl border-dashed py-20 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary shadow-[inset_0_1px_0_var(--surface-highlight)]"><FolderOpen className="size-7" strokeWidth={1.5} /></span>
            <p className="text-sm font-medium text-foreground">{!user && API_MODE !== "mock" ? "Your research history starts here" : "No analyses yet"}</p>
            <p className="max-w-xs text-xs text-muted-foreground">
              {!user && API_MODE !== "mock" ? "Explore as a guest. Sign in when you’re ready to keep an analysis in your private history." : "Upload a BibTeX dataset and state a research goal to run your first analysis."}
            </p>
            <LinkButton href="/analyze" size="sm" className="mt-2">
              Start Analysis
            </LinkButton>
            {!user && API_MODE !== "mock" && <Button variant="outline" onClick={() => openSignIn()}>Sign in to view saved sessions</Button>}
          </div>
        )}

        {sessions !== null && sessions.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div className="space-y-4 border-b border-border p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search aria-hidden className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
                  <Input type="search" aria-label="Search sessions" placeholder="Search by session, filename, research goal, or ID…" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} className="h-10 bg-background pl-9 pr-10 shadow-none" />
                  {query && <Button variant="ghost" size="icon" className="absolute right-1 top-1 size-8" aria-label="Clear search" onClick={() => { setQuery(""); setPage(0); }}><X className="size-3.5" /></Button>}
                </div>
                <select aria-label="Sort sessions" value={sort} onChange={(e) => { setSort(e.target.value as SessionSort); setPage(0); }} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option>
                </select>
              </div>
              <div role="group" aria-label="Filter sessions by status" className="flex flex-wrap gap-2">
                {FILTERS.map((item) => <button key={item.value} type="button" aria-pressed={filter === item.value} onClick={() => { setFilter(item.value); setPage(0); }} className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${filter === item.value ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted"}`}>
                  {item.label}<span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] tabular-nums">{sessions.filter((session) => matchesSessionFilter(session, item.value)).length}</span>
                </button>)}
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Session</TableHead>
                  <TableHead className="hidden lg:table-cell">Research goal</TableHead>
                  <TableHead className="hidden xl:table-cell">Specialists</TableHead>
                  <TableHead className="hidden sm:table-cell">Created</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-24"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((session) => (
                  <TableRow
                    key={session.id}
                    className="group hover:bg-muted/40"
                  >
                    <TableCell className="max-w-56 py-4 sm:max-w-72">
                      <Link href={sessionHref(session)} className="block truncate font-medium text-foreground hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">{session.name || "Untitled session"}</Link>
                      <p title={session.filename} className="mt-1 truncate text-xs text-muted-foreground">{session.filename || "No file yet"}</p>
                      <p title={session.id} className="mt-1 font-mono text-[10px] text-muted-foreground/80">#{session.id.slice(0, 8)}</p>
                    </TableCell>
                    <TableCell className="hidden max-w-64 lg:table-cell">
                      <p title={session.goal} className="line-clamp-2 max-w-80 whitespace-normal text-sm leading-5 text-muted-foreground">{session.goal || "No research goal yet"}</p>
                    </TableCell>
                    <TableCell className="hidden xl:table-cell">
                      <div className="flex -space-x-1.5">
                        {SPECIALIST_AGENTS.filter((a) =>
                          session.routing_decision?.activated.includes(a)
                        ).map((agent) => (
                          <Tooltip key={agent}>
                            <TooltipTrigger
                              render={
                                <span className="flex size-6 items-center justify-center rounded-full border-2 border-card bg-primary/15 text-[9px] font-medium text-primary">
                                  {AGENT_INITIALS[agent]}
                                </span>
                              }
                            />
                            <TooltipContent>{AGENT_LABELS[agent]}</TooltipContent>
                          </Tooltip>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">
                      {formatDate(session.created_at)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={session.status} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                      <Link href={sessionHref(session)} aria-label={`${["uploaded", "awaiting_selection"].includes(session.status) ? "Edit draft" : "Open"} ${session.name}`} title={["uploaded", "awaiting_selection"].includes(session.status) ? "Edit draft" : "Open session"} className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-primary focus-visible:outline-2 focus-visible:outline-ring">{["uploaded", "awaiting_selection"].includes(session.status) ? <Pencil className="size-4" /> : <ArrowRight className="size-4" />}</Link>
                      <Dialog
                        open={deletingId === session.id}
                        onOpenChange={(open) => {
                          setDeletingId(open ? session.id : null);
                          if (!open) setDeleteError(null);
                        }}
                      >
                        <DialogTrigger
                          render={
                            <Button variant="ghost" size="icon" className="size-8" aria-label={`Delete ${session.name}`}>
                              <Trash2 className="size-3.5 text-muted-foreground" />
                            </Button>
                          }
                        />
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>Delete this session?</DialogTitle>
                            <DialogDescription>
                              This permanently deletes &ldquo;{session.name}&rdquo; and its
                              analysis results. This can&apos;t be undone.
                            </DialogDescription>
                          </DialogHeader>
                          {deleteError && (
                            <p className="text-xs text-destructive">{deleteError}</p>
                          )}
                          <DialogFooter>
                            <Button
                              variant="outline"
                              disabled={isDeleting}
                              onClick={() => setDeletingId(null)}
                            >
                              Cancel
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={isDeleting}
                              onClick={() => handleDelete(session.id)}
                            >
                              {isDeleting ? "Deleting…" : "Delete"}
                            </Button>
                          </DialogFooter>
                        </DialogContent>
                      </Dialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {filtered.length === 0 && <div className="flex flex-col items-center gap-3 px-5 py-14 text-center">
              <Search className="size-7 text-muted-foreground" /><h2 className="font-medium">No matching sessions</h2><p className="text-sm text-muted-foreground">Try another search or choose a different status.</p><Button variant="outline" onClick={() => { setQuery(""); setFilter("all"); setPage(0); }}>Clear filters</Button>
            </div>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
              <p role="status" className="text-xs text-muted-foreground">{filtered.length ? `${currentPage * PAGE_SIZE + 1}–${Math.min((currentPage + 1) * PAGE_SIZE, filtered.length)} of ${filtered.length}` : "0"} sessions{filtered.length !== sessions.length ? ` · ${sessions.length} total` : ""}</p>
              <div className="flex items-center gap-2"><Button variant="ghost" size="icon" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft className="size-4" /></Button><span className="text-xs text-muted-foreground">Page {currentPage + 1} of {pageCount}</span><Button variant="ghost" size="icon" aria-label="Next page" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight className="size-4" /></Button></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
