export type TrendPeriod = "daily" | "weekly" | "monthly";

export type PaperMedia = { url: string; type: "image" | "video" };

export type TrendingPaper = {
  id: string;
  title: string;
  abstract: string;
  authors: string[];
  publishedAt: string | null;
  featuredAt: string | null;
  upvotes: number | null;
  keywords: string[];
  githubUrl: string | null;
  thumbnail: string | null;
  media: PaperMedia[];
};

export type TrendingFeed = {
  period: TrendPeriod;
  label: string;
  retrievedAt: string;
  papers: TrendingPaper[];
};

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}

function text(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function date(value: unknown): string | null {
  const raw = text(value, 40);
  return raw && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : null;
}

function github(value: unknown): string | null {
  try {
    const url = new URL(text(value, 500));
    return url.protocol === "https:" && url.hostname === "github.com" && !url.username && !url.password
      ? url.href : null;
  } catch { return null; }
}

function sourceMedia(value: unknown): PaperMedia | null {
  try {
    const url = new URL(text(value, 2000));
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !["cdn-thumbnails.huggingface.co", "cdn-uploads.huggingface.co"].includes(url.hostname)) return null;
    if (/\.(mp4|webm)$/i.test(url.pathname)) return { url: url.href, type: "video" };
    if (/\.(png|jpe?g|webp|gif|avif)$/i.test(url.pathname)) return { url: url.href, type: "image" };
    return null;
  } catch { return null; }
}

export function isTrendPeriod(value: unknown): value is TrendPeriod {
  return value === "daily" || value === "weekly" || value === "monthly";
}

/** Calendar periods use UTC; daily deliberately uses the latest available edition. */
export function trendingRequest(period: TrendPeriod, now = new Date()) {
  const url = new URL("https://huggingface.co/api/daily_papers");
  url.searchParams.set("limit", "60");
  let label = "Latest daily edition";
  if (period === "monthly") {
    const month = now.toISOString().slice(0, 7);
    url.searchParams.set("month", month);
    label = now.toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
  } else if (period === "weekly") {
    const thursday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
    const year = thursday.getUTCFullYear();
    const week = Math.ceil(((thursday.getTime() - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
    const isoWeek = `${year}-W${String(week).padStart(2, "0")}`;
    url.searchParams.set("week", isoWeek);
    label = `Week ${week}, ${year}`;
  }
  // HF's global trending sort can ignore period filters. Rank the period feed locally.
  return { url: url.href, label };
}

export function normalizeTrendingPapers(value: unknown, period?: TrendPeriod): TrendingPaper[] {
  if (!Array.isArray(value)) throw new Error("Invalid paper feed");
  const papers = new Map<string, TrendingPaper>();
  for (const entry of value.slice(0, 60)) {
    const item = record(entry);
    const paper = record(item.paper);
    const id = text(paper.id, 40);
    const title = text(paper.title);
    if (!/^\d{4}\.\d{4,5}(v\d+)?$/.test(id) || !title || papers.has(id)) continue;
    const thumbnail = sourceMedia(item.thumbnail ?? paper.thumbnail);
    const mediaUrls = [item.mediaUrls, paper.mediaUrls].flatMap(v => Array.isArray(v) ? v.slice(0, 8) : []);
    const media = [...new Set(mediaUrls)].map(sourceMedia).filter((m): m is PaperMedia => m !== null).slice(0, 4);
    papers.set(id, {
      id, title,
      abstract: text(paper.summary ?? item.summary, 15000),
      authors: Array.isArray(paper.authors)
        ? paper.authors.map(a => text(record(a).name, 120)).filter(Boolean).slice(0, 30) : [],
      publishedAt: date(paper.publishedAt ?? item.publishedAt),
      featuredAt: date(paper.submittedOnDailyAt),
      upvotes: typeof paper.upvotes === "number" && Number.isFinite(paper.upvotes) && paper.upvotes >= 0
        ? Math.floor(paper.upvotes) : null,
      keywords: Array.isArray(paper.ai_keywords)
        ? [...new Set(paper.ai_keywords.map(k => text(k, 80)).filter(Boolean))].slice(0, 8) : [],
      githubUrl: github(paper.githubRepo),
      thumbnail: thumbnail?.type === "image" ? thumbnail.url : null,
      media,
    });
  }
  if (value.length && !papers.size) throw new Error("Paper feed format changed");
  let selection = [...papers.values()];
  if (period === "daily" && selection.length) {
    const days = selection.map(p => p.featuredAt?.slice(0, 10)).filter((d): d is string => Boolean(d)).sort();
    const latest = days[days.length - 1];
    if (!latest) throw new Error("Daily edition dates unavailable");
    selection = selection.filter(p => p.featuredAt?.slice(0, 10) === latest);
  }
  return selection.sort((a, b) => (b.upvotes ?? -1) - (a.upvotes ?? -1));
}

export function discoverPaperHref(paper: Pick<TrendingPaper, "title">): string {
  return `/discover?query=${encodeURIComponent(paper.title.slice(0, 500))}`;
}

/** Revalidate browser-local snapshots before rendering URLs or searchable content. */
export function readSavedPapers(raw: string | null): TrendingPaper[] {
  try {
    const items: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(items)) return [];
    const entries = items.slice(0, 60).map(value => {
      const p = record(value);
      return { thumbnail: p.thumbnail, paper: { ...p, summary: p.abstract, authors: Array.isArray(p.authors) ? p.authors.map(name => ({ name })) : [], submittedOnDailyAt: p.featuredAt, ai_keywords: p.keywords, githubRepo: p.githubUrl, mediaUrls: Array.isArray(p.media) ? p.media.map(m => record(m).url) : [] } };
    });
    return normalizeTrendingPapers(entries);
  } catch { return []; }
}
