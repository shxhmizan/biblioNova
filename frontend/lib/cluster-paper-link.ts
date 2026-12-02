import type { ClusterPaper } from "@/lib/types";

export function clusterPaperLink(paper: ClusterPaper): { href: string; label: string } | null {
  const doi = (paper.doi ?? "").trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  if (/^10\.\d{4,9}\/\S+$/i.test(doi)) {
    // Encode the DOI path so embedded URL punctuation cannot change its meaning.
    return { href: `https://doi.org/${doi.split("/").map(encodeURIComponent).join("/")}`, label: "DOI" };
  }
  try {
    const url = new URL((paper.url ?? "").trim());
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) {
      return { href: url.href, label: "Source" };
    }
  } catch { /* A missing source URL can fall back to an explicitly labelled search. */ }
  return paper.title?.trim()
    ? { href: `https://scholar.google.com/scholar?q=${encodeURIComponent(paper.title.trim())}`, label: "Search by title" }
    : null;
}
