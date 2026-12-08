"""Offline OpenRouter response regressions; no network or paid model calls."""

import json
from unittest.mock import AsyncMock

import httpx
import pytest

from app.reporting import provider
from app.reporting.schemas import SectionContent

pytestmark = pytest.mark.usefixtures("researcher_access")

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


@pytest.mark.asyncio
async def test_bounded_recovery_reports_validation_issues_without_source_output(monkeypatch):
    responses = [
        {"paragraphs": [], "missing_evidence": []},
        CONTENT,
    ]
    post = AsyncMock(
        side_effect=[
            httpx.Response(
                200,
                json={
                    "choices": [
                        {"finish_reason": "stop", "message": {"content": json.dumps(body)}}
                    ],
                    "usage": {"cost": 0.00001},
                },
            )
            for body in responses
        ]
    )
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    output, usage = await provider.generate(INFO, SectionContent, {}, "recovery")
    assert output == CONTENT and post.await_count == 2
    repair = post.call_args_list[1].kwargs["json"]["messages"][1]["content"]
    assert "paragraphs" in repair and "too_short" in repair
    assert usage["validation_errors"][0]["issues"][0]["loc"] == ["paragraphs"]
    assert "input" not in usage["validation_errors"][0]["issues"][0]


def test_context_estimate_is_shared_and_not_byte_count():
    context = {"request": "A feasible proposed study with evidence. " * 200}
    estimate = provider.request_size(SectionContent, context)
    assert 1000 < estimate < len(json.dumps(context).encode())
    # UTF-8 evidence is not assumed to tokenize like English.
    assert provider.input_size("", "研究" * 20, {}) > 500 + 100


def test_patterned_fields_compile_for_xgrammar_without_weakening_local_validation():
    from pydantic import ValidationError

    from app.reporting.dag_schemas import GraphOutlinePlan, PlannedSection

    schema = provider.response_schema(GraphOutlinePlan, {})
    field = schema["$defs"]["PlannedSection"]["properties"]["id"]
    assert "pattern" in field
    assert "maxLength" not in field and "minLength" not in field
    assert PlannedSection.model_json_schema()["properties"]["id"]["maxLength"] == 5
    with pytest.raises(ValidationError):
        PlannedSection(id="1.12345", chapter="1", title="Invalid section")


def test_compact_outline_schema_respects_requested_length_and_fixed_chapter_titles():
    from app.reporting.dag_schemas import GraphOutlinePlan

    schema = provider.response_schema(
        GraphOutlinePlan,
        {
            "authenticated_request": "Write exactly one substantive section per chapter.",
            "available_sources": [{"id": "owned-source-id"}],
        },
    )
    assert schema["properties"]["sections"]["maxItems"] == 2
    planned = schema["$defs"]["PlannedSection"]["properties"]
    for key in ("source_ids", "essential_source_ids"):
        assert planned[key]["items"]["enum"] == ["owned-source-id"]
    assert schema["properties"]["chapter_titles"]["items"]["enum"] == [
        "Introduction",
        "Literature Review",
        "Methodology",
    ]
    assert (
        provider.response_schema(GraphOutlinePlan, {})["properties"]["sections"]["maxItems"] == 24
    )


@pytest.mark.asyncio
async def test_provider_rejection_records_private_diagnostic_without_changing_public_error(
    monkeypatch,
):
    monkeypatch.setattr(
        httpx.AsyncClient,
        "post",
        AsyncMock(
            return_value=httpx.Response(
                400,
                json={
                    "error": {
                        "message": "Provider returned error",
                        "metadata": {
                            "provider_name": "test",
                            "raw": json.dumps(
                                {"error": {"message": "Unsupported schema constraint"}}
                            ),
                        },
                    }
                },
            )
        ),
    )
    with pytest.raises(provider.ProviderFailure, match="HTTP 400") as error:
        await provider.generate(INFO, SectionContent, {}, "request")
    assert error.value.usage["provider_error"]["detail"] == "Unsupported schema constraint"
    assert "schema constraint" not in str(error.value)
    from app.reporting.autonomy import merge_usage

    assert merge_usage({}, error.value.usage)["provider_error"]["provider"] == "test"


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
