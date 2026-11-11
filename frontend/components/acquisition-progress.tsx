"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

export function AcquisitionProgress({ query, limit }: { query: string; limit: number }) {
  const [elapsed, setElapsed] = React.useState(0);
  React.useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <div className="space-y-4" role="status">
    <div className="flex items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
      <Loader2 aria-hidden className="size-5 shrink-0 animate-spin text-primary" />
      <div className="min-w-0 flex-1"><h2 className="text-sm font-medium">Searching for papers</h2><p className="mt-1 break-words text-sm text-muted-foreground">{query}</p></div>
    </div>
    <p className="text-sm text-muted-foreground">Requesting up to {limit.toLocaleString()} papers from OpenAlex and arXiv, using paginated retrieval and deduplication. Large searches can take several minutes.</p>
    <p className="text-xs tabular-nums text-muted-foreground">Elapsed: {Math.floor(elapsed / 60)}m {elapsed % 60}s</p>
  </div>;
}
