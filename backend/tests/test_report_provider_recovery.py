"""Offline OpenRouter response regressions; no network or paid model calls."""

import json
from unittest.mock import AsyncMock

import httpx
import pytest

from app.reporting import provider
from app.reporting.schemas import SectionContent

INFO = {"model": "test", "input_rate": 1e-7, "output_rate": 1e-7}
CONTENT = {
    "paragraphs": [{"text": "Proposed study.", "kind": "proposed_work", "citations": []}],
    "missing_evidence": [],
}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "usage",
    [
        None,
        {},
        {"cost": None, "completion_tokens_details": None},
        {"cost": "invalid", "completion_tokens_details": []},
    ],
)
@pytest.mark.parametrize("section", [None, "1.1", {"id": "1.1"}])
async def test_nullable_usage_does_not_destroy_successful_output(monkeypatch, usage, section):
    response = {
        "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(CONTENT)}}],
        "usage": usage,
    }
    monkeypatch.setattr(provider.settings, "openrouter_api_key", "test-only")
    monkeypatch.setattr(
        httpx.AsyncClient,
        "post",
        AsyncMock(
            return_value=httpx.Response(
                200, json=response, request=httpx.Request("POST", "https://test.invalid")
            )
        ),
    )
    output, recorded = await provider.generate(
        INFO, SectionContent, {"section": section}, "request"
    )
    assert output == CONTENT
    assert recorded["estimated_cost"] and recorded["cost_micros"] > 0
    assert recorded["calls"][0]["reasoning_tokens"] is None
    assert recorded["calls"][0]["section"] == ("1.1" if section else None)
    assert recorded["calls"][0]["duration_seconds"] >= 0


@pytest.mark.asyncio
async def test_http_200_error_body_is_not_a_success_or_leaked(monkeypatch):
    monkeypatch.setattr(provider.settings, "openrouter_api_key", "test-only")
    monkeypatch.setattr(
        httpx.AsyncClient,
        "post",
        AsyncMock(
            return_value=httpx.Response(
                200,
                json={
                    "error": {"code": 502, "message": "private paper and secret"},
                    "usage": {"cost": 0.001},
                },
                request=httpx.Request("POST", "https://test.invalid"),
            )
        ),
    )
    with pytest.raises(provider.ProviderFailure, match="502") as error:
        await provider.generate(INFO, SectionContent, {}, "request")
    assert "private" not in str(error.value)
    assert error.value.usage["cost_micros"] == 1000


def test_context_estimate_is_shared_and_not_byte_count():
    context = {"request": "A feasible proposed study with evidence. " * 200}
    estimate = provider.request_size(SectionContent, context)
    assert 1000 < estimate < len(json.dumps(context).encode())
    # UTF-8 evidence is not assumed to tokenize like English.
    assert provider.input_size("", "研究" * 20, {}) > 500 + 100


@pytest.mark.asyncio
async def test_total_provider_deadline_stops_keepalive_stalls(monkeypatch):
    class Expired:
        async def __aenter__(self):
            raise TimeoutError()

        async def __aexit__(self, *args):
            pass

    monkeypatch.setattr(provider.settings, "openrouter_api_key", "test-only")
    monkeypatch.setattr(provider.asyncio, "timeout", lambda seconds: Expired())
    with pytest.raises(provider.ProviderFailure, match="billing is uncertain") as error:
        await provider.generate(INFO, SectionContent, {}, "deadline-job")
    assert not error.value.retryable


def test_action_schema_contains_only_host_permitted_actions():
    from app.reporting.autonomy_schemas import Action

    schema = provider.response_schema(Action, {"allowed_actions": ["search_corpus", "clarify"]})
    assert schema["properties"]["action"]["enum"] == ["search_corpus", "clarify"]
    assert "inspect_analysis" not in schema["properties"]["action"]["enum"]
    with pytest.raises(provider.ProviderFailure, match="No report actions"):
        provider.response_schema(Action, {"allowed_actions": []})
