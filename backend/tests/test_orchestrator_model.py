"""Configuration and wire-format regressions; no paid provider calls."""

from unittest.mock import AsyncMock

import httpx
import pytest

from agents.nodes import coordinator
from app.config import Settings
from app.reporting import provider
from app.reporting.autonomy_schemas import Action
from app.routers import report_conversation


def test_shared_model_does_not_change_content_roles(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-only")
    monkeypatch.setenv("ORCHESTRATOR_MODEL", "anthropic/claude-haiku-5.5")
    monkeypatch.setenv("OPENROUTER_MODEL", "existing-analysis-model")
    monkeypatch.setenv("REPORT_COORDINATOR_MODEL", "obsolete-report-override")
    for role in ("WRITER", "LITERATURE", "REVIEW"):
        monkeypatch.setenv(f"REPORT_{role}_MODEL", f"existing-{role.lower()}")
    settings = Settings(_env_file=None)
    assert settings.report_coordinator_model == settings.orchestrator_model
    assert settings.openrouter_model == "existing-analysis-model"
    assert settings.report_writer_model == "existing-writer"
    assert settings.report_literature_model == "existing-literature"
    assert settings.report_review_model == "existing-review"
    monkeypatch.setattr(coordinator, "settings", settings)
    llm = coordinator.build_routing_llm()
    assert llm.model_name == settings.report_coordinator_model
    assert llm.temperature is None
    assert llm.extra_body == {"reasoning": {"enabled": False}}


@pytest.mark.asyncio
async def test_report_preflight_uses_shared_model(monkeypatch):
    settings = Settings(_env_file=None, orchestrator_model="shared-test-model")
    monkeypatch.setattr(report_conversation, "settings", settings)
    lookup = AsyncMock(side_effect=lambda model: {"model": model})
    monkeypatch.setattr(provider, "model_info", lookup)
    infos = await report_conversation.infos()
    assert infos["coordinator"]["model"] == "shared-test-model"
    assert infos["writer"]["model"] == settings.report_writer_model


@pytest.mark.asyncio
@pytest.mark.parametrize("model", ["anthropic/claude-haiku-5.5", "qwen/qwen3-235b-a22b-2507"])
async def test_coordinator_payload_preserves_schema_and_provider_guards(monkeypatch, model):
    monkeypatch.setattr(provider.settings, "openrouter_api_key", "test-only")
    action = Action(action="inspect_analysis", summary="Inspect saved analysis")
    post = AsyncMock(
        return_value=httpx.Response(
            200,
            json={
                "choices": [
                    {"finish_reason": "stop", "message": {"content": action.model_dump_json()}}
                ],
                "usage": {"cost": 0},
            },
        )
    )
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    info = {"model": model, "input_rate": 1e-7, "output_rate": 5e-7}
    result, _ = await provider.generate(
        info, Action, {"allowed_actions": ["inspect_analysis"]}, "test"
    )
    assert result["action"] == "inspect_analysis"
    payload = post.call_args.kwargs["json"]
    assert payload["provider"]["require_parameters"] is True
    assert payload["provider"]["allow_fallbacks"] is False
    assert payload["response_format"]["json_schema"]["strict"] is True
    assert payload["response_format"]["json_schema"]["schema"]["properties"]["action"]["enum"] == [
        "inspect_analysis"
    ]
    if model.endswith("5.5"):
        assert "temperature" not in payload
        assert payload["reasoning"] == {"enabled": False}
    else:
        assert payload["temperature"] == 0
        assert "reasoning" not in payload
