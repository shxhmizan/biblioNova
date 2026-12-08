"""Synthetic provider responses; real queue, ownership and export embedding."""
# ruff: noqa: F811

import base64
import io
from copy import deepcopy
from unittest.mock import AsyncMock
from zipfile import ZipFile

import pytest
from docx import Document
from PIL import Image
from sqlalchemy import select

from app.reporting import autonomy, dag, exports, infographics, provider
from app.reporting.autonomy_schemas import ReviewDecision
from app.reporting.dag_schemas import DraftPlan, DraftReview, GraphOutlinePlan, GraphResearchPlan
from app.reporting.models import ReportFile, ReportProject, ReportRun
from app.reporting.storage import storage
from tests.test_report_autonomy import agent, drain, start  # noqa: F401
from tests.test_report_dag import graph_agent  # noqa: F401
from tests.test_report_generation import get, project

pytestmark = pytest.mark.usefixtures("researcher_access")

METHOD = {
    "recommended_method": "Comparative mixed-method evaluation",
    "rationale": "Compare retrieval quality and investigate usability within the stated scope.",
    "alternatives": ["Survey only: captures perceptions but cannot compare retrieval quality."],
    "steps": [
        "Define questions",
        "Collect permitted data",
        "Compare baseline",
        "Review limitations",
    ],
    "data_collection": "Use a licensed document corpus; confirm access before collecting data.",
    "analysis": "Compare retrieval metrics and code qualitative feedback.",
    "evaluation": "Use held-out queries and a documented baseline.",
    "limitations": ["Proposed design; dataset access and feasibility remain unverified."],
}


def png():
    buffer = io.BytesIO()
    Image.new("RGB", (120, 160), "#f1f7f5").save(buffer, format="PNG")
    return buffer.getvalue()


@pytest.fixture
def fast_agent(graph_agent, monkeypatch):
    monkeypatch.setattr(autonomy, "FAST_PIPELINE", True)
    original = provider.generate

    async def generate(info, schema, context, request_id, **kwargs):
        if schema is DraftReview:
            output, usage = await original(info, ReviewDecision, context, request_id, **kwargs)
            return DraftReview.model_validate(output).model_dump(), usage
        if schema is DraftPlan:
            research, _ = await original(info, GraphResearchPlan, context, request_id, **kwargs)
            outline, _ = await original(info, GraphOutlinePlan, context, request_id, **kwargs)
            del graph_agent[-2:]
            graph_agent.append(("DraftPlan", deepcopy(context)))
            outline = {
                "introduction": [s for s in outline["sections"] if s["chapter"] == "1"],
                "literature_review": [s for s in outline["sections"] if s["chapter"] == "2"],
                "rationale": outline["rationale"],
            }
            return DraftPlan(research=research, outline=outline, methodology=METHOD).model_dump(), {
                "cost_micros": 10,
                "calls": [{"model": "test", "kind": "combined_plan"}],
            }
        return await original(info, schema, context, request_id, **kwargs)

    monkeypatch.setattr(provider, "generate", generate)
    monkeypatch.setattr(
        infographics,
        "model_info",
        AsyncMock(
            return_value={"model": "test-image", "input_rate": 0.000001, "output_rate": 0.000001}
        ),
    )
    image = AsyncMock(
        return_value=(png(), {"cost_micros": 200, "calls": [{"model": "test-image"}]})
    )
    monkeypatch.setattr(infographics, "generate", image)
    return graph_agent, image


def test_fast_flow_combines_plan_reuses_evidence_and_embeds_owned_image(
    client,
    db_session_factory,
    fast_agent,
):
    calls, image = fast_agent
    p = project(client, db_session_factory)
    run = start(client, p)
    drain(db_session_factory)
    saved = get(client, p["id"])
    with db_session_factory() as db:
        r = db.get(ReportRun, run["id"])
        assert r.status == "completed", [
            (t["id"], t["status"], t.get("error"))
            for t in r.context.get("graph", {}).get("tasks", {}).values()
        ]
        tasks = r.context["graph"]["tasks"]
        assert len([t for t in tasks.values() if t["kind"] == "synthesize"]) == 1
        assert not any(t["kind"] == "review_section" for t in tasks.values())
        assert r.context["graph"]["peak_dispatched"] == 2
        figure = next(t for t in tasks.values() if t["kind"] == "figure")
        row = db.get(ReportProject, p["id"])
        original_stamp = dag.input_stamp(db, row, r, figure)
        changed = deepcopy(row.state)
        changed["sections"]["1.1"]["content"]["paragraphs"][0]["text"] += " Correction."
        row.state = changed
        assert dag.input_stamp(db, row, r, figure) == original_stamp
        row.state = deepcopy(changed) | {
            "methodology": METHOD | {"rationale": "Different rationale"}
        }
        assert dag.input_stamp(db, row, r, figure) != original_stamp
        assert saved["state"]["methodology"] == METHOD
        diagram = saved["state"]["diagrams"][0]
        file = db.get(ReportFile, diagram["image_file_id"])
        assert file.project_id == p["id"] and file.kind == "infographic"
        state = exports.with_images(db, p["id"], saved["state"])
        assert base64.b64decode(state["diagrams"][0]["image_base64"]) == png()
        rendered, _ = exports.docx(state)
        with ZipFile(io.BytesIO(rendered)) as archive:
            assert png() in [
                archive.read(n) for n in archive.namelist() if n.startswith("word/media/")
            ]
        pdf, _ = exports.pdf(state)
        assert pdf.startswith(b"%PDF")
        result = db.scalar(
            select(ReportFile).where(ReportFile.project_id == p["id"], ReportFile.kind == "export")
        )
        with ZipFile(io.BytesIO(storage.read(result.storage_key))) as archive:
            assert png() in [
                archive.read(n) for n in archive.namelist() if n.startswith("word/media/")
            ]
    assert [name for name, _ in calls].count("DraftPlan") == 1
    assert [name for name, _ in calls].count("Action") == 1
    assert not any(name == "EvidenceMatrix" for name, _ in calls)
    planning = next(context for name, context in calls if name == "DraftPlan")
    assert "numerical_facts" not in planning["completed_analysis"]
    assert all(
        set(p["metadata"]) <= {"title", "author", "year", "doi"}
        for p in planning["available_sources"]
    )
    assert [name for name, _ in calls].count("ReviewDecision") == 1
    image.assert_awaited_once()
    response = client.get(f"/report-projects/{p['id']}/files/{diagram['image_file_id']}")
    assert response.headers["content-type"] == "image/png"
    assert response.content == png()
    assert "Recommended methodology (proposed)" not in "\n".join(
        p.text for p in Document(io.BytesIO(rendered)).paragraphs
    )


def test_export_cannot_embed_another_projects_image(client, db_session_factory):
    a, b = project(client, db_session_factory), project(client, db_session_factory)
    with db_session_factory() as db:
        key, digest = storage.put(png())
        file = ReportFile(
            project_id=a["id"],
            kind="infographic",
            storage_key=key,
            content_hash=digest,
            size=len(png()),
            metadata_json={"format": "png"},
        )
        db.add(file)
        db.flush()
        with pytest.raises(ValueError, match="outside this report"):
            exports.with_images(db, b["id"], {"diagrams": [{"image_file_id": file.id}]})
        storage.delete(key)


def test_infographic_rejects_remote_urls_and_non_png():
    with pytest.raises(ValueError):
        infographics.png_bytes("https://example.com/image.png")
    with pytest.raises((ValueError, OSError)):
        infographics.png_bytes(base64.b64encode(b"<svg/>").decode())
    assert infographics.png_bytes(base64.b64encode(png()).decode()) == png()


@pytest.mark.asyncio
async def test_image_timeout_is_billing_uncertain_and_never_retried(monkeypatch):
    import httpx

    monkeypatch.setattr(infographics.settings, "openrouter_api_key", "test")
    post = AsyncMock(side_effect=httpx.ReadTimeout("timeout"))
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    with pytest.raises(provider.ProviderFailure, match="billing uncertain"):
        await infographics.generate({"model": "test-image"}, "test")
    assert post.await_count == 1


def test_combined_schema_restricts_source_ids():
    schema = provider.response_schema(DraftPlan, {"available_sources": [{"id": "owned"}]})
    for name, chapter in (("IntroductionSection", "1"), ("LiteratureReviewSection", "2")):
        props = schema["$defs"][name]["properties"]
        assert props["source_ids"]["items"]["enum"] == ["owned"]
        assert props["chapter"]["const"] == chapter
    bounded = provider.response_schema(
        DraftPlan, {"authenticated_request": "one substantive section per chapter"}
    )
    props = bounded["$defs"]["DraftOutline"]["properties"]
    assert props["introduction"]["maxItems"] == props["literature_review"]["maxItems"] == 1


@pytest.mark.asyncio
async def test_image_request_uses_selected_model_and_accounts_reported_cost(monkeypatch):
    import httpx

    monkeypatch.setattr(infographics.settings, "openrouter_api_key", "test")
    response = httpx.Response(
        200,
        json={"data": [{"b64_json": base64.b64encode(png()).decode()}], "usage": {"cost": 0.123}},
    )
    post = AsyncMock(return_value=response)
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    raw, usage = await infographics.generate({"model": "chosen"}, "proposed design")
    assert raw == png() and usage["cost_micros"] == 123000
    payload = post.call_args.kwargs["json"]
    assert payload["model"] == "chosen" and payload["n"] == 1
    assert payload["response_format"] == "b64_json"
    assert "input_references" not in payload


def test_correction_changes_only_flagged_paragraph_and_runs_one_ai_review(
    client,
    db_session_factory,
    fast_agent,
    monkeypatch,
):
    from app.reporting.dag_schemas import DraftReview, ParagraphEdits
    from app.reporting.schemas import SectionContent

    calls, _ = fast_agent
    original = provider.generate
    before = {}
    review_calls = 0

    async def generate(info, schema, context, request_id, **kwargs):
        nonlocal review_calls
        if schema is DraftReview:
            review_calls += 1
            before.update(deepcopy(context["draft"]))
            return DraftReview(
                findings=["Qualify the proposed benefit."],
                revise_sections=["1.1"],
                paragraph_findings=[
                    {
                        "section_id": "1.1",
                        "paragraph_index": 0,
                        "reason": "Describe this as proposed work.",
                    }
                ],
            ).model_dump(), {"cost_micros": 10, "calls": []}
        if schema is ParagraphEdits:
            paragraph = deepcopy(context["current_content"]["paragraphs"][0])
            paragraph["text"] += " This remains a proposed comparison requiring validation."
            return ParagraphEdits(
                edits=[{"paragraph_index": 0, "paragraph": paragraph}]
            ).model_dump(), {"cost_micros": 10, "calls": []}
        output, usage = await original(info, schema, context, request_id, **kwargs)
        if schema is SectionContent:
            output["paragraphs"].append(
                {
                    "text": "Dataset access and licensing remain to be confirmed.",
                    "kind": "proposed_work",
                    "citations": [],
                }
            )
        return output, usage

    monkeypatch.setattr(provider, "generate", generate)
    p = project(client, db_session_factory)
    run = start(client, p)
    drain(db_session_factory)
    saved = get(client, p["id"])["state"]["sections"]
    with db_session_factory() as db:
        assert db.get(ReportRun, run["id"]).status == "completed"
    assert review_calls == 1
    assert saved["1.1"]["content"]["paragraphs"][1:] == before["1.1"]["paragraphs"][1:]
    assert saved["2.1"]["content"] == before["2.1"]
    assert saved["1.1"]["content"]["paragraphs"][0]["text"].endswith("requiring validation.")


def test_uncertain_image_failure_preserves_saved_sections_without_retry(
    client,
    db_session_factory,
    fast_agent,
    monkeypatch,
):
    from app.reporting.models import ReportJob

    _, image = fast_agent
    image.side_effect = provider.ProviderFailure("Image response missing; billing uncertain.")
    p = project(client, db_session_factory)
    run = start(client, p)
    drain(db_session_factory)
    saved = get(client, p["id"])
    assert set(saved["state"]["sections"]) == {"1.1", "2.1"}
    assert saved["state"]["methodology"] == METHOD
    with db_session_factory() as db:
        r = db.get(ReportRun, run["id"])
        assert r.status == "paused"
        assert db.scalar(
            select(ReportJob).where(
                ReportJob.project_id == p["id"], ReportJob.status == "billing_uncertain"
            )
        )
    image.assert_awaited_once()
