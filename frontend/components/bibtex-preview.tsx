"use client";

import * as React from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AcquisitionCandidate } from "@/lib/types";

export function BibtexPreview({ candidates, selected, query, additionalBibtex = "" }: {
  candidates: AcquisitionCandidate[];
  selected: Set<string>;
  query: string;
  additionalBibtex?: string;
}) {
  const [scope, setScope] = React.useState<"selected" | "all">("selected");
  const papers = scope === "all" ? candidates : candidates.filter((paper) => selected.has(paper.bibtex_key));
  // Match the text submitted by confirm-search; preserve the generated entries.
  const preview = [...papers.slice(0, 100).map((paper) => paper.bibtex_entry), ...(additionalBibtex ? [additionalBibtex] : [])].join("\n\n").slice(0, 100_000);
  const truncated = papers.length > 100 || additionalBibtex.length > 100_000 || preview.length === 100_000;
  const hasContent = papers.length > 0 || additionalBibtex.length > 0;

  function download() {
    if (!hasContent) return;
    const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "search";
    const bibtex = [...papers.map((paper) => paper.bibtex_entry), ...(additionalBibtex ? [additionalBibtex] : [])].join("\n\n");
    const url = URL.createObjectURL(new Blob([bibtex], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug}-${scope}.bib`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Allow the browser to begin saving before releasing the object URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section aria-label="BibTeX preview and download" className="surface-raised space-y-4 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">Preview and save BibTeX</h2>
          <p className="mt-1 text-sm text-muted-foreground">Inspect the acquired metadata and save a .bib file to your device before running analysis.</p>
        </div>
        <Button variant="outline" onClick={download} disabled={!hasContent}>
          <Download className="size-4" />
          Download .bib
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="bibtex-scope" className="text-sm font-medium">Preview and download</label>
        <select id="bibtex-scope" value={scope} onChange={(event) => setScope(event.target.value as "selected" | "all")} className="rounded-md border border-input bg-background px-3 py-2 text-sm">
          <option value="selected">Selected papers ({candidates.filter((paper) => selected.has(paper.bibtex_key)).length})</option>
          <option value="all">All search results ({candidates.length})</option>
        </select>
      </div>
      {additionalBibtex && <p className="text-sm text-muted-foreground">Your uploaded BibTeX is included after the search entries in both preview and download.</p>}
      <details>
        <summary className="cursor-pointer text-sm font-medium text-primary">View BibTeX source ({papers.length} search {papers.length === 1 ? "entry" : "entries"}{additionalBibtex ? " + uploaded file" : ""})</summary>
        {hasContent ? (
          <pre tabIndex={0} aria-label="BibTeX source" className="mt-3 max-h-96 overflow-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs leading-5 whitespace-pre-wrap break-words">{preview}</pre>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">Select papers above or choose all search results to preview and download BibTeX.</p>
        )}
        {truncated && <p className="mt-2 text-xs text-muted-foreground">Preview limited to the first 100 entries or 100,000 characters. Download includes the complete selected corpus.</p>}
      </details>
    </section>
  );
}
