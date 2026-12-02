"""HTTP calls to OpenAlex and arXiv, normalized into a uniform record schema.

Both sources are paginated within their public search-window limits.
Failed pages retain earlier records; a flaky source must not sink the search.
"""

import asyncio
import time
import xml.etree.ElementTree as ET
from datetime import datetime

import httpx

OPENALEX_BASE_URL = "https://api.openalex.org/works"
ARXIV_BASE_URL = "https://export.arxiv.org/api/query"
REQUEST_TIMEOUT_SECONDS = 30.0
OPENALEX_PAGE_SIZE = 100
OPENALEX_MAX_RESULTS = 10_000
ARXIV_PAGE_SIZE = 2_000
ARXIV_MAX_RESULTS = 30_000
_arxiv_lock = asyncio.Lock()
_last_arxiv_request = 0.0

ARXIV_NS = {"atom": "http://www.w3.org/2005/Atom"}


def _reconstruct_abstract(inverted_index: dict[str, list[int]] | None) -> str:
    """OpenAlex returns abstracts as a word -> [positions] inverted index, not text."""
    if not inverted_index:
        return ""
    positions: dict[int, str] = {}
    for word, idxs in inverted_index.items():
        for i in idxs:
            positions[i] = word
    return " ".join(positions[i] for i in sorted(positions))


def normalize_openalex_work(work: dict) -> dict:
    authorships = work.get("authorships") or []
    authors = [a.get("author", {}).get("display_name", "") for a in authorships]
    authors = [a for a in authors if a]

    primary_location = work.get("primary_location") or {}
    source = primary_location.get("source") or {}
    venue = source.get("display_name") or ""

    doi = work.get("doi") or ""
    if doi.startswith("https://doi.org/"):
        doi = doi[len("https://doi.org/") :]

    return {
        "source": "openalex",
        "source_id": work.get("id", ""),
        "title": work.get("display_name") or "",
        "authors": authors,
        "year": work.get("publication_year"),
        "venue": venue,
        "abstract": _reconstruct_abstract(work.get("abstract_inverted_index")),
        "doi": doi,
        "times_cited": work.get("cited_by_count"),
        "is_oa": bool((work.get("open_access") or {}).get("is_oa", False)),
        "url": work.get("id", ""),
    }


async def search_openalex(
    query: str,
    max_results: int = 50,
    year_from: int | None = None,
    year_to: int | None = None,
    mailto: str | None = None,
) -> list[dict]:
    filters = []
    if year_from is not None:
        filters.append(f"publication_year:>{year_from - 1}")
    if year_to is not None:
        filters.append(f"publication_year:<{year_to + 1}")

    params: dict[str, str | int] = {
        "search": query,
        "per_page": min(max(max_results, 1), OPENALEX_PAGE_SIZE),
        "page": 1,
        "sort": "relevance_score:desc",
        "select": (
            "id,display_name,authorships,publication_year,primary_location,"
            "abstract_inverted_index,cited_by_count,doi,open_access"
        ),
    }
    if filters:
        params["filter"] = ",".join(filters)
    if mailto:
        params["mailto"] = mailto

    target = min(max_results, OPENALEX_MAX_RESULTS)
    records: list[dict] = []
    seen = set()
    async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS, follow_redirects=True) as client:
        while len(records) < target:
            try:
                response = await client.get(OPENALEX_BASE_URL, params=params)
                response.raise_for_status()
                data = response.json()
                works = data.get("results") or []
                if not isinstance(works, list) or not works:
                    break
                added = 0
                for work in works:
                    record = normalize_openalex_work(work)
                    key = record["source_id"]
                    if key and key not in seen:
                        seen.add(key)
                        records.append(record)
                        added += 1
                if not added or len(works) < params["per_page"]:
                    break
                params["page"] += 1
                if params["page"] * params["per_page"] > OPENALEX_MAX_RESULTS:
                    break
                await asyncio.sleep(0.1)
            except (httpx.HTTPError, ValueError, TypeError, AttributeError):
                break  # Keep successfully fetched pages if a later request fails.
    return records[:target]


def _text(el: ET.Element, tag: str) -> str:
    node = el.find(f"atom:{tag}", ARXIV_NS)
    return (node.text or "").strip() if node is not None and node.text else ""


def normalize_arxiv_entry(entry: ET.Element) -> dict:
    title = " ".join(_text(entry, "title").split())
    summary = " ".join(_text(entry, "summary").split())
    published = _text(entry, "published")

    year: int | None = None
    if published:
        try:
            year = datetime.fromisoformat(published.replace("Z", "+00:00")).year
        except ValueError:
            year = None

    authors = []
    for author_el in entry.findall("atom:author", ARXIV_NS):
        name_el = author_el.find("atom:name", ARXIV_NS)
        if name_el is not None and name_el.text:
            authors.append(name_el.text.strip())

    url = _text(entry, "id")

    return {
        "source": "arxiv",
        "source_id": url,
        "title": title,
        "authors": authors,
        "year": year,
        "venue": "arXiv",
        "abstract": summary,
        "doi": "",
        "times_cited": None,
        "is_oa": True,
        "url": url,
    }


async def search_arxiv(
    query: str,
    max_results: int = 50,
    year_from: int | None = None,
    year_to: int | None = None,
) -> list[dict]:
    target = min(max_results, ARXIV_MAX_RESULTS)
    search_query = f"all:{query}"
    if year_from is not None or year_to is not None:
        start_year = year_from or 1900
        end_year = year_to or 2100
        search_query = (
            f"({search_query}) AND submittedDate:[{start_year}01010000 TO {end_year}12312359]"
        )
    params = {
        "search_query": search_query,
        "start": 0,
        "max_results": min(max(target, 1), ARXIV_PAGE_SIZE),
        "sortBy": "relevance",
        "sortOrder": "descending",
    }
    records: list[dict] = []
    seen = set()
    global _last_arxiv_request
    async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS, follow_redirects=True) as client:
        while len(records) < target and params["start"] < ARXIV_MAX_RESULTS:
            try:
                # arXiv requests, including retries/top-ups, must be spaced apart.
                async with _arxiv_lock:
                    delay = max(0.0, 3.0 - (time.monotonic() - _last_arxiv_request))
                    if delay:
                        await asyncio.sleep(delay)
                    _last_arxiv_request = time.monotonic()
                    response = await client.get(ARXIV_BASE_URL, params=params)
                response.raise_for_status()
                root = ET.fromstring(response.text)
                entries = root.findall("atom:entry", ARXIV_NS)
                if not entries:
                    break
                added = 0
                for entry in entries:
                    record = normalize_arxiv_entry(entry)
                    key = record["source_id"]
                    if not key or "/api/errors" in key or key in seen:
                        continue
                    seen.add(key)
                    added += 1
                    year = record["year"]
                    if year_from is not None and (year is None or year < year_from):
                        continue
                    if year_to is not None and (year is None or year > year_to):
                        continue
                    records.append(record)
                if not added or len(entries) < params["max_results"]:
                    break
                params["start"] += len(entries)
            except (httpx.HTTPError, ET.ParseError, ValueError, TypeError):
                break
    return records[:target]
