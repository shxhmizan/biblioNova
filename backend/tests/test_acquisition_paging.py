import httpx
import pytest
from mcp_servers.data_acquisition import sources

REAL_CLIENT = httpx.AsyncClient


def mock_client(monkeypatch, handler):
    monkeypatch.setattr(sources.httpx, "AsyncClient", lambda **kwargs: REAL_CLIENT(transport=httpx.MockTransport(handler), **kwargs))


@pytest.mark.asyncio
async def test_openalex_fetches_multiple_pages_and_truncates(monkeypatch):
    monkeypatch.setattr(sources, "OPENALEX_PAGE_SIZE", 2)
    pages = []
    def handler(request):
        page = int(request.url.params["page"]); pages.append(page)
        assert request.url.params["per_page"] == "2"
        return httpx.Response(200, json={"results": [{"id": f"W{page * 2 + i}", "display_name": f"Paper {page}-{i}"} for i in range(2)]})
    mock_client(monkeypatch, handler)
    records = await sources.search_openalex("ai", 5, year_from=2020)
    assert len(records) == 5
    assert len({r["source_id"] for r in records}) == 5
    assert pages == [1, 2, 3]


@pytest.mark.asyncio
async def test_openalex_keeps_prior_pages_on_failure_and_obeys_cap(monkeypatch):
    monkeypatch.setattr(sources, "OPENALEX_PAGE_SIZE", 2)
    monkeypatch.setattr(sources, "OPENALEX_MAX_RESULTS", 4)
    pages = []
    def handler(request):
        page = int(request.url.params["page"]); pages.append(page)
        return httpx.Response(200, json={"results": [{"id": f"W{page}-{i}"} for i in range(2)]})
    mock_client(monkeypatch, handler)
    assert len(await sources.search_openalex("ai", 20)) == 4
    assert pages == [1, 2]
    def failure(request):
        return httpx.Response(503) if int(request.url.params["page"]) > 1 else httpx.Response(200, json={"results": [{"id": "W1"}, {"id": "W2"}]})
    mock_client(monkeypatch, failure)
    assert len(await sources.search_openalex("ai", 4)) == 2


@pytest.mark.asyncio
async def test_repeated_upstream_pages_do_not_loop(monkeypatch):
    monkeypatch.setattr(sources, "OPENALEX_PAGE_SIZE", 2)
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"results": [{"id": "W1"}, {"id": "W2"}]})
    mock_client(monkeypatch, handler)
    assert len(await sources.search_openalex("ai", 100)) == 2
    assert len(calls) == 2


def feed(start, size=2):
    return '<feed xmlns="http://www.w3.org/2005/Atom">' + ''.join(f'<entry><id>http://arxiv.org/abs/{i}</id><title>Paper {i}</title><published>2024-01-01T00:00:00Z</published></entry>' for i in range(start, start + size)) + '</feed>'


@pytest.mark.asyncio
async def test_arxiv_paginates_with_year_query_and_request_spacing(monkeypatch):
    monkeypatch.setattr(sources, "ARXIV_PAGE_SIZE", 2)
    monkeypatch.setattr(sources, "_last_arxiv_request", 0)
    starts, waits = [], []
    async def no_sleep(delay): waits.append(delay)
    monkeypatch.setattr(sources.asyncio, "sleep", no_sleep)
    def handler(request):
        start = int(request.url.params["start"]); starts.append(start)
        assert "submittedDate:[202001010000 TO 202612312359]" in request.url.params["search_query"]
        return httpx.Response(200, text=feed(start))
    mock_client(monkeypatch, handler)
    records = await sources.search_arxiv("ai", 5, 2020, 2026)
    assert len(records) == 5
    assert starts == [0, 2, 4]
    assert len(waits) == 2
    assert all(0 < delay <= 3 for delay in waits)


@pytest.mark.asyncio
async def test_arxiv_keeps_results_if_later_page_is_invalid(monkeypatch):
    monkeypatch.setattr(sources, "ARXIV_PAGE_SIZE", 2)
    async def no_sleep(_): pass
    monkeypatch.setattr(sources.asyncio, "sleep", no_sleep)
    mock_client(monkeypatch, lambda request: httpx.Response(200, text=feed(0) if request.url.params["start"] == "0" else "bad XML"))
    records = await sources.search_arxiv("ai", 5)
    assert len(records) == 2


def test_requested_limit_boundaries():
    from app.schemas import AcquisitionSearchRequest
    from pydantic import ValidationError
    assert AcquisitionSearchRequest(query="ai research", max_results=40_000).max_results == 40_000
    for limit in (4, 40_001):
        with pytest.raises(ValidationError): AcquisitionSearchRequest(query="ai research", max_results=limit)
