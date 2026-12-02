"use client";

import * as React from "react";
import Image from "next/image";
import { BookOpen, ChevronLeft, ChevronRight, Expand, Film, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TrendingPaper } from "@/lib/trending-papers";

export function PaperPreview({ paper, onOpen, expanded = false }: {
  paper: TrendingPaper;
  onOpen?: () => void;
  expanded?: boolean;
}) {
  const [failed, setFailed] = React.useState<string[]>([]);
  const [chosen, setChosen] = React.useState<string | null>(null);
  const [playing, setPlaying] = React.useState<string | null>(null);
  const assets = [...(paper.media ?? [])];
  if (paper.thumbnail && !assets.some(m => m.url === paper.thumbnail)) {
    assets.push({ url: paper.thumbnail, type: "image" });
  }
  const available = assets.filter(m => !failed.includes(m.url));
  const index = Math.max(0, available.findIndex(m => m.url === chosen));
  const active = available[index];
  const poster = paper.thumbnail && !failed.includes(paper.thumbnail) ? paper.thumbnail : undefined;
  const playingVideo = active?.type === "video" && playing === active.url;
  function fail(url: string) { setFailed(previous => [...new Set([...previous, url])]); }
  function navigate(offset: number) {
    setChosen(available[(index + offset + available.length) % available.length].url);
    setPlaying(null);
  }

  return <div className="group/media relative aspect-video w-full overflow-hidden bg-muted/70">
    {active ? playingVideo ? <video
      key={active.url}
      src={active.url}
      poster={poster}
      controls autoPlay muted playsInline preload="none"
      aria-label={`Research video for ${paper.title}`}
      className="absolute inset-0 size-full bg-black object-contain"
      onError={() => fail(active.url)}
    >Your browser cannot play this video. <a href={active.url}>Open the source video</a>.</video>
      : <button type="button"
        onClick={() => active.type === "video" ? setPlaying(active.url) : onOpen?.()}
        disabled={active.type === "image" && !onOpen}
        aria-label={`${active.type === "video" ? "Play video for" : "Open preview for"} ${paper.title}`}
        className="absolute inset-0 block size-full cursor-pointer overflow-hidden text-left outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default"
      >
        {(active.type === "image" || poster) ? <Image
          key={active.type === "image" ? active.url : poster!}
          src={active.type === "image" ? active.url : poster!}
          alt={active.type === "image" ? `Paper preview: ${paper.title}` : `Video poster: ${paper.title}`}
          fill unoptimized loading="lazy"
          sizes={expanded ? "(max-width: 768px) 100vw, 800px" : "(max-width: 768px) 100vw, (max-width: 1536px) 50vw, 33vw"}
          className="object-contain transition-transform duration-300 motion-safe:group-hover/media:scale-[1.025] motion-reduce:transition-none"
          onError={() => fail(active.type === "image" ? active.url : poster!)}
        /> : <div className="flex size-full items-center justify-center bg-gradient-to-br from-primary/15 to-background"><Film className="size-12 text-primary/50" /></div>}
        {active.type === "video" ? <span className="absolute inset-0 flex items-center justify-center bg-black/10 transition-colors group-hover/media:bg-black/20"><span className="flex size-14 items-center justify-center rounded-full border border-white/40 bg-black/65 text-white shadow-lg backdrop-blur-sm"><Play className="ml-1 size-6 fill-current" /></span></span>
          : !expanded && <span className="absolute right-3 top-3 rounded-lg border border-white/15 bg-black/65 p-2 text-white opacity-0 transition-opacity group-hover/media:opacity-100 group-focus-within/media:opacity-100"><Expand className="size-4" /></span>}
      </button>
      : <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-primary/10 via-background to-muted p-6 text-center"><BookOpen className="size-10 text-primary/40" /><span className="text-sm text-muted-foreground">{failed.length ? "Preview unavailable" : "No preview supplied"}</span></div>}

    {!playingVideo && active?.type === "video" && <span aria-label="Video demo" title="Video demo" className="pointer-events-none absolute left-3 top-3 rounded-lg border border-white/10 bg-black/70 p-2 text-white backdrop-blur-sm"><Film className="size-4" /></span>}
    {available.length > 1 && <div className={`absolute right-3 flex items-center gap-1 rounded-lg border border-white/10 bg-black/75 p-1 text-white backdrop-blur-sm ${playingVideo ? "top-3" : "bottom-3"}`}>
      <Button variant="ghost" size="icon-sm" onClick={() => navigate(-1)} aria-label={`Previous preview for ${paper.title}`} className="text-white hover:bg-white/15 hover:text-white"><ChevronLeft className="size-4" /></Button>
      <span aria-live="polite" className="min-w-9 text-center text-sm tabular-nums">{index + 1} / {available.length}</span>
      <Button variant="ghost" size="icon-sm" onClick={() => navigate(1)} aria-label={`Next preview for ${paper.title}`} className="text-white hover:bg-white/15 hover:text-white"><ChevronRight className="size-4" /></Button>
    </div>}
  </div>;
}
