"""Real SSE decoding, accounting and ephemeral-preview fences; no paid requests."""

# ruff: noqa: F811
import asyncio
import json
from copy import deepcopy

import httpx
import pytest

from app.auth import Actor
from app.reporting import autonomy, domain, jobs, live, provider
from app.reporting.models import ReportJob, ReportProject
from app.reporting.schemas import SectionContent
from app.reporting.streaming import preview_text
from tests.test_report_autonomy import agent  # noqa: F401
from tests.test_report_parallel import prepare_pair

pytestmark = pytest.mark.usefixtures("researcher_access")

REAL_GENERATE = provider.generate

INFO = {"model": "test", "input_rate": 1e-7, "output_rate": 1e-7}
CONTENT = {
    "paragraphs": [
        {
            "text": "A proposed study will preserve evidence.",
            "kind": "proposed_work",
            "citations": [],
        }
    ],
    "missing_evidence": [],
}


class Bytes(httpx.AsyncByteStream):
    def __init__(self, content):
        self.content = content.encode()

    async def __aiter__(self):
        for i in range(0, len(self.content), 7):
            yield self.content[i : i + 7]


def wire(content, *, done=True, error=False):
    data = ": OPENROUTER PROCESSING\n\n"
    for i in range(0, len(content), 9):
        data += (
            "data: "
            + json.dumps(
                {
                    "id": "test-generation",
                    "model": "test",
                    "choices": [{"delta": {"content": content[i : i + 9]}}],
                }
            )
            + "\n\n"
        )
    if error:
        return (
            data
            + "data: "
            + json.dumps(
                {
                    "error": {"code": 502, "message": "private source and key"},
                    "usage": {"cost": 0.001},
                }
            )
            + "\n\n"
        )
    data += (
        "data: "
        + json.dumps(
            {
                "choices": [{"delta": {}, "finish_reason": "stop"}],
                "usage": {"cost": 0.001, "prompt_tokens": 20, "completion_tokens": 30},
            }
        )
        + "\n\n"
    )
    return data + ("data: [DONE]\n\n" if done else "")


def transport(monkeypatch, data):
    calls = []

    def handler(request):
        calls.append(json.loads(request.content))
        return httpx.Response(
            200, stream=Bytes(data), headers={"content-type": "text/event-stream"}
        )

    original = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw)
    )
    monkeypatch.setattr(provider.settings, "openrouter_api_key", "test-only")
    return calls


@pytest.mark.asyncio
async def test_real_stream_preserves_schema_usage_and_emits_prefixes(monkeypatch):
    text = json.dumps(CONTENT)
    calls = transport(monkeypatch, wire(text))
    prefixes = []

    async def progress(value):
        prefixes.append(value)

    result, usage = await provider.generate(
        INFO, SectionContent, {}, "stream-test", on_progress=progress
    )
    assert result == CONTENT
    assert any(0 < len(p) < len(text) for p in prefixes)
    assert usage["cost_micros"] == 1000
    assert usage["calls"][0]["completion_tokens"] == 30
    assert calls[0]["stream"] is True and "stream_options" not in calls[0]
    assert calls[0]["provider"]["require_parameters"] is True
    assert calls[0]["provider"]["allow_fallbacks"] is False
    assert calls[0]["response_format"]["json_schema"]["strict"] is True


@pytest.mark.asyncio
@pytest.mark.parametrize("error", [False, True])
async def test_broken_stream_never_blindly_retries_or_leaks_errors(monkeypatch, error):
    calls = transport(monkeypatch, wire(json.dumps(CONTENT), done=False, error=error))

    async def progress(value):
        pass

    with pytest.raises(provider.ProviderFailure) as exc:
        await provider.generate(INFO, SectionContent, {}, "stream-test", on_progress=progress)
    assert len(calls) == 1
    assert not exc.value.retryable
    assert "private" not in str(exc.value)
    if error:
        assert exc.value.usage["cost_micros"] == 1000
    else:
        assert "uncertain" in str(exc.value)


@pytest.mark.asyncio
async def test_invalid_complete_stream_keeps_bounded_schema_recovery(monkeypatch):
    calls = transport(monkeypatch, wire('{"wrong":"not a section"}'))

    async def progress(value):
        pass

    with pytest.raises(provider.ProviderFailure, match="schema") as exc:
        await provider.generate(INFO, SectionContent, {}, "stream-test", on_progress=progress)
    assert len(calls) == 2
    assert exc.value.usage["cost_micros"] == 2000


def test_partial_text_projection_handles_escapes_and_excludes_citations():
    text = 'Study "quotes", Unicode 研究 and new\nlines.'
    content = json.dumps(
        {
            "paragraphs": [{"text": text, "citations": [{"quote": "NOT PUBLIC PREVIEW"}]}],
            "reasoning": "NEVER SHOW",
        }
    )
    for end in range(len(content) + 1):
        result = preview_text(content[:end], {"text"})
        assert "NOT PUBLIC" not in result and "NEVER SHOW" not in result
    assert preview_text(content, {"text"}) == text


@pytest.mark.parametrize("fence", ["cancel", "edit", "lease"])
def test_preview_is_private_ephemeral_and_fenced(client, db_session_factory, agent, fence):
    p, _ = prepare_pair(client, db_session_factory)
    claimed = jobs.claim(db_session_factory)
    assert claimed
    jobs.publish_preview(
        db_session_factory,
        *claimed,
        {"text": "Incomplete unvalidated prose", "stage": "SectionContent", "section_id": "1.1"},
    )
    actor = Actor(user_id="11111111-1111-4111-8111-111111111111")
    assert live.previews(db_session_factory, p["id"], actor)[0]["text"]
    assert live.previews(db_session_factory, p["id"], Actor(user_id="another-owner")) == []
    with db_session_factory() as db:
        project = db.get(ReportProject, p["id"])
        assert project.state["sections"] == {}
        job = db.get(ReportJob, claimed[0])
        if fence == "cancel":
            job.cancel_requested = 1
        elif fence == "lease":
            job.lease_token = "replacement-lease"
        else:
            domain.save_revision(db, project, deepcopy(project.state))
        db.commit()
    assert live.previews(db_session_factory, p["id"], actor) == []
    with pytest.raises(asyncio.CancelledError):
        jobs.publish_preview(db_session_factory, *claimed, {"text": "Stale"})


def test_disconnect_does_not_cancel_durable_work(client, db_session_factory, agent):
    p, _ = prepare_pair(client, db_session_factory)
    claimed = jobs.claim(db_session_factory)
    actor = Actor(user_id="11111111-1111-4111-8111-111111111111")
    calls = 0

    async def disconnected():
        nonlocal calls
        calls += 1
        return calls > 1

    async def read():
        stream = live.events(db_session_factory, p["id"], actor, disconnected)
        assert '"items": []' in await anext(stream)
        with pytest.raises(StopAsyncIteration):
            await anext(stream)

    asyncio.run(read())
    with db_session_factory() as db:
        job = db.get(ReportJob, claimed[0])
        assert job.status == "running" and not job.cancel_requested


def test_stream_endpoint_checks_project_ownership(client):
    assert client.get("/report-projects/nonexistent/stream").status_code == 404


@pytest.mark.asyncio
async def test_choice_level_stream_error_is_not_retried(monkeypatch):
    data = (
        "data: "
        + json.dumps({"choices": [{"finish_reason": "error", "error": {"code": 502}}]})
        + "\n\n"
    )
    calls = transport(monkeypatch, data)

    async def progress(value):
        pass

    with pytest.raises(provider.ProviderFailure):
        await provider.generate(INFO, SectionContent, {}, "stream-test", on_progress=progress)
    assert len(calls) == 1


def test_slow_preview_storage_does_not_turn_each_token_into_a_database_write(
    client, db_session_factory, agent, monkeypatch
):
    import time
    from types import SimpleNamespace

    prepare_pair(client, db_session_factory)
    fixture_generate = provider.generate
    claimed = jobs.claim(db_session_factory)
    clock, published = [10.0], []
    monkeypatch.setattr(
        autonomy,
        "time",
        SimpleNamespace(
            monotonic=lambda: clock[0],
            time=time.time,
        ),
    )

    def slow_publish(*args):
        published.append(clock[0])
        clock[0] += 2  # A remote write takes longer than the publication interval.

    async def generate(info, schema, context, request_id, **kwargs):
        output, usage = await fixture_generate(info, schema, context, request_id)
        callback = kwargs.get("on_progress")
        if callback:
            await callback("")
            content = json.dumps(output)
            for end in range(1, len(content) + 1):
                await callback(content[:end])
            clock[0] += 1.1
            await callback(content)
        return output, usage

    monkeypatch.setattr(jobs, "publish_preview", slow_publish)
    monkeypatch.setattr(provider, "generate", generate)
    asyncio.run(jobs.run_claim(claimed, db_session_factory))
    assert len(published) == 3  # Initial, first visible text, and final coalesced update.
    with db_session_factory() as db:
        assert db.get(ReportJob, claimed[0]).status == "completed"


def test_worker_stream_preview_is_visible_before_validated_section_save(
    client, db_session_factory, agent, monkeypatch
):
    p, _ = prepare_pair(client, db_session_factory)
    fixture_generate = provider.generate
    claimed = jobs.claim(db_session_factory)
    original_client = httpx.AsyncClient
    observed = []
    actor = Actor(user_id="11111111-1111-4111-8111-111111111111")

    async def generate(info, schema, context, request_id, **kwargs):
        output, _ = await fixture_generate(info, schema, context, request_id)
        data = wire(json.dumps(output))

        class ObservedBytes(Bytes):
            async def __aiter__(self):
                async for chunk in super().__aiter__():
                    yield chunk
                    # The worker callback has persisted only display metadata so far.
                    previews = live.previews(db_session_factory, p["id"], actor)
                    if any(x.get("text") for x in previews):
                        with db_session_factory() as db:
                            assert "1.1" not in db.get(ReportProject, p["id"]).state["sections"]
                        observed.append(True)

        def handler(request):
            return httpx.Response(200, stream=ObservedBytes(data))

        monkeypatch.setattr(
            httpx,
            "AsyncClient",
            lambda **kw: original_client(transport=httpx.MockTransport(handler), **kw),
        )
        return await REAL_GENERATE(info, schema, context, request_id, **kwargs)

    monkeypatch.setattr(provider, "generate", generate)
    asyncio.run(jobs.run_claim(claimed, db_session_factory))
    assert observed
    with db_session_factory() as db:
        assert db.get(ReportJob, claimed[0]).status == "completed"
        assert "1.1" in db.get(ReportProject, p["id"]).state["sections"]
