"""Capability-scoped MCP server: no model-supplied tenant IDs or paths.

Host supplies a private, bounded snapshot and tool allowlist over process environment.
This subprocess inherits no API key or database credentials.
"""

import asyncio
import json
import logging
import os
from pathlib import Path

from mcp.server.fastmcp import FastMCP
from pydantic import BaseModel, Field

mcp = FastMCP("report-evidence-server")
# Provider search URLs may contain private research directions.
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)


def snapshot():
    return json.loads(Path(os.environ["REPORT_MCP_SNAPSHOT"]).read_text())


class Query(BaseModel):
    query: str = Field("", max_length=300)
    offset: int = Field(0, ge=0, le=40000)
    limit: int = Field(10, ge=1, le=30)


def page(items, query="", offset=0, limit=10):
    args = Query(query=query, offset=offset, limit=limit)
    terms = set(args.query.casefold().split())
    ranked = sorted(items, key=lambda x: -sum(t in json.dumps(x).casefold() for t in terms))
    return {
        "items": ranked[args.offset : args.offset + args.limit],
        "total": len(items),
        "offset": args.offset,
        "provenance": "host-authorized project snapshot",
    }


def get_analysis_results() -> dict:
    """Read persisted completed-analysis results; never run analysis."""
    return snapshot()["analysis"]


def search_corpus(query: str = "", offset: int = 0, limit: int = 10) -> dict:
    """Search this project's authorized analysis corpus; relevance is lexical, not a probability."""
    return page(snapshot().get("corpus", []), query, offset, limit)


async def search_external_papers(query: str = "", offset: int = 0, limit: int = 10) -> dict:
    """Explicit provider search, only for the host-approved query; no arbitrary URLs."""
    from mcp_servers.data_acquisition.sources import search_arxiv, search_openalex

    args = Query(query=query, offset=offset, limit=limit)
    if args.query != snapshot().get("external_query") or args.offset:
        raise ValueError("Only the host-approved external search is permitted")
    records = []
    errors = []

    async def fetch(name, search):
        try:
            found = await asyncio.wait_for(search(args.query, max_results=min(15, args.limit)), 25)
            return [{**r, "source": name} for r in found], []
        except Exception:
            return [], [{"source": name, "error": "Provider retrieval failed or timed out"}]

    results = await asyncio.gather(fetch("openalex", search_openalex), fetch("arxiv", search_arxiv))
    for found, failures in results:
        records.extend(found)
        errors.extend(failures)
    return {
        "items": records[:30],
        "errors": errors,
        "provenance": {"query": args.query, "sources": ["openalex", "arxiv"]},
    }


def get_paper_metadata(paper_id: str) -> dict:
    """Return metadata and acquisition provenance for a permitted paper."""
    p = next((p for p in snapshot().get("papers", []) if p["id"] == paper_id), None)
    if not p:
        raise ValueError("Paper not accessible")
    return {k: v for k, v in p.items() if k != "notes"}


def get_paper_content(paper_id: str, offset: int = 0, limit: int = 10) -> dict:
    """Return a page of passages with physical PDF page indices and content hashes."""
    get_paper_metadata(paper_id)
    return page(
        [p for p in snapshot().get("passages", []) if p["paper_id"] == paper_id],
        offset=offset,
        limit=limit,
    )


def search_evidence(query: str = "", offset: int = 0, limit: int = 10) -> dict:
    """Retrieve passages only from the approved, host-scoped evidence collection."""
    return page(snapshot().get("passages", []), query, offset, limit)


def get_source_passage(passage_id: str) -> dict:
    """Inspect an exact approved passage by stable identifier."""
    p = next((p for p in snapshot().get("passages", []) if p["id"] == passage_id), None)
    if not p:
        raise ValueError("Passage not accessible")
    return p


TOOLS = [
    get_analysis_results,
    search_corpus,
    search_external_papers,
    get_paper_metadata,
    get_paper_content,
    search_evidence,
    get_source_passage,
]
allowed = set(os.environ.get("REPORT_MCP_TOOLS", "").split(","))
for tool in TOOLS:
    if tool.__name__ in allowed:
        mcp.tool()(tool)

if __name__ == "__main__":
    mcp.run()
