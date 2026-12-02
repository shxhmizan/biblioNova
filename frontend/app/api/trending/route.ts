import { isTrendPeriod, normalizeTrendingPapers, trendingRequest } from "@/lib/trending-papers";

export async function GET(request: Request) {
  const period = new URL(request.url).searchParams.get("period") ?? "daily";
  if (!isTrendPeriod(period)) return Response.json({ error: "Choose daily, weekly or monthly." }, { status: 400 });
  const { url, label } = trendingRequest(period);
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error("Source unavailable");
    const papers = normalizeTrendingPapers(await response.json(), period);
    const edition = period === "daily" && papers[0]?.featuredAt
      ? `Latest edition · ${new Date(papers[0].featuredAt).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}` : label;
    return Response.json({ period, label: edition, retrievedAt: new Date().toISOString(), papers });
  } catch {
    return Response.json({ error: "Hugging Face papers are unavailable right now. Please try again shortly." }, { status: 502 });
  }
}
