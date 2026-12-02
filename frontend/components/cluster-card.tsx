"use client";

import { useId, useState } from "react";
import type { SemanticCluster } from "@/lib/types";
import { categoricalColor } from "@/lib/chart-colors";
import { ChevronDown, ExternalLink } from "lucide-react";
import { clusterPaperLink } from "@/lib/cluster-paper-link";

export function ClusterCard({ cluster, mode }: { cluster: SemanticCluster; mode: "light" | "dark" }) {
  const color = categoricalColor(cluster.cluster_id, mode);
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  return (
    <div className="surface-raised rounded-xl p-4">
      <div className="flex items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
        <h3 className="font-medium text-foreground">{cluster.label}</h3>
        <button type="button" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(!expanded)} className="ml-auto flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 font-mono-tabular text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          {cluster.size} {cluster.size === 1 ? "paper" : "papers"}
          <ChevronDown aria-hidden="true" className={`size-3.5 transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {cluster.top_keywords.map((kw) => (
          <span key={kw} className="rounded-full border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            {kw}
          </span>
        ))}
      </div>
      <div id={listId} hidden={!expanded}>
      {cluster.papers ? <ul aria-label={`Papers in ${cluster.label}`} className="mt-4 max-h-80 space-y-3 overflow-y-auto overscroll-contain pr-2">
        {cluster.papers.map(paper => {
          const link = clusterPaperLink(paper);
          return <li key={paper.id} className="border-t border-border pt-3 first:border-0 first:pt-0">
            {link ? <a href={link.href} target="_blank" rel="noopener noreferrer" className="group block text-sm leading-6 text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">
              {paper.title || `Title unavailable (${paper.id})`}<ExternalLink aria-hidden="true" className="ml-1 inline size-3.5 text-muted-foreground group-hover:text-primary" /><span className="sr-only"> (opens in a new tab)</span>
            </a> : <p className="text-sm leading-6 text-muted-foreground">{paper.title || `Title unavailable (${paper.id})`}</p>}
            <p className="mt-0.5 text-xs text-muted-foreground">{link?.label ?? "No link available"}</p>
          </li>;
        })}
      </ul> : <>
        <p className="mt-3 text-xs text-muted-foreground">Representative papers · full membership metadata unavailable</p>
        <ul className="mt-2 space-y-2">
          {cluster.representative_titles.map((title, index) => <li key={`${index}-${title}`} className="text-sm leading-6"><a href={`https://scholar.google.com/scholar?q=${encodeURIComponent(title)}`} target="_blank" rel="noopener noreferrer" className="text-foreground underline-offset-4 hover:text-primary hover:underline">{title}<ExternalLink aria-hidden="true" className="ml-1 inline size-3" /><span className="sr-only"> (search by title in a new tab)</span></a></li>)}
        </ul>
      </>}
      </div>
    </div>
  );
}
