# ruff: noqa: F811
"""Offline durable-queue tests: real saves/MCP, synthetic model responses and delays."""

import asyncio
import io
from copy import deepcopy

import pytest
from pydantic import ValidationError
from pypdf import PdfReader

from app.reporting import autonomy, domain, exports, jobs, provider
from app.reporting.autonomy_schemas import Action, OutlinePlan
from app.reporting.models import ReportProject, ReportRun
from app.reporting.schemas import OutlineItem, SectionContent, default_outline
from tests.test_report_autonomy import agent, drain, start  # noqa: F401
from tests.test_report_generation import get, project


pytestmark = pytest.mark.usefixtures("researcher_access")

def prepare_pair(client, factory):
    p = project(client, factory)
    run = start(client, p)
    for _ in range(12):
        with factory() as db:
            r = db.get(ReportRun, run["id"])
            pending = autonomy.pending_jobs(db, r)
            if len(pending) == 2:
                assert (
                    pending[0].payload["writing_snapshot"] == pending[1].payload["writing_snapshot"]
                )
                return p, run
        claimed = jobs.claim(factory)
        assert claimed
        asyncio.run(jobs.run_claim(claimed, factory))
    pytest.fail("No paired writing checkpoint")


def test_scope_and_dependencies():
    assert {s["chapter"] for s in default_outline()} == {"1", "2", "3"}
    with pytest.raises(ValidationError):
        OutlineItem(id="4.1", chapter="4", title="Invalid chapter")
    with pytest.raises(ValidationError):
        Action(action="draft_section", section_id="4.1", summary="Invalid chapter")
    with pytest.raises(ValidationError):
        OutlinePlan(
            sections=[
                OutlineItem(id="1.1", chapter="1", title="A", depends_on=["2.1"]),
                OutlineItem(id="2.1", chapter="2", title="B", depends_on=["1.1"]),
            ],
            chapter_titles=["Introduction", "Literature Review"],
            rationale="Cycle",
        )
    state = {
        "outline": [
            dict(id="1.1", chapter="1", title="Background"),
            dict(id="1.2", chapter="1", title="Conclusion"),
        ]
    }
    assert not autonomy.section_ready(state, "1.2", [])
    assert autonomy.section_ready(state, "1.2", ["1.1"])
    state["outline"].append(dict(id="1.3", chapter="1", title="Synthesis"))
    assert not autonomy.section_ready(state, "1.2", ["1.1"])
    assert autonomy.section_ready(state, "1.2", ["1.1", "1.3"])


def test_parallel_overlap_and_progressive_save(client, db_session_factory, agent, monkeypatch):
    p, run = prepare_pair(client, db_session_factory)
    original = provider.generate
    entered = set()
    gate = asyncio.Event()

    async def delayed(info, schema, context, request_id, **kw):
        if schema == SectionContent:
            entered.add(context["section"]["id"])
            if len(entered) == 2:
                gate.set()
            await asyncio.wait_for(gate.wait(), 2)
            if context["section"]["id"] == "2.1":
                await asyncio.sleep(0.05)
                # First section must be readable through the real endpoint before this finishes.
                saved = get(client, p["id"])
                assert "1.1" in saved["state"]["sections"]
                assert "2.1" not in saved["state"]["sections"]
                assert saved["state"]["sections"]["1.1"]["review_status"] == "draft"
        return await original(info, schema, context, request_id, **kw)

    monkeypatch.setattr(provider, "generate", delayed)

    async def run_pair():
        first, second = jobs.claim(db_session_factory), jobs.claim(db_session_factory)
        assert first and second and jobs.claim(db_session_factory) is None
        await asyncio.gather(
            jobs.run_claim(first, db_session_factory), jobs.run_claim(second, db_session_factory)
        )

    asyncio.run(run_pair())
    assert entered == {"1.1", "2.1"}
    drain(db_session_factory)
    assert (
        client.get(f"/report-projects/{p['id']}/conversation").json()["run"]["status"]
        == "completed"
    )
    assert sum(name == "SectionContent" for name, _ in agent) == 2


@pytest.mark.parametrize("failure", ["provider", "edit", "cancel", "budget"])
def test_parallel_fencing_and_independent_results(
    client, db_session_factory, agent, monkeypatch, failure
):
    p, run = prepare_pair(client, db_session_factory)
    original = provider.generate
    entered = asyncio.Event()

    async def controlled(info, schema, context, request_id, **kw):
        if schema == SectionContent and context["section"]["id"] == "2.1":
            entered.set()
            await asyncio.sleep(0.03)
            if failure == "provider":
                raise provider.ProviderFailure("Synthetic rejection")
        return await original(info, schema, context, request_id, **kw)

    monkeypatch.setattr(provider, "generate", controlled)

    async def run_pair():
        first, second = jobs.claim(db_session_factory), jobs.claim(db_session_factory)
        assert first and second
        # Finish one independently, then fence the other after dispatch.
        await jobs.run_claim(first, db_session_factory)
        task = asyncio.create_task(jobs.run_claim(second, db_session_factory))
        if failure == "budget":
            with db_session_factory() as db:
                row = db.get(ReportProject, p["id"])
                row.budget_micros = row.spent_micros
                db.commit()
        elif failure in ("edit", "cancel"):
            await asyncio.wait_for(entered.wait(), 2)
            with db_session_factory() as db:
                jobs.scheduler(db)
                row = db.get(ReportProject, p["id"])
                if failure == "cancel":
                    autonomy.stop(db, row)
                else:
                    state = deepcopy(row.state)
                    state["sections"]["1.1"]["content"]["paragraphs"][0]["text"] = (
                        "User protected edit"
                    )
                    domain.save_revision(db, row, state)
                db.commit()
        await task

    asyncio.run(run_pair())
    saved = get(client, p["id"])
    assert "1.1" in saved["state"]["sections"]
    assert "2.1" not in saved["state"]["sections"]
    if failure == "edit":
        assert (
            saved["state"]["sections"]["1.1"]["content"]["paragraphs"][0]["text"]
            == "User protected edit"
        )
    with db_session_factory() as db:
        row = db.get(ReportProject, p["id"])
        assert row.reserved_micros == 0
    if failure == "provider":
        count = sum(name == "SectionContent" for name, _ in agent)
        monkeypatch.setattr(provider, "generate", original)
        response = client.post(
            f"/report-projects/{p['id']}/runs/{run['id']}/resume",
            json={"revision": saved["revision"]},
        )
        assert response.status_code == 202, response.text
        drain(db_session_factory)
        assert sum(name == "SectionContent" for name, _ in agent) == count + 1


def test_existing_chapter_three_is_preserved_and_generation_is_available(
    client, db_session_factory, agent
):
    p = project(client, db_session_factory)
    with db_session_factory() as db:
        row = db.get(ReportProject, p["id"])
        state = deepcopy(row.state)
        state["outline"] = [s for s in state["outline"] if s["id"] != "3.1"] + [
            dict(id="3.1", chapter="3", title="Historical methods", guidance="")
        ]
        state["sections"]["3.1"] = {
            "content": {
                "paragraphs": [
                    {
                        "text": "Historical methodology remains intact.",
                        "kind": "proposed_work",
                        "citations": [],
                    }
                ],
                "missing_evidence": [],
            },
            "needs_review": False,
        }
        domain.save_revision(db, row, state)
        db.commit()
    saved = get(client, p["id"])
    assert saved["state"]["sections"]["3.1"]
    content, _ = exports.pdf(saved["state"])
    assert "Historical methodology remains intact." in "\n".join(
        page.extract_text() for page in PdfReader(io.BytesIO(content)).pages
    )
    for kind in ("section", "review"):
        r = client.post(
            f"/report-projects/{p['id']}/jobs",
            json={
                "revision": saved["revision"],
                "kind": kind,
                "section_id": "3.1",
                "consent": True,
                "idempotency_key": f"legacy-{kind}-test",
            },
        )
        assert r.status_code == 409 and "retired" not in r.text
    r = client.post(
        f"/report-projects/{p['id']}/conversation",
        json={
            "revision": saved["revision"],
            "text": "Write Chapter 3",
            "request_key": "chapter-three-test",
            "consent": True,
        },
    )
    assert r.status_code == 202


@pytest.mark.parametrize("capacity", [1, 2])
def test_fixed_section_phase_benchmark(client, db_session_factory, agent, monkeypatch, capacity):
    """Same inputs and fixed paid-call delay; measures queue overlap, never provider speed."""
    import json
    import os
    import time
    from pathlib import Path

    from app.config import settings

    p, run = prepare_pair(client, db_session_factory)
    monkeypatch.setattr(settings, "report_max_concurrency", capacity)
    original = provider.generate

    async def delayed(info, schema, context, request_id, **kw):
        if schema == SectionContent:
            await asyncio.sleep(0.15)
        return await original(info, schema, context, request_id, **kw)

    monkeypatch.setattr(provider, "generate", delayed)
    started = time.monotonic()

    async def finish_sections():
        claimed = [jobs.claim(db_session_factory)]
        if capacity == 2:
            claimed.append(jobs.claim(db_session_factory))
        assert all(claimed)
        await asyncio.gather(*(jobs.run_claim(c, db_session_factory) for c in claimed))
        if capacity == 1:
            second = jobs.claim(db_session_factory)
            assert second
            await jobs.run_claim(second, db_session_factory)

    asyncio.run(finish_sections())
    elapsed = time.monotonic() - started
    assert len(get(client, p["id"])["state"]["sections"]) == 2
    output = os.getenv("REPORT_BENCHMARK_OUTPUT")
    if output:
        path = Path(output)
        rows = json.loads(path.read_text()) if path.exists() else []
        rows.append(
            {
                "capacity": capacity,
                "section_phase_seconds": round(elapsed, 4),
                "synthetic_delay_per_section_seconds": 0.15,
                "section_calls": 2,
                "coordinator_calls_before_writing": sum(n == "Action" for n, _ in agent),
            }
        )
        path.write_text(json.dumps(rows, indent=2))


@pytest.mark.asyncio
async def test_resume_model_and_routing_snapshots(monkeypatch):
    from unittest.mock import AsyncMock

    from app.config import settings
    from app.routers.report_conversation import infos

    saved = {
        r: {"model": "saved-" + r, "provider_sort": "price"}
        for r in ("coordinator", "writer", "literature", "review")
    }
    monkeypatch.setattr(settings, "report_writer_provider_sort", "throughput")
    lookup = AsyncMock(side_effect=lambda model: {"model": model})
    monkeypatch.setattr(provider, "model_info", lookup)
    resumed = await infos(saved)
    assert all(resumed[r]["model"] == saved[r]["model"] for r in saved)
    assert all(info["provider_sort"] == "price" for info in resumed.values())
    fresh = await infos()
    assert fresh["writer"]["provider_sort"] == "throughput"
    assert fresh["coordinator"]["provider_sort"] == settings.report_provider_sort


def test_owner_workflow_slots_and_global_call_capacity(
    client, db_session_factory, agent, monkeypatch
):
    from sqlalchemy import select

    from app.config import settings
    from app.reporting.models import ReportJob

    first, run = prepare_pair(client, db_session_factory)
    # Clone only the admitted queue shape; no provider call or private evidence is involved.
    second = project(client, db_session_factory)
    with db_session_factory() as db:
        source = db.get(ReportProject, first["id"])
        target = db.get(ReportProject, second["id"])
        for n in (1, 2):
            db.add(
                ReportJob(
                    project_id=target.id,
                    owner=source.owner,
                    kind="autonomy",
                    idempotency_key=f"capacity-fixture-{n}",
                    base_revision=target.revision,
                    payload={"section_batch": "second-batch", "run_id": "capacity-fixture"},
                    reserved_micros=0,
                )
            )
        db.commit()
    monkeypatch.setattr(settings, "report_max_concurrency", 3)
    monkeypatch.setattr(settings, "report_user_concurrency", 1)
    claimed = [jobs.claim(db_session_factory), jobs.claim(db_session_factory)]
    assert all(claimed)
    assert jobs.claim(db_session_factory) is None  # One admitted workflow for this owner.
    with db_session_factory() as db:
        for row in db.scalars(select(ReportJob).where(ReportJob.project_id == second["id"])):
            row.owner = "user:another-owner"
        db.commit()
    assert jobs.claim(db_session_factory)
    assert jobs.claim(db_session_factory) is None  # Global paid-call capacity, across owners.


def test_budget_failure_before_successful_sibling_keeps_budget_wait(
    client, db_session_factory, agent, monkeypatch
):
    p, run = prepare_pair(client, db_session_factory)
    original = provider.generate
    monkeypatch.setattr(provider, "estimate", lambda *args, **kw: 80)
    with db_session_factory() as db:
        row = db.get(ReportProject, p["id"])
        row.budget_micros = row.spent_micros + 100
        db.commit()

    async def slow(info, schema, context, request_id, **kw):
        if schema == SectionContent:
            await asyncio.sleep(0.05)
        return await original(info, schema, context, request_id, **kw)

    monkeypatch.setattr(provider, "generate", slow)

    async def run_pair():
        claims = [jobs.claim(db_session_factory), jobs.claim(db_session_factory)]
        assert all(claims)
        await asyncio.gather(*(jobs.run_claim(c, db_session_factory) for c in claims))

    asyncio.run(run_pair())
    with db_session_factory() as db:
        assert db.get(ReportRun, run["id"]).status == "budget_wait"
        row = db.get(ReportProject, p["id"])
        assert len(row.state["sections"]) == 1
        assert row.reserved_micros == 0
        assert row.spent_micros <= row.budget_micros
