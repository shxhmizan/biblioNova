"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, ExternalLink, List, Rows3 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AcquisitionCandidate } from "@/lib/types";

function paperLink(candidate: AcquisitionCandidate): string | null {
  const doi = candidate.doi.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  if (doi) return `https://doi.org/${doi}`;
  return /^https?:\/\//i.test(candidate.url.trim()) ? candidate.url.trim() : null;
}

export function PaperReviewList({
  candidates,
  selected,
  onToggle,
  onSelectAll,
  onSelectNone,
}: {
  candidates: AcquisitionCandidate[];
  selected: Set<string>;
  onToggle: (key: string) => void;
  onSelectAll: () => void;
  onSelectNone: () => void;
}) {
  const [view, setView] = React.useState<"list" | "structured">("list");
  const [page, setPage] = React.useState(0);
  const pageSize = 25;
  const pageCount = Math.max(1, Math.ceil(candidates.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleCandidates = candidates.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const allSelected = candidates.length > 0 && selected.size === candidates.length;
  const someSelected = selected.size > 0 && !allSelected;

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Paper view" className="flex flex-wrap gap-2">
        <Button variant={view === "list" ? "default" : "outline"} size="sm" aria-pressed={view === "list"} onClick={() => setView("list")}>
          <List className="size-4" /> List view
        </Button>
        <Button variant={view === "structured" ? "default" : "outline"} size="sm" aria-pressed={view === "structured"} onClick={() => setView("structured")}>
          <Rows3 className="size-4" /> Structured BibTeX
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Checkbox
            checked={allSelected}
            indeterminate={someSelected}
            onCheckedChange={(checked) => (checked ? onSelectAll() : onSelectNone())}
            aria-label="Select all papers"
          />
          <span className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{selected.size}</span> of{" "}
            {candidates.length} selected
          </span>
        </div>
        <div className="flex gap-1.5">
          <Button variant="ghost" size="sm" onClick={onSelectAll} className="h-7 text-xs">
            Select all
          </Button>
          <Button variant="ghost" size="sm" onClick={onSelectNone} className="h-7 text-xs">
            Select none
          </Button>
        </div>
      </div>

      {view === "structured" ? (
        <div aria-label="Structured BibTeX entries" className="max-h-[40rem] space-y-4 overflow-y-auto rounded-lg border bg-muted/20 p-3">
          {visibleCandidates.map((c) => (
            <article key={c.bibtex_key} className="rounded-lg border bg-card p-4">
              <div className="mb-4 flex items-start gap-3">
                <Checkbox checked={selected.has(c.bibtex_key)} onCheckedChange={() => onToggle(c.bibtex_key)} aria-label={`Select ${c.title}`} />
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">{c.title || "Title not provided"}</h3>
                  <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{c.bibtex_key}</p>
                </div>
                <Badge variant="outline" className="ml-auto shrink-0 uppercase">{c.source}</Badge>
              </div>
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
                {[
                  ["Entry type", c.bibtex_entry.match(/^\s*@([^\s{(]+)/)?.[1] || "Not provided"],
                  ["Authors", c.authors.join("; ")],
                  ["Year", c.year?.toString()],
                  ["Venue", c.venue],
                  ["Citations", c.times_cited.toString()],
                  ["Abstract", c.abstract],
                ].map(([label, value]) => (
                  <React.Fragment key={label}>
                    <dt className="font-medium text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 whitespace-pre-wrap break-words text-foreground">{value || "Not provided"}</dd>
                  </React.Fragment>
                ))}
                <dt className="font-medium text-muted-foreground">DOI/SearchLink</dt>
                <dd className="min-w-0 break-words">
                  {paperLink(c) ? (
                    <a href={paperLink(c)!} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4 hover:text-primary/80">
                      {c.doi.trim() || c.url}
                      <ExternalLink aria-hidden="true" className="ml-1 inline size-3" />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : "Not provided"}
                </dd>
              </dl>
              <details className="mt-4">
                <summary className="cursor-pointer text-xs font-medium text-primary">View original BibTeX entry</summary>
                <pre tabIndex={0} className="mt-2 overflow-auto rounded-md bg-muted/40 p-3 text-xs whitespace-pre-wrap break-words">{c.bibtex_entry}</pre>
              </details>
            </article>
          ))}
        </div>
      ) : (
      <div className="max-h-[30rem] overflow-y-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>Title</TableHead>
              <TableHead className="w-24">Source</TableHead>
              <TableHead className="w-16 text-right">Year</TableHead>
              <TableHead className="w-20 text-right">Citations</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleCandidates.map((c) => {
              const isSelected = selected.has(c.bibtex_key);
              return (
                <TableRow
                  key={c.bibtex_key}
                  className="cursor-pointer"
                  onClick={() => onToggle(c.bibtex_key)}
                  aria-selected={isSelected}
                >
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => onToggle(c.bibtex_key)}
                      aria-label={`Select ${c.title}`}
                    />
                  </TableCell>
                  <TableCell>
                    <p className="line-clamp-1 text-sm font-medium text-foreground">{c.title}</p>
                    <p className="line-clamp-1 text-xs text-muted-foreground">
                      {c.authors.length ? c.authors.join(", ") : "Authors not listed"}
                      {c.venue ? ` · ${c.venue}` : ""}
                    </p>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="uppercase">
                        {c.source}
                      </Badge>
                      {c.url && (
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="text-muted-foreground hover:text-foreground"
                          aria-label="Open source page"
                        >
                          <ExternalLink className="size-3" />
                        </a>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono-tabular text-xs">
                    {c.year ?? "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono-tabular text-xs">
                    {c.times_cited}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      )}
      {candidates.length > pageSize && <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>{currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, candidates.length)} of {candidates.length.toLocaleString()} papers · Selection applies across all pages</span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous papers" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft className="size-4" /></Button>
          <span>Page {currentPage + 1} of {pageCount}</span>
          <Button variant="outline" size="icon" aria-label="Next papers" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight className="size-4" /></Button>
        </div>
      </div>}
    </div>
  );
}
