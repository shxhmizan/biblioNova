"use client";

import * as React from "react";
import { categoricalColor } from "@/lib/chart-colors";
import { cloudHeight, layoutWordCloud, normalizeCloudWords } from "@/lib/word-cloud-layout";
import type { WeightedWord } from "@/lib/word-cloud-layout";
import type { SemanticCluster } from "@/lib/types";

/** Legacy sessions may contain only cluster labels. These scores describe
 * cluster prominence, not document-level frequencies. Alphabetical keyword
 * order must never change their weight. */
function aggregateKeywords(clusters: SemanticCluster[]): WeightedWord[] {
  const weights = new Map<string, WeightedWord>();
  for (const cluster of clusters) {
    const seen = new Set<string>();
    for (const keyword of cluster.top_keywords) {
      const text = keyword.trim().replace(/\s+/g, " ");
      const key = text.toLowerCase();
      if (!text || seen.has(key)) continue;
      seen.add(key);
      const previous = weights.get(key);
      weights.set(key, { text: previous?.text ?? text, weight: (previous?.weight ?? 0) + cluster.size });
    }
  }
  return normalizeCloudWords([...weights.values()]);
}

export function WordCloud({ clusters, mode, terms }: {
  clusters: SemanticCluster[];
  mode: "light" | "dark";
  terms?: { term: string; document_frequency: number }[];
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [surface, setSurface] = React.useState({ width: 0, fontFamily: "sans-serif", fontRevision: 0 });
  const frequencies = React.useMemo(() => normalizeCloudWords(
    (terms ?? []).map(term => ({ text: term.term, weight: term.document_frequency })),
  ), [terms]);
  const hasFrequencies = frequencies.length > 0;
  const words = React.useMemo(() => hasFrequencies ? frequencies : aggregateKeywords(clusters),
    [hasFrequencies, frequencies, clusters]);
  const sourceLabel = hasFrequencies ? "document frequency" : "cluster prominence";
  const isEmpty = words.length === 0;

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let active = true;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!active) return;
        const width = Math.max(0, Math.floor(el.getBoundingClientRect().width) - 32);
        const fontFamily = getComputedStyle(el).fontFamily;
        setSurface(previous => previous.width === width && previous.fontFamily === fontFamily
          ? previous : { ...previous, width, fontFamily });
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const fontsLoaded = () => {
      if (!active) return;
      setSurface(previous => ({ ...previous, fontRevision: previous.fontRevision + 1 }));
      measure();
    };
    document.fonts.ready.then(fontsLoaded);
    document.fonts.addEventListener("loadingdone", fontsLoaded);
    measure();
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fontsLoaded);
    };
  }, [isEmpty]);

  const height = cloudHeight(surface.width, words.length);
  const placed = React.useMemo(() => {
    if (typeof document === "undefined" || !surface.width || !surface.fontRevision) return [];
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return [];
    return layoutWordCloud(words, surface.width, height, (text, fontSize) => {
      ctx.font = "700 " + fontSize + "px " + surface.fontFamily;
      return ctx.measureText(text).width;
    });
  }, [words, surface, height]);

  if (isEmpty) return (
    <div className="flex h-40 items-center justify-center rounded-lg border border-dashed bg-muted/20 text-sm text-muted-foreground">
      No keyword data available.
    </div>
  );

  return (
    <div ref={containerRef} className="surface-raised overflow-hidden rounded-xl p-4" data-word-cloud>
      <span className="sr-only">
        {hasFrequencies ? "Keywords by document frequency" : "Cluster keywords by prominence"}:
        {words.map(word => word.text + " (" + word.weight + ")").join(", ")}.
      </span>
      <div className="relative" style={{ height }} data-cloud-canvas aria-hidden="true">
        {placed.map((word, i) => (
          <span key={word.text}
            className="absolute whitespace-nowrap font-bold"
            style={{ left: word.x, top: word.y, fontSize: word.fontSize,
              lineHeight: 1.08, color: categoricalColor(i % 8, mode) }}
            title={hasFrequencies ? word.text + ": " + word.weight + " documents"
              : word.text + ": cluster prominence " + word.weight}>
            {word.text}
          </span>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground" role="status">
        {placed.length} of {words.length} terms placed · {sourceLabel}
        {!hasFrequencies && " · full keyword counts unavailable for this analysis"}
      </p>
    </div>
  );
}
