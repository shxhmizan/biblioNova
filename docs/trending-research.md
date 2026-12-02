# Trending research library

`/trending` is an idea-discovery library before analysis. Discover and Trending live
in the main desktop and mobile navigation. `/discover?query=...` reuses the analysis
acquisition workspace, prefills a paper title, and waits for the user to search or
run analysis. The upload workflow remains available at `/analyze`.

## Implemented data source

The public Next.js route `/api/trending?period=daily|weekly|monthly` fetches
`https://huggingface.co/api/daily_papers` on the server. No API key, model call,
database migration or report-worker change is required. Fetches have a 12-second
deadline and a 30-minute Next.js source-data cache. Invalid periods return 400;
source failures return a retryable 502 with no invented/sample papers.

While the library is mounted, the visible tab checks the feed every 30 minutes.
Returning to the tab or window also checks it, with a one-minute throttle to
coalesce focus/visibility events and no overlapping requests. Hidden tabs skip
polling. The Refresh button checks immediately; the upstream 30-minute cache
still applies. Each client request has a 20-second deadline, and leaving the
page or changing periods cancels pending work. Existing cards and search text
remain visible during refresh; failures retain the last successful selection.
“Last checked” shows the successful response time, not the source's last change
time, and remains unchanged after a failed request.

The source pool is bounded to 60 items. Daily shows the latest available featured
date within that pool, including on weekends. Weekly uses the current UTC ISO week;
monthly uses the current UTC calendar month. Publication dates and featured dates
are different: a paper published earlier can legitimately be featured this week.
Entries without valid IDs/titles are omitted, duplicates are removed, and current
cumulative community upvotes determine ordering within the selection. Missing
vote counts remain unknown. This is not a claim to rank every paper or measure
votes gained within the period. Abstracts are original source abstracts, while
topic tags come from Hugging Face and may be AI-generated.

Live checks on 20 November 2026 UTC found that `sort=trending` returned a global
list even with `date`, `week` or `month` filters. The integration therefore omits
that flag and ranks the period feed locally. The default no-date response also
contained multiple featured dates; Daily explicitly retains the latest one.
These source behaviors are protected by focused regression checks.

Saved papers are validated snapshots in browser local storage, limited to 60.
They survive page reloads but do not sync between accounts or devices. Source
metadata and abstracts are preserved; GitHub links accept only HTTPS github.com
URLs. Paper and discussion links are built from validated arXiv identifiers.

Cards include source thumbnails and galleries of up to four uploaded images or
video demos, plus the thumbnail. Only HTTPS media on Hugging Face's thumbnail and
upload CDNs is accepted. Images load lazily and videos load/play only after a
click, with native controls, muted sound and inline playback. Galleries also
appear in the larger paper viewer. Missing or failed media falls back to a paper
placeholder; a video is never invented for a paper without one. Old saved-paper
snapshots remain readable, and newly saved snapshots retain their media.
The collection cards show only the preview, title and authors. Clicking a title
opens the full paper view with abstract, dates, topics, votes, branded source
links, saving and related-paper discovery. Source/ranking notes live behind the
header info icon.

## Recommended sources for expansion

| Source | Useful for | Access and limitations |
| --- | --- | --- |
| [Hugging Face Papers](https://huggingface.co/docs/huggingface_hub/en/package_reference/hf_api#huggingface_hub.HfApi.list_daily_papers) | Community attention, daily/weekly/monthly AI paper selections | Public endpoint used by the open-source `huggingface_hub` SDK; predominantly AI/ML, not all disciplines. Implemented here. |
| [OpenAlex](https://help.openalex.org/api/) | Broad scholarly metadata, topics, citations, DOI matching | CC0 data, basic keyless API access and a free API-key tier; heavier usage is metered. Existing BiblioNova acquisition already supports OpenAlex. |
| [arXiv](https://info.arxiv.org/help/api/index.html) | New preprints and category/date feeds | Public API, existing BiblioNova acquisition support; newness does not establish popularity. Respect the documented request limits. |

An open-source client is different from a hosted API or open-data licence. Do not
assume every paper's full text is licensed for redistribution just because its
metadata is available from one of these services.

For a future all-discipline trend ranking, ingest metadata periodically, deduplicate
by DOI/arXiv ID, and store dated snapshots of citation and community counts. Rank
changes between snapshots, with time decay and minimum evidence. That would
measure attention growth; the current cumulative counts cannot establish daily,
weekly or monthly growth. Keep source-specific metrics visible instead of mixing
votes and citations into an unexplained score. No scheduled ingestion, historical
snapshots, new accounts or paid services were added in this change.
