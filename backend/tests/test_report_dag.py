"""Offline DAG fixtures exercise real queue/MCP/saves; model output is synthetic."""

# ruff: noqa: F811
import asyncio
from copy import deepcopy

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from app.reporting import autonomy, dag, domain, jobs, provider
from app.reporting.autonomy_schemas import OutlinePlan, ResearchPlan
from app.reporting.dag_schemas import (
    EvidenceMatrix,
    ExecutionPlan,
    GraphOutlinePlan,
    GraphResearchPlan,
    InterventionDecision,
    Task,
)
from app.reporting.models import ReportJob, ReportProject, ReportRun
from app.reporting.schemas import SectionContent
from tests.test_report_autonomy import agent, drain, start  # noqa: F401
from tests.test_report_generation import get, project


pytestmark = pytest.mark.usefixtures("researcher_access")

@pytest.fixture
def graph_agent(agent, monkeypatch):
    monkeypatch.setattr(autonomy, "NEW_WORKFLOW", dag.VERSION)
    original = provider.generate

    async def generate(info, schema, context, request_id, **kwargs):
        if schema in (GraphResearchPlan, GraphOutlinePlan):
            output, usage = await original(
                info,
                ResearchPlan if schema is GraphResearchPlan else OutlinePlan,
                context,
                request_id,
                **kwargs,
            )
            if schema is GraphOutlinePlan:
                for section in output["sections"]:
                    section["purpose"] = "Develop the section purpose from source-linked evidence"
                    section["evidence_requirements"] = [
                        "Original passages supporting factual claims"
                    ]
            return schema.model_validate(output).model_dump(), usage
        if schema is EvidenceMatrix:
            agent.append((schema.__name__, deepcopy(context)))
            p = context["passages"][0]
            return {
                "findings": [
                    {
                        "kind": "observation",
                        "statement": "The supplied abstract discusses retrieval.",
                        "qualification": "Abstract evidence only.",
                        "citations": [
                            {
                                "paper_id": p["paper_id"],
                                "passage_id": p["id"],
                                "quote": p["text"][:30],
                            }
                        ],
                    }
                ],
                "missing_information": ["Full-text methods are unavailable."],
            }, {"cost_micros": 10, "calls": [{"model": "test", "cost_usd": 0.00001}]}
        if schema is InterventionDecision:
            agent.append((schema.__name__, deepcopy(context)))
            return {"decision": "stop", "reason": "Additional source evidence is needed."}, {
                "cost_micros": 10,
                "calls": [],
            }
        return await original(info, schema, context, request_id, **kwargs)

    monkeypatch.setattr(provider, "generate", generate)
    return agent


def prepare_graph(client, factory):
    p = project(client, factory)
    run = start(client, p)
    for _ in range(12):
        with factory() as db:
            row = db.get(ReportRun, run["id"])
            if row.context.get("graph"):
                return p, run
        claim = jobs.claim(factory)
        if not claim:
            with factory() as db:
                pytest.fail(
                    str(
                        [
                            (j.status, j.error, j.result)
                            for j in db.scalars(
                                select(ReportJob).where(ReportJob.project_id == p["id"])
                            )
                        ]
                    )
                )
        asyncio.run(jobs.run_claim(claim, factory))
    pytest.fail("No persisted DAG")


def graph(factory, run):
    with factory() as db:
        return deepcopy(db.get(ReportRun, run["id"]).context["graph"])


def advance_to_writing(factory, run):
    for _ in range(20):
        with factory() as db:
            pending = autonomy.pending_jobs(db, db.get(ReportRun, run["id"]))
            if len(pending) == 2 and all(
                j.payload["routine_action"]
                and j.payload["routine_action"]["action"] == "draft_section"
                for j in pending
            ):
                return
        claim = jobs.claim(factory)
        assert claim
        asyncio.run(jobs.run_claim(claim, factory))
    pytest.fail("No paired writing tasks")


def test_graph_validation_and_semantic_dependencies():
    t = dict(id="map:a", kind="map_source", input_hash="a" * 64)
    for tasks in (
        [t, t],
        [t | {"depends_on": ["missing"]}],
        [t | {"depends_on": ["map:a"]}],
        [t | {"kind": "shell"}],
        [t | {"section_id": "4.1"}],
    ):
        with pytest.raises(ValidationError):
            ExecutionPlan(revision=1, tasks=tasks)
    state = {
        "brief": {},
        "sections": {},
        "outline": [
            dict(id="1.1", chapter="1", title="Problem statement"),
            dict(id="1.2", chapter="1", title="Objectives"),
            dict(id="2.1", chapter="2", title="Literature comparison"),
        ],
    }
    plan = dag.build(state, {"targets": ["1.1", "1.2", "2.1"]}, {"abc": {"version": "v"}}, 1)
    nodes = {t["id"]: t for t in plan["tasks"]}
    assert "write:1.1" in nodes["write:1.2"]["depends_on"]
    assert nodes["write:2.1"]["depends_on"] == ["reduce:2.1:0"]
    tasks = {k: v | {"status": "pending"} for k, v in nodes.items()}
    dag.refresh(tasks)
    assert tasks["map:abc"]["status"] == "ready"
    assert tasks["write:1.2"]["status"] == "pending"
    bad = deepcopy(state)
    bad["outline"][0]["source_ids"] = ["another-users-paper"]
    with pytest.raises(ValueError, match="owned"):
        dag.build(bad, {"targets": ["1.1", "1.2", "2.1"]}, {"abc": {"version": "v"}}, 1)


def test_matrix_quote_formatting_keeps_exact_source_and_rejects_changed_content():
    passage = {
        "id": "p1:abstract",
        "paper_id": "p1",
        "text": "The method uses ABC1 with 10 samples.",
    }
    evidence = {"papers": [{"id": "p1", "evidence_level": "abstract_only"}], "passages": [passage]}
    matrix = {
        "findings": [
            {
                "kind": "observation",
                "statement": "The source describes a method.",
                "qualification": "",
                "citations": [
                    {
                        "paper_id": "p1",
                        "passage_id": "p1:abstract",
                        "quote": "The method uses ABC1 with 10 samples...",
                    }
                ],
            }
        ],
        "missing_information": [],
    }
    result = dag.validate_matrix(matrix, [passage], evidence, {}, [])
    assert result["findings"][0]["citations"][0]["quote"] == "The method uses ABC1 with 10 samples"
    matrix["findings"][0]["citations"][0]["quote"] = "The method uses ABC1 with 100 samples..."
    with pytest.raises(ValueError, match="non-matching"):
        dag.validate_matrix(matrix, [passage], evidence, {}, [])


def test_complete_graph_real_mcp_provenance_and_export(client, db_session_factory, graph_agent):
    p, run = prepare_graph(client, db_session_factory)
    drain(db_session_factory, 40)
    g = graph(db_session_factory, run)
    with db_session_factory() as db:
        row = db.get(ReportRun, run["id"])
        failures = [
            (j.status, j.error)
            for j in db.scalars(select(ReportJob).where(ReportJob.project_id == p["id"]))
            if j.status != "completed"
        ]
        assert row.status == "completed", (
            row.status,
            failures,
            [(k, t["status"], t.get("error")) for k, t in g["tasks"].items()],
        )
        assert row.context["exported"]
        assert row.context["first_section_at"]
    assert all(t["status"] == "succeeded" for t in g["tasks"].values())
    assert g["peak_dispatched"] == 2
    mapped = next(t["output"] for t in g["tasks"].values() if t["kind"] == "map_source")
    reduced = g["tasks"]["reduce:1.1:0"]["output"]
    assert mapped["evidence_level"] == "abstract_only"
    assert reduced["findings"][0]["citations"][0]["passage_id"] in {
        p["id"] for p in mapped["passages"]
    }
    saved = get(client, p["id"])
    assert set(saved["state"]["sections"]) == {"1.1", "2.1"}
    assert saved["state"]["report_plan"]["version"] == dag.VERSION
    assert len([c for c in graph_agent if c[0] == "Action"]) == 3
    outline_context = next(c for name, c in graph_agent if name == "OutlinePlan")
    assert {p["id"] for p in outline_context["available_sources"]} == {
        p["id"] for p in saved["state"]["approved_evidence"]["papers"]
    }
    assert not any(c[0] == "InterventionDecision" for c in graph_agent)


def test_overlapping_writers_and_progressive_results(
    client, db_session_factory, graph_agent, monkeypatch
):
    p, run = prepare_graph(client, db_session_factory)
    advance_to_writing(db_session_factory, run)
    entered, gate = set(), asyncio.Event()
    original = provider.generate

    async def delayed(info, schema, context, request_id, **kw):
        if schema is SectionContent:
            sid = context["section"]["id"]
            entered.add(sid)
            if len(entered) == 2:
                gate.set()
            await asyncio.wait_for(gate.wait(), 2)
            if sid == "2.1":
                await asyncio.sleep(0.05)
                sections = get(client, p["id"])["state"]["sections"]
                assert "1.1" in sections and "2.1" not in sections
        return await original(info, schema, context, request_id, **kw)

    monkeypatch.setattr(provider, "generate", delayed)

    async def run_pair():
        claims = [jobs.claim(db_session_factory), jobs.claim(db_session_factory)]
        assert all(claims) and jobs.claim(db_session_factory) is None
        await asyncio.gather(*(jobs.run_claim(c, db_session_factory) for c in claims))

    asyncio.run(run_pair())
    assert entered == {"1.1", "2.1"}
    assert set(get(client, p["id"])["state"]["sections"]) == entered


def test_partial_failure_and_blocked_dependencies():
    def task(key, status="pending", **kw):
        return Task(id=key, kind="map_source", input_hash="b" * 64, **kw).model_dump() | {
            "status": status
        }

    nodes = {
        "map:a": task("map:a", "succeeded"),
        "map:b": task("map:b", "failed"),
        "reduce:a": task("reduce:a", optional_inputs=["map:a", "map:b"]),
        "reduce:b": task("reduce:b", depends_on=["map:b"]),
    }
    dag.refresh(nodes)
    assert nodes["reduce:a"]["status"] == "ready"
    assert nodes["reduce:b"]["status"] == "blocked"
    nodes["reduce:a"] |= {"status": "blocked", "actionable_block": True}
    dag.refresh(nodes)
    assert nodes["reduce:a"]["status"] == "blocked"


def test_citation_matrix_rejects_invented_quote_or_foreign_source():
    p = {"id": "pass", "paper_id": "owned", "text": "Abstract evidence only."}
    matrix = {
        "findings": [
            {
                "kind": "observation",
                "statement": "A supported topic.",
                "citations": [{"paper_id": "foreign", "passage_id": "pass", "quote": "invented"}],
            }
        ]
    }
    with pytest.raises(ValueError, match="unsupplied"):
        dag.validate_matrix(matrix, [p], {"papers": [], "passages": [p]}, {}, [])


@pytest.mark.parametrize(
    "change", ["target_edit", "independent_edit", "stop", "provider", "budget"]
)
def test_late_results_edits_resume_and_partial_success(
    client, db_session_factory, graph_agent, monkeypatch, change
):
    p, run = prepare_graph(client, db_session_factory)
    advance_to_writing(db_session_factory, run)
    original = provider.generate
    entered = asyncio.Event()

    async def controlled(info, schema, context, request_id, **kw):
        if schema is SectionContent and context["section"]["id"] == "2.1":
            entered.set()
            await asyncio.sleep(0.04)
            if change == "provider":
                raise provider.ProviderFailure("Synthetic unavailable section")
        return await original(info, schema, context, request_id, **kw)

    monkeypatch.setattr(provider, "generate", controlled)

    async def run_pair():
        a, b = jobs.claim(db_session_factory), jobs.claim(db_session_factory)
        assert a and b
        await jobs.run_claim(a, db_session_factory)
        if change == "budget":
            with db_session_factory() as db:
                row = db.get(ReportProject, p["id"])
                row.budget_micros = row.spent_micros
                db.commit()
        task = asyncio.create_task(jobs.run_claim(b, db_session_factory))
        if change in ("target_edit", "independent_edit", "stop"):
            await asyncio.wait_for(entered.wait(), 2)
            if change == "stop":
                with db_session_factory() as db:
                    jobs.scheduler(db)
                    row = db.get(ReportProject, p["id"])
                    autonomy.stop(db, row)
                    db.commit()
            else:
                saved = get(client, p["id"])
                sid = "2.1" if change == "target_edit" else "1.1"
                content = deepcopy(saved["state"]["sections"]["1.1"]["content"])
                content["paragraphs"][0]["text"] = "User protected section edit."
                response = client.put(
                    f"/report-projects/{p['id']}/sections/{sid}",
                    json={"revision": saved["revision"], "content": content},
                )
                assert response.status_code == 200, response.text
        await task

    asyncio.run(run_pair())
    saved = get(client, p["id"])
    assert "1.1" in saved["state"]["sections"]
    if change in ("target_edit", "independent_edit"):
        sid = "2.1" if change == "target_edit" else "1.1"
        assert (
            saved["state"]["sections"][sid]["content"]["paragraphs"][0]["text"]
            == "User protected section edit."
        )
        assert graph(db_session_factory, run)["plan"]["revision"] == 2
    if change == "independent_edit":
        assert "2.1" in saved["state"]["sections"]
    if change in ("stop", "provider", "budget"):
        assert "2.1" not in saved["state"]["sections"]
    with db_session_factory() as db:
        row = db.get(ReportProject, p["id"])
        assert row.reserved_micros == 0
    if change in ("provider", "stop"):
        drain(db_session_factory, 20)  # failed-task intervention stops; successful work survives
        saved = get(client, p["id"])
        count = sum(name == "SectionContent" for name, _ in graph_agent)
        monkeypatch.setattr(provider, "generate", original)
        response = client.post(
            f"/report-projects/{p['id']}/runs/{run['id']}/resume",
            json={"revision": saved["revision"]},
        )
        assert response.status_code == 202, response.text
        drain(db_session_factory, 40)
        assert sum(name == "SectionContent" for name, _ in graph_agent) == count + 1
        assert (
            client.get(f"/report-projects/{p['id']}/conversation").json()["run"]["status"]
            == "completed"
        )


def test_plan_revision_only_invalidates_affected_descendants(
    client, db_session_factory, graph_agent
):
    p, run = prepare_graph(client, db_session_factory)
    drain(db_session_factory, 40)
    with db_session_factory() as db:
        row, r = db.get(ReportProject, p["id"]), db.get(ReportRun, run["id"])
        before = deepcopy(r.context["graph"]["tasks"])
        state = deepcopy(row.state)
        state["outline"][0]["guidance"] = "Discuss a different supported limitation."
        domain.save_revision(db, row, state)
        dag.install(db, row, r, resume=True)
        after = r.context["graph"]["tasks"]
        assert after["write:1.1"]["status"] == "pending"
        assert after["review:1.1"]["status"] == "pending"
        assert after["consistency:0"]["status"] == "pending"
        assert after["write:2.1"] == before["write:2.1"]
        assert after["reduce:2.1:0"] == before["reduce:2.1:0"]
        for key in before:
            if before[key]["kind"] == "map_source":
                assert before[key] == after[key]


def test_duplicate_schedule_budget_and_metrics_ownership(client, db_session_factory, graph_agent):
    p, run = prepare_graph(client, db_session_factory)
    with db_session_factory() as db:
        jobs.scheduler(db)
        row, r = db.get(ReportProject, p["id"]), db.get(ReportRun, run["id"])
        before = [j.id for j in autonomy.pending_jobs(db, r)]
        dag.schedule(db, row, r)
        dag.schedule(db, row, r)
        db.flush()
        assert [j.id for j in autonomy.pending_jobs(db, r)] == before
        db.commit()
    drain(db_session_factory, 40)
    metrics = client.get(f"/report-projects/{p['id']}/runs/{run['id']}/metrics")
    assert metrics.status_code == 200
    result = metrics.json()
    assert result["completed"] and result["time_to_first_section_seconds"] is not None
    assert result["peak_dispatched_tasks"] == 2
    assert "authenticated_request" not in metrics.text and "We evaluated" not in metrics.text
    other = project(client, db_session_factory)
    assert client.get(f"/report-projects/{other['id']}/runs/{run['id']}/metrics").status_code == 404


@pytest.mark.asyncio
async def test_cached_source_map_and_partial_reduce_preserve_original_passages():
    paper = {
        "id": "owned",
        "evidence_level": "abstract_only",
        "notes": {
            "source_maps": {
                "v": {"source_id": "owned", "passages": [{"id": "p", "paper_id": "owned"}]}
            }
        },
    }
    snap = {
        "papers": [paper],
        "passages": [
            {"id": "p", "paper_id": "owned", "text": "Source abstract retrieval evidence."}
        ],
    }
    context = {
        "graph": {
            "source_versions": {"owned": "v"},
            "tasks": {
                "map:owned": {
                    "id": "map:owned",
                    "status": "succeeded",
                    "output": {"passages": [{"id": "p"}]},
                },
                "map:failed": {"id": "map:failed", "status": "failed"},
            },
        }
    }

    async def generate(schema, work, role):
        assert work["passages"][0]["id"] == "p"
        assert "Unavailable source input: map:failed" in work["source_warnings"]
        return {"findings": [], "missing_information": ["Only one source available."]}

    cached = await dag.execute_node(
        {"kind": "map_source", "source_ids": ["owned"]}, context, {}, snap, generate
    )
    assert cached["cache_hit"]
    output = await dag.execute_node(
        {
            "kind": "synthesize",
            "section_id": "2.1",
            "depends_on": [],
            "optional_inputs": ["map:owned", "map:failed"],
        },
        context,
        {"brief": {"direction": "retrieval"}, "outline": [{"id": "2.1", "title": "Retrieval"}]},
        snap,
        generate,
    )
    assert output["passages"][0]["text"] == snap["passages"][0]["text"]
    assert context["graph"]["tasks"]["map:owned"]["status"] == "succeeded"


@pytest.mark.parametrize("essential", [False, True])
def test_parallel_source_map_failure_keeps_successful_evidence(
    client, db_session_factory, graph_agent, monkeypatch, essential
):
    p, run = prepare_graph(client, db_session_factory)
    with db_session_factory() as db:
        row, r = db.get(ReportProject, p["id"]), db.get(ReportRun, run["id"])
        autonomy.stop(db, row)
        paper = domain.add_paper(
            db,
            row,
            {
                "title": "Additional retrieval study",
                "author": "Lim",
                "year": "2025",
                "abstract": "This abstract describes source evidence for retrieval.",
            },
            {"source": "analysis_corpus", "analysis_id": row.analysis_id},
        )
        paper.decision = "include"
        failed_id = paper.id
        state = deepcopy(row.state)
        if essential:
            state["outline"][0]["essential_source_ids"] = [failed_id]
        db.flush()
        autonomy.capture_evidence(db, row, state)
        domain.save_revision(db, row, state)
        r.status = "running"
        dag.install(db, row, r, resume=True)
        dag.schedule(db, row, r)
        db.commit()
    entered, gate = set(), asyncio.Event()
    original = dag.execute_node

    async def controlled(node, *args):
        if node["kind"] == "map_source":
            entered.add(node["source_ids"][0])
            if len(entered) == 2:
                gate.set()
            await asyncio.wait_for(gate.wait(), 2)
            if node["source_ids"][0] == failed_id:
                raise ValueError("Synthetic source extraction unavailable")
        return await original(node, *args)

    monkeypatch.setattr(dag, "execute_node", controlled)

    async def maps():
        a, b = jobs.claim(db_session_factory), jobs.claim(db_session_factory)
        assert a and b
        await asyncio.gather(
            jobs.run_claim(a, db_session_factory), jobs.run_claim(b, db_session_factory)
        )

    asyncio.run(maps())
    g = graph(db_session_factory, run)
    assert len(entered) == 2
    assert g["tasks"]["map:" + failed_id]["status"] == "failed"
    assert any(
        t["status"] == "succeeded" and t.get("output", {}).get("passages")
        for t in g["tasks"].values()
        if t["kind"] == "map_source"
    )
    drain(db_session_factory, 40)
    g = graph(db_session_factory, run)
    saved = get(client, p["id"])
    if essential:
        assert g["tasks"]["reduce:1.1:0"]["status"] == "blocked"
        assert "1.1" not in saved["state"]["sections"]
        assert "2.1" in saved["state"]["sections"]
    else:
        assert g["tasks"]["finish"]["status"] == "succeeded"
        assert any(
            "Unavailable source" in s
            for s in saved["state"]["sections"]["1.1"]["content"]["missing_evidence"]
        )


def test_bounded_targeted_correction_is_acyclic_and_preserves_other_section(
    client, db_session_factory, graph_agent, monkeypatch
):
    from app.reporting.autonomy_schemas import ReviewDecision

    original = provider.generate
    asked = False

    async def controlled(info, schema, context, request_id, **kwargs):
        nonlocal asked
        output, usage = await original(info, schema, context, request_id, **kwargs)
        if schema is ReviewDecision and not asked:
            asked = True
            output = {
                "findings": ["Clarify the problem scope in section 1.1."],
                "revise_sections": ["1.1"],
            }
        return output, usage

    monkeypatch.setattr(provider, "generate", controlled)
    p, run = prepare_graph(client, db_session_factory)
    drain(db_session_factory, 40)
    g = graph(db_session_factory, run)
    assert g["corrections"] == 1
    assert g["tasks"]["correct:1.1"]["status"] == "succeeded"
    assert "correct:2.1" not in g["tasks"]
    assert g["plan"]["revision"] == 2
    ExecutionPlan.model_validate(g["plan"])
    assert sum(name == "SectionContent" for name, _ in graph_agent) == 3
    with db_session_factory() as db:
        row, r = db.get(ReportProject, p["id"]), db.get(ReportRun, run["id"])
        dag.install(db, row, r, resume=True)
        assert len(r.context["completed_sections"]) == 2
        assert len(r.context["reviewed_sections"]) == 2
        assert r.context["graph"]["tasks"]["correct:1.1"]["status"] == "succeeded"
    assert (
        client.get(f"/report-projects/{p['id']}/conversation").json()["run"]["status"]
        == "completed"
    )


@pytest.mark.parametrize("capacity", [1, 2])
def test_fixed_dag_section_phase_benchmark(
    client, db_session_factory, graph_agent, monkeypatch, capacity
):
    import json
    import os
    import time
    from pathlib import Path

    from app.config import settings

    p, run = prepare_graph(client, db_session_factory)
    advance_to_writing(db_session_factory, run)
    monkeypatch.setattr(settings, "report_max_concurrency", capacity)
    original = provider.generate

    async def delayed(info, schema, context, request_id, **kwargs):
        if schema is SectionContent:
            await asyncio.sleep(0.15)
        return await original(info, schema, context, request_id, **kwargs)

    monkeypatch.setattr(provider, "generate", delayed)
    started = time.monotonic()

    async def finish():
        claims = [jobs.claim(db_session_factory)]
        if capacity == 2:
            claims.append(jobs.claim(db_session_factory))
        assert all(claims)
        await asyncio.gather(*(jobs.run_claim(c, db_session_factory) for c in claims))
        if capacity == 1:
            await jobs.run_claim(jobs.claim(db_session_factory), db_session_factory)

    asyncio.run(finish())
    assert len(get(client, p["id"])["state"]["sections"]) == 2
    if output := os.getenv("REPORT_DAG_BENCHMARK_OUTPUT"):
        path = Path(output)
        rows = json.loads(path.read_text()) if path.exists() else []
        rows.append(
            {
                "capacity": capacity,
                "section_phase_seconds": round(time.monotonic() - started, 4),
                "synthetic_delay_per_section_seconds": 0.15,
                "section_calls": sum(name == "SectionContent" for name, _ in graph_agent),
                "coordinator_calls_before_writing": sum(
                    name == "Action" for name, _ in graph_agent
                ),
                "synthesis_calls_before_writing": sum(
                    name == "EvidenceMatrix" for name, _ in graph_agent
                ),
            }
        )
        path.write_text(json.dumps(rows, indent=2))


@pytest.mark.parametrize("workflow", ["legacy", "dag"])
def test_equivalent_full_workflow_benchmark(
    client, db_session_factory, graph_agent, monkeypatch, workflow
):
    import json
    import os
    import time
    from pathlib import Path

    from app.reporting.metrics import for_run

    if workflow == "legacy":
        monkeypatch.setattr(autonomy, "NEW_WORKFLOW", "legacy.v1")
    original = provider.generate

    async def delayed(info, schema, context, request_id, **kwargs):
        await asyncio.sleep(0.15 if schema is SectionContent else 0.05)
        output, usage = await original(info, schema, context, request_id, **kwargs)
        for call in usage.get("calls", []):
            call["role"] = schema.__name__
        return output, usage

    monkeypatch.setattr(provider, "generate", delayed)
    p = project(client, db_session_factory)
    started = time.monotonic()
    run = start(client, p)

    async def finish():
        for _ in range(40):
            claims = [c for _ in range(2) if (c := jobs.claim(db_session_factory))]
            if not claims:
                return
            await asyncio.gather(*(jobs.run_claim(c, db_session_factory) for c in claims))
        pytest.fail("Unbounded graph execution")

    asyncio.run(finish())
    with db_session_factory() as db:
        row = db.get(ReportRun, run["id"])
        assert row.status == "completed"
        metrics = for_run(db, row)
        record = {
            "workflow": workflow,
            "total_seconds": round(time.monotonic() - started, 4),
            "first_section_seconds": metrics["time_to_first_section_seconds"],
            "coordinator_calls": metrics["coordinator_calls"],
            "synthetic_paid_calls": sum(len(t["calls"]) for t in metrics["tasks"]),
            "target_sections": 2,
            "selected_abstract_sources": 1,
            "synthetic_writer_delay_seconds": 0.15,
            "synthetic_other_model_delay_seconds": 0.05,
            "synthesis_calls": sum(name == "EvidenceMatrix" for name, _ in graph_agent),
        }
    if output := os.getenv("REPORT_DAG_FULL_BENCHMARK_OUTPUT"):
        path = Path(output)
        records = json.loads(path.read_text()) if path.exists() else []
        records.append(record)
        path.write_text(json.dumps(records, indent=2))


@pytest.mark.asyncio
async def test_intervention_haiku_request_parameters_and_structured_output(monkeypatch):
    import json
    from unittest.mock import AsyncMock

    import httpx

    output = InterventionDecision(
        decision="stop", reason="Accessible evidence is missing"
    ).model_dump()
    post = AsyncMock(
        return_value=httpx.Response(
            200,
            json={
                "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(output)}}],
                "usage": {"cost": 0.00001},
            },
            request=httpx.Request("POST", "https://fixture.invalid"),
        )
    )
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    monkeypatch.setattr(provider.settings, "openrouter_api_key", "offline-fixture-only")
    result, _ = await provider.generate(
        {"model": "anthropic/claude-haiku-5.5", "input_rate": 1e-7, "output_rate": 1e-7},
        InterventionDecision,
        {},
        "fixture",
    )
    assert result == output
    payload = post.call_args.kwargs["json"]
    assert "temperature" not in payload
    assert payload["reasoning"] == {"enabled": False}
    assert payload["response_format"]["json_schema"]["strict"]


def test_changed_source_reuses_unaffected_synthesis_batches():
    state = {
        "brief": {},
        "sections": {},
        "outline": [
            {"id": "1.1", "chapter": "1", "title": "Problem"},
            {"id": "2.1", "chapter": "2", "title": "Comparison"},
        ],
    }
    manifest = {"source" + str(i): {"version": "old"} for i in range(8)}
    context = {"targets": ["1.1", "2.1"]}
    before = {t["id"]: t for t in dag.build(state, context, manifest, 1)["tasks"]}
    manifest["source0"]["version"] = "new"
    after = {t["id"]: t for t in dag.build(state, context, manifest, 2)["tasks"]}
    assert before["reduce:2.1:1"] == after["reduce:2.1:1"]
    assert before["reduce:2.1:0"]["input_hash"] != after["reduce:2.1:0"]["input_hash"]
    assert before["matrix:2.1"]["input_hash"] != after["matrix:2.1"]["input_hash"]


def test_planning_terminology_uses_strict_provider_compatible_entries():
    schema = provider.response_schema(GraphResearchPlan, {})
    assert schema["properties"]["terminology"]["type"] == "array"
    assert schema["$defs"]["Term"]["required"] == ["term", "definition"]
    assert schema["$defs"]["Term"]["additionalProperties"] is False


def test_dag_exports_two_chapters_and_optional_supported_figure(
    client, db_session_factory, graph_agent
):
    import io

    from docx import Document
    from pypdf import PdfReader

    from app.reporting import exports

    p = project(client, db_session_factory)
    run = start(client, p, "Write Chapters 1 and 2 with an evidence-supported conceptual figure")
    drain(db_session_factory, 40)
    saved = get(client, p["id"])
    assert saved["state"]["diagrams"][0]["section_id"].startswith(("1.", "2."))
    assert graph(db_session_factory, run)["tasks"]["finish"]["status"] == "succeeded"
    pdf, _ = exports.pdf(saved["state"])
    text = "\n".join(page.extract_text() for page in PdfReader(io.BytesIO(pdf)).pages)
    assert "CHAPTER ONE" in text.upper() and "CHAPTER TWO" in text.upper()
    assert "CHAPTER THREE" not in text.upper()
    docx, _ = exports.docx(saved["state"])
    text = "\n".join(p.text for p in Document(io.BytesIO(docx)).paragraphs)
    assert "CHAPTER ONE" in text.upper() and "CHAPTER TWO" in text.upper()
    assert "CHAPTER THREE" not in text.upper()


def test_budget_failure_does_not_discard_running_paid_sibling(
    client, db_session_factory, graph_agent, monkeypatch
):
    p, run = prepare_graph(client, db_session_factory)
    advance_to_writing(db_session_factory, run)
    original = provider.generate
    entered = asyncio.Event()

    async def delayed(info, schema, context, request_id, **kwargs):
        if schema is SectionContent:
            entered.set()
            await asyncio.sleep(0.08)
        return await original(info, schema, context, request_id, **kwargs)

    monkeypatch.setattr(provider, "generate", delayed)
    monkeypatch.setattr(provider, "estimate", lambda *args, **kwargs: 80)
    with db_session_factory() as db:
        row = db.get(ReportProject, p["id"])
        row.budget_micros = row.spent_micros + 100
        db.commit()

    async def finish():
        a, b = jobs.claim(db_session_factory), jobs.claim(db_session_factory)
        assert a and b
        first = asyncio.create_task(jobs.run_claim(a, db_session_factory))
        await asyncio.wait_for(entered.wait(), 2)
        await jobs.run_claim(b, db_session_factory)
        await first

    asyncio.run(finish())
    saved = get(client, p["id"])
    assert "1.1" in saved["state"]["sections"]
    assert "2.1" not in saved["state"]["sections"]
    assert (
        client.get(f"/report-projects/{p['id']}/conversation").json()["run"]["status"]
        == "budget_wait"
    )
    assert saved["budget"]["reserved_usd"] == 0


def test_cancelling_retry_settles_cached_response_usage_once():
    from types import SimpleNamespace

    row = SimpleNamespace(reserved_micros=100, spent_micros=0)
    job = SimpleNamespace(
        reserved_micros=100, usage={"cost_micros": 25, "calls": [{"role": "Action"}]}
    )
    jobs.settle(row, job)
    assert row.spent_micros == 25 and row.reserved_micros == 0
    jobs.settle(row, job)
    assert row.spent_micros == 25


def test_source_selection_is_part_of_plan_input_identity():
    state = {
        "brief": {},
        "sections": {},
        "outline": [
            {"id": "1.1", "chapter": "1", "title": "Problem", "source_ids": ["owned"]},
            {"id": "2.1", "chapter": "2", "title": "Review", "source_ids": ["owned"]},
        ],
    }
    context = {"targets": ["1.1", "2.1"]}
    manifest = {"owned": {"version": "v"}, "unused": {"version": "v"}}
    before = {t["id"]: t for t in dag.build(state, context, manifest, 1)["tasks"]}
    after = {
        t["id"]: t for t in dag.build(state, context, {"owned": manifest["owned"]}, 2)["tasks"]
    }
    assert before["write:1.1"] == after["write:1.1"]
    assert before["consistency:0"]["input_hash"] != after["consistency:0"]["input_hash"]


def test_new_direction_preserves_historical_chapter_and_its_owned_citations(
    client, db_session_factory, graph_agent, monkeypatch
):
    from app.reporting.autonomy_schemas import Action

    p, old = prepare_graph(client, db_session_factory)
    with db_session_factory() as db:
        row = db.get(ReportProject, p["id"])
        paper = domain.add_paper(
            db,
            row,
            {
                "title": "Historical private study",
                "author": "Historical Author",
                "year": "2020",
                "abstract": "Historical source evidence about retrieval.",
            },
            {"source": "analysis_corpus", "analysis_id": row.analysis_id},
        )
        paper.decision = "include"
        db.flush()
        evidence = domain.snapshot_evidence(db, row)
        passage = next(p for p in evidence["passages"] if p["paper_id"] == paper.id)
        archived_id = paper.id
        content = {
            "paragraphs": [
                {
                    "text": "Historical source evidence remains preserved.",
                    "kind": "interpretation",
                    "citations": [
                        {
                            "paper_id": paper.id,
                            "passage_id": passage["id"],
                            "quote": "Historical source evidence",
                        }
                    ],
                }
            ],
            "missing_evidence": [],
        }
        state = deepcopy(row.state)
        state["outline"].append(
            {"id": "3.1", "chapter": "3", "title": "Historical methods", "guidance": ""}
        )
        state["chapter_titles"]["3"] = "Historical Methodology"
        state["sections"]["3.1"] = {
            "content": content,
            "needs_review": False,
            "evidence_snapshot": evidence,
        }
        paper.decision = "exclude"  # Archive remains owned, but is unavailable to new writers.
        domain.save_revision(db, row, state)
        db.commit()
    original = provider.generate

    async def select_new_direction(info, schema, context, request_id, **kwargs):
        if schema is Action and "change_direction" in context["allowed_actions"]:
            return Action(
                action="change_direction",
                summary="Adapting the research direction",
                query="Transparent retrieval evidence",
            ).model_dump(), {"cost_micros": 10, "calls": []}
        return await original(info, schema, context, request_id, **kwargs)

    monkeypatch.setattr(provider, "generate", select_new_direction)
    run = start(
        client,
        get(client, p["id"]),
        "Focus on a new retrieval research topic",
        key="historical-new-direction",
    )
    drain(db_session_factory, 40)
    saved = get(client, p["id"])
    g = graph(db_session_factory, run)
    assert g["tasks"]["finish"]["status"] == "succeeded"
    assert saved["state"]["sections"]["3.1"]["content"] == content
    assert any(s["id"] == "3.1" for s in saved["state"]["outline"])
    assert saved["state"]["chapter_titles"]["3"] == "Historical Methodology"
    assert archived_id in {p["id"] for p in saved["state"]["approved_evidence"]["papers"]}
    assert all(archived_id not in t["source_ids"] for t in g["tasks"].values())
    assert all(not t["section_id"].startswith("3.") for t in g["tasks"].values())


def test_existing_ingestion_blocks_only_its_source_then_reconciles_plan(
    client, db_session_factory, graph_agent
):
    from app.reporting.models import ReportPaper

    p, run = prepare_graph(client, db_session_factory)
    with db_session_factory() as db:
        row, r = db.get(ReportProject, p["id"]), db.get(ReportRun, run["id"])
        autonomy.stop(db, row)
        paper = db.scalar(
            select(ReportPaper).where(
                ReportPaper.project_id == p["id"], ReportPaper.decision == "include"
            )
        )
        paper.extraction_status = "queued"
        r.status = "running"
        db.flush()
        dag.install(db, row, r, resume=True)
        dag.schedule(db, row, r)
        assert not autonomy.pending_jobs(db, r)
        assert dag.progress(r)["stage"] == "Waiting for PDF extraction"
        revision = r.context["graph"]["plan"]["revision"]
        paper.extraction_status = "completed"
        db.flush()
        fake = type("Ingestion", (), {"kind": "ingest", "status": "completed", "payload": {}})()
        autonomy.job_stopped(db, row, fake)
        assert r.context["graph"]["plan"]["revision"] == revision + 1
        assert autonomy.pending_jobs(db, r)
        db.commit()
    drain(db_session_factory, 40)
    assert graph(db_session_factory, run)["tasks"]["finish"]["status"] == "succeeded"


@pytest.mark.asyncio
async def test_expired_provider_price_snapshot_cannot_start_a_paid_request(monkeypatch):
    import time
    from unittest.mock import AsyncMock

    import httpx

    post = AsyncMock()
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    with pytest.raises(provider.ProviderFailure, match="expired"):
        await provider.generate(
            {"model": "configured-model", "checked_at": time.time() - 3601},
            InterventionDecision,
            {},
            "expired-price",
        )
    post.assert_not_called()


def test_new_jobs_cannot_be_interpreted_as_legacy_worker_actions():
    assert autonomy.job_version({}) == autonomy.VERSION
    assert autonomy.job_version({"workflow_version": dag.VERSION}) != autonomy.VERSION


def test_invalid_agent_interventions_are_bounded_and_keep_successful_sections(
    client, db_session_factory, graph_agent, monkeypatch
):
    original = provider.generate
    interventions = []

    async def controlled(info, schema, context, request_id, **kwargs):
        if schema is EvidenceMatrix and context["section"]["id"] == "1.1":
            raise provider.ProviderFailure("Synthetic unavailable essential evidence")
        if schema is InterventionDecision:
            interventions.append(request_id)
            return InterventionDecision(
                decision="retry_task", reason="Try an unpermitted task", task_ids=["not-a-task"]
            ).model_dump(), {"cost_micros": 10, "calls": []}
        return await original(info, schema, context, request_id, **kwargs)

    monkeypatch.setattr(provider, "generate", controlled)
    p, run = prepare_graph(client, db_session_factory)
    drain(db_session_factory, 40)
    g = graph(db_session_factory, run)
    assert len(interventions) == 2 and g["interventions"] == 2
    assert (
        client.get(f"/report-projects/{p['id']}/conversation").json()["run"]["status"] == "failed"
    )
    assert "2.1" in get(client, p["id"])["state"]["sections"]
    assert not any(t.get("job_id") == "not-a-task" for t in g["tasks"].values())


def test_manual_section_review_findings_are_visible_without_ai_overwrite(
    client, db_session_factory, graph_agent
):
    from types import SimpleNamespace

    p, run = prepare_graph(client, db_session_factory)
    drain(db_session_factory, 40)
    with db_session_factory() as db:
        row, r = db.get(ReportProject, p["id"]), db.get(ReportRun, run["id"])
        c = deepcopy(r.context)
        c["graph"]["tasks"]["write:1.1"]["manual"] = True
        r.context = c
        content = deepcopy(row.state["sections"]["1.1"]["content"])
        dag.record_success(
            db,
            row,
            r,
            SimpleNamespace(payload={"dag_task": "review:1.1"}),
            {
                "review": {
                    "findings": ["The user's scope needs clarification."],
                    "revise_sections": ["1.1"],
                }
            },
        )
        assert row.state["sections"]["1.1"]["review_status"] == "needs_revision"
        assert row.state["sections"]["1.1"]["content"] == content
        assert "correct:1.1" not in r.context["graph"]["tasks"]


def test_final_consistency_reuses_only_an_identical_review_context(
    client, db_session_factory, graph_agent
):
    p, run = prepare_graph(client, db_session_factory)
    drain(db_session_factory, 40)
    assert sum(name == "ReviewDecision" for name, _ in graph_agent) == 2
    with db_session_factory() as db:
        row, r = db.get(ReportProject, p["id"]), db.get(ReportRun, run["id"])
        final = db.scalar(
            select(ReportJob).where(
                ReportJob.project_id == p["id"],
                ReportJob.payload["dag_task"].as_string() == "consistency:0",
            )
        )
        assert final.result["reused_consistency"] and not final.usage.get("calls", [])
        prior = dag.consistency_stamp(row.state, r.context)
        changed = deepcopy(row.state)
        changed["sections"]["1.1"]["content"]["paragraphs"][0]["text"] += " A new user decision."
        assert dag.consistency_stamp(changed, r.context) != prior
        context = deepcopy(r.context)
        key = next(iter(context["graph"]["source_versions"]))
        context["graph"]["source_versions"][key] = "changed-content-version"
        assert dag.consistency_stamp(row.state, context) != prior


def test_changed_section_forces_fresh_cross_chapter_review(client, db_session_factory, graph_agent):
    p, run = prepare_graph(client, db_session_factory)
    for _ in range(30):
        with db_session_factory() as db:
            r = db.get(ReportRun, run["id"])
            pending = autonomy.pending_jobs(db, r)
            if any(j.payload.get("dag_task") == "consistency:0" for j in pending):
                break
        claim = jobs.claim(db_session_factory)
        assert claim
        asyncio.run(jobs.run_claim(claim, db_session_factory))
    else:
        pytest.fail("No final consistency checkpoint")
    assert sum(name == "ReviewDecision" for name, _ in graph_agent) == 2
    saved = get(client, p["id"])
    content = deepcopy(saved["state"]["sections"]["1.1"]["content"])
    content["paragraphs"][0]["text"] += " The user now narrows the permitted evidence scope."
    response = client.put(
        f"/report-projects/{p['id']}/sections/1.1",
        json={"revision": saved["revision"], "content": content},
    )
    assert response.status_code == 200, response.text
    drain(db_session_factory, 40)
    assert sum(name == "ReviewDecision" for name, _ in graph_agent) == 4
    saved = get(client, p["id"])
    assert saved["state"]["sections"]["1.1"]["content"] == content
    assert graph(db_session_factory, run)["tasks"]["finish"]["status"] == "succeeded"


def test_review_reuse_does_not_trim_evidence_to_fit_cross_chapter_context(
    client, db_session_factory, graph_agent, monkeypatch
):
    original = provider.request_size

    def bounded(schema, context, prompt=None):
        if (
            schema.__name__ == "ReviewDecision"
            and context.get("task") == "validate"
            and "final_consistency" in context
        ):
            return 12001
        return original(schema, context, prompt)

    monkeypatch.setattr(provider, "request_size", bounded)
    p, run = prepare_graph(client, db_session_factory)
    drain(db_session_factory, 40)
    reviews = [context for name, context in graph_agent if name == "ReviewDecision"]
    assert len(reviews) == 3
    assert all("final_consistency" not in c for c in reviews if c["task"] == "validate")
    assert all(c["passages"] for c in reviews if c["task"] == "validate")
    assert graph(db_session_factory, run)["tasks"]["finish"]["status"] == "succeeded"
