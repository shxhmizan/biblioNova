"""Tolerant BibTeX parsing: one malformed entry must never abort the whole file.

bibtexparser's whole-file parser aborts on the first syntax error, which is
unusable for real Web of Science exports (missing braces, stray fields, etc.).
Instead we split the file into individual top-level entry blocks ourselves
(brace-balanced), then parse each block independently so a single bad entry
just gets logged and skipped.
"""

import re
from collections import Counter

import bibtexparser
from bibtexparser.bparser import BibTexParser

_RECORD_TYPES = {
    "article",
    "inproceedings",
    "proceedings",
    "incollection",
    "book",
    "misc",
    "conference",
}

_REQUIRED_FIELDS: dict[str, set[str]] = {
    "article": {"author", "title", "journal", "year"},
    "inproceedings": {"author", "title", "booktitle", "year"},
    "conference": {"author", "title", "year"},
    "proceedings": {"title", "year"},
    "incollection": {"author", "title", "booktitle", "year"},
    "book": {"author", "title", "year"},
    "misc": {"title", "year"},
}

_TIMES_CITED_RE = re.compile(r"(?:times cited|cited by):\s*(\d+)", re.IGNORECASE)


def split_entries(raw: str) -> list[str]:
    """Split raw BibTeX text into brace-balanced `@type{...}` blocks."""
    entries: list[str] = []
    i, n = 0, len(raw)
    while i < n:
        at = raw.find("@", i)
        if at == -1:
            break
        brace = raw.find("{", at)
        if brace == -1:
            break
        depth = 1
        j = brace + 1
        while j < n and depth > 0:
            if raw[j] == "{":
                depth += 1
            elif raw[j] == "}":
                depth -= 1
            j += 1
        entries.append(raw[at:j])
        i = j
    return entries


def _entry_type(block: str) -> str:
    match = re.match(r"@(\w+)", block)
    return match.group(1).lower() if match else ""


def _parse_times_cited(entry: dict) -> int | None:
    note = entry.get("note", "")
    match = _TIMES_CITED_RE.search(note)
    return int(match.group(1)) if match else None


def _parse_year(entry: dict) -> int | None:
    raw_year = entry.get("year", "").strip()
    return int(raw_year) if raw_year.isdigit() else None


def _parse_cited_references(entry: dict) -> list[str]:
    """Optional `cited-references` field: semicolon-separated citation keys this
    record cites. Not part of standard WoS BibTeX exports (which carry no
    reference lists) — populated only when the export/converter includes it.
    Absent for most corpora, in which case co-citation analysis has no data.
    """
    raw = entry.get("cited-references", "")
    return [key.strip() for key in raw.split(";") if key.strip()]


def parse_bibtex(content: str) -> dict:
    """Parse raw BibTeX content into validated records, skipping malformed entries.

    Returns:
        {
          "records": [{id, entry_type, author, title, journal, year, volume,
                       number, pages, doi, keywords, abstract, times_cited,
                       cited_references}, ...],
          "skipped": [{key, reason}, ...],
          "total_entries_found": int,
          "valid_count": int,
          "skipped_count": int,
        }
    """
    blocks = split_entries(content)
    records: list[dict] = []
    skipped: list[dict] = []
    seen_keys: set[str] = set()
    seen_dois: dict[str, str] = {}
    considered = 0
    excluded = []

    for block in blocks:
        entry_type = _entry_type(block)
        if entry_type in {"comment", "string", "preamble"}:
            excluded.append(
                {"entry_type": entry_type, "reason": "BibTeX directive, not a literature record"}
            )
            continue
        considered += 1
        if entry_type not in _RECORD_TYPES:
            skipped.append(
                {
                    "key": None,
                    "entry_type": entry_type,
                    "reason": "unsupported substantive entry type",
                }
            )
            continue

        parser = BibTexParser(common_strings=True)
        parser.ignore_nonstandard_types = False
        try:
            db = bibtexparser.loads(block, parser=parser)
        except Exception as exc:  # noqa: BLE001 - genuinely any parse failure must be tolerated
            skipped.append({"key": None, "reason": f"unparseable entry: {exc}"})
            continue

        if not db.entries:
            skipped.append({"key": None, "reason": "unparseable entry: no fields recognized"})
            continue

        entry = db.entries[0]
        key = entry.get("ID", "")

        original_key = key
        doi = entry.get("doi", "").strip().casefold()
        if key in seen_keys and doi and seen_dois.get(key) and doi != seen_dois[key]:
            # Scopus can reuse author-year keys for distinct DOI records.
            suffix = 2
            while f"{original_key}__{suffix}" in seen_keys:
                suffix += 1
            key = f"{original_key}__{suffix}"
        if key in seen_keys:
            skipped.append({"key": key, "reason": f"duplicate citation key: {key}"})
            continue

        required = _REQUIRED_FIELDS.get(entry_type, {"title", "year"})
        missing = sorted(f for f in required if not entry.get(f, "").strip())
        if missing:
            skipped.append(
                {"key": key or None, "reason": f"missing required field(s): {', '.join(missing)}"}
            )
            continue

        year = _parse_year(entry)
        if year is None:
            skipped.append({"key": key, "reason": "invalid or non-numeric year"})
            continue

        seen_keys.add(key)
        seen_dois[key] = doi
        records.append(
            {
                "id": key,
                "original_citation_key": original_key,
                "entry_type": "inproceedings" if entry_type == "conference" else entry_type,
                "original_entry_type": entry_type,
                "provenance": {
                    "source": entry.get("source", "BibTeX"),
                    "parser_version": "scopus-v2",
                },
                "author": entry.get("author", ""),
                "title": entry.get("title", ""),
                "journal": entry.get("journal") or entry.get("booktitle") or "",
                "year": year,
                "volume": entry.get("volume", ""),
                "number": entry.get("number", ""),
                "pages": entry.get("pages", ""),
                "doi": entry.get("doi", ""),
                "keywords": "; ".join(
                    dict.fromkeys(
                        k.strip()
                        for field in (
                            "keywords",
                            "author_keywords",
                            "index_keywords",
                            "keywords-plus",
                        )
                        for k in entry.get(field, "").split(";")
                        if k.strip()
                    )
                ),
                "keyword_fields": {
                    k: entry[k]
                    for k in ("keywords", "author_keywords", "index_keywords", "keywords-plus")
                    if k in entry
                },
                "citation_count_known": _parse_times_cited(entry) is not None,
                "venue_field": "journal"
                if entry.get("journal")
                else "booktitle"
                if entry.get("booktitle")
                else None,
                "abstract": entry.get("abstract", ""),
                "times_cited": _parse_times_cited(entry),
                "cited_references": _parse_cited_references(entry),
            }
        )

    return {
        "parser_version": "scopus-v2",
        "blocks_found": len(blocks),
        "excluded": excluded,
        "excluded_count": len(excluded),
        "records": records,
        "skipped": skipped,
        "total_entries_found": considered,
        "valid_count": len(records),
        "skipped_count": len(skipped),
    }


def extract_metadata(records: list[dict], skipped: list[dict] | None = None) -> dict:
    """Compute corpus-level stats from already-parsed records."""
    skipped = skipped or []
    years = [r["year"] for r in records if r.get("year")]
    authors: Counter[str] = Counter()
    journals: Counter[str] = Counter()
    for r in records:
        for name in r.get("author", "").split(" and "):
            name = name.strip()
            if name:
                authors[name] += 1
        journal = r.get("journal", "").strip()
        if journal:
            journals[journal] += 1

    return {
        "record_count": len(records),
        "valid_count": len(records),
        "skipped_count": len(skipped),
        "year_min": min(years) if years else None,
        "year_max": max(years) if years else None,
        "citation_counts_known": sum(r.get("times_cited") is not None for r in records),
        "citation_counts_missing": sum(r.get("times_cited") is None for r in records),
        "unique_authors": len(authors),
        "unique_journals": len(journals),
        "skipped": skipped,
    }
