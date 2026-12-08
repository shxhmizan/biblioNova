"""Durable PostgreSQL queue. API and worker share database and private object storage.

Scheduler row serializes admission/lease recovery. Work executes outside transactions;
lease token and revision comparisons fence late workers. Paid calls are not auto-retried
on ambiguous failures or expired leases, since an external request may have been billed.
"""

import asyncio
import hashlib
import json
import logging
import time
import traceback
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import OperationalError

from app.config import settings
from app.db import SessionLocal
from app.models import AnalysisResult, AnalysisSession
from app.reporting import dag, domain, provider
from app.reporting.mcp import evidence_client
from app.reporting.models import (
    ReportFile,
    ReportJob,
    ReportPaper,
    ReportPassage,
    ReportProject,
    ReportRevision,
    ReportRun,
    ReportScheduler,
)
from app.reporting.schemas import (
    LiteratureOutput,
    RecommendationOutput,
    ReviewOutput,
    SectionContent,
)
from app.reporting.storage import storage

log = logging.getLogger("biblionova.reports")
PAID = {"autonomy", "recommend", "notes", "section", "review"}
TERMINAL = {"completed", "failed", "cancelled", "stale", "billing_uncertain"}


def failure_details(error):
    """Unwrap MCP/AnyIO exception groups without logging document-bearing messages."""
    pending, details = [error], []
    while pending and len(details) < 16:
        current = pending.pop()
        if isinstance(current, BaseExceptionGroup):
            pending.extend(reversed(current.exceptions))
            continue
        frames = traceback.extract_tb(current.__traceback__)
        locations = " > ".join(
            f"{f.filename.rsplit('/', 1)[-1]}:{f.lineno}:{f.name}" for f in frames
        )
        details.append((type(current).__name__, locations))
    return details or [(type(error).__name__, "")]


def scheduler(db):
    # Migration seeds this singleton. Test databases create tables without migrations.
    if db.get(ReportScheduler, 1) is None:
        if db.get_bind().dialect.name == "postgresql":
            # Fresh databases can receive their first admissions from multiple workers.
            db.execute(pg_insert(ReportScheduler).values(id=1).on_conflict_do_nothing())
        else:
            db.add(ReportScheduler(id=1))
            db.flush()
    return db.scalar(select(ReportScheduler).where(ReportScheduler.id == 1).with_for_update())


def job_out(job):
    result = {
        k: getattr(job, k)
        for k in (
            "id",
            "kind",
            "status",
            "progress",
            "attempts",
            "base_revision",
            "usage",
            "result",
            "error",
            "created_at",
            "updated_at",
        )
    }
    usage = result.get("usage") or {}
    if isinstance(usage.get("provider_error"), dict):
        # Raw upstream diagnostics can echo server credentials; retain them only in the DB.
        detail = usage["provider_error"]
        result["usage"] = usage | {
            "provider_error": {k: detail[k] for k in ("status", "provider") if k in detail}
        }
    if result["status"] == "failed" and result["progress"] == "Completed":
        result["progress"] = "Validation failed; saved writing preserved"
    return result


def model_for(kind):
    if kind in ("notes", "recommend"):
        return settings.report_literature_model
    if kind == "review":
        return settings.report_review_model
    return settings.report_writer_model


async def preflight(kind, consent):
    """Free catalog IO happens before the API acquires scheduler/project row locks."""
    if kind not in PAID:
        return None
    if not consent:
        raise HTTPException(
            422, "Consent is required to send selected content to the model provider"
        )
    if not settings.openrouter_api_key:
        raise HTTPException(
            503, "OpenRouter key is not configured. Manual writing and exports remain available."
        )
    try:
        info = await provider.model_info(model_for(kind))
        role = (
            "literature"
            if kind in ("notes", "recommend")
            else "review"
            if kind == "review"
            else "writer"
        )
        return info | {
            "provider_sort": getattr(settings, f"report_{role}_provider_sort")
            or settings.report_provider_sort
        }
    except Exception as exc:
        raise HTTPException(
            503, "Could not verify model capabilities and prices; no paid job started"
        ) from exc


async def enqueue(db, project, body, preflight_info=None, request_owner=None):
    quota_owner = request_owner or project.owner
    scheduler(db)
    existing = db.scalar(
        select(ReportJob).where(
            ReportJob.project_id == project.id, ReportJob.idempotency_key == body.idempotency_key
        )
    )
    if existing:
        return existing
    domain.check_revision(project, body.revision)
    state = project.state
    approvals = state["approvals"]
    if body.kind in ("section", "review") and not (body.section_id or "").startswith(
        ("1.", "2.", "3.")
    ):
        raise HTTPException(422, "Select a section in Chapters 1, 2 or 3")
    if body.kind == "recommend" and "direction" not in approvals:
        raise HTTPException(409, "Approve a direction first")
    if body.kind in ("section", "review") and "evidence" not in approvals:
        raise HTTPException(409, "Approve evidence first")
    if body.kind == "section":
        if "outline" not in approvals or body.section_id not in {s["id"] for s in state["outline"]}:
            raise HTTPException(409, "Approve the brief and outline before drafting")
    if body.kind == "notes":
        if "papers" not in approvals:
            raise HTTPException(
                409, "Approve the paper collection before preparing literature notes"
            )
        paper = db.get(ReportPaper, body.paper_id)
        if not paper or paper.project_id != project.id or paper.decision != "include":
            raise HTTPException(404, "Approved paper not found")
    if body.kind == "export":
        revision = body.export_revision or body.revision
        saved = db.scalar(
            select(ReportRevision).where(
                ReportRevision.project_id == project.id, ReportRevision.revision == revision
            )
        )
        if not saved or (
            "review" not in saved.snapshot.get("approvals", {})
            and saved.snapshot.get("mode") != "autonomous"
        ):
            raise HTTPException(409, "Export requires an approved, saved revision")
    if body.kind == "external_search" and not body.query.strip():
        raise HTTPException(422, "Specify a search query")
    pending = db.scalar(
        select(func.count())
        .select_from(ReportJob)
        .where(
            ReportJob.owner == quota_owner,
            ReportJob.status.in_(["queued", "running", "retry_wait"]),
        )
    )
    if pending >= 12:
        raise HTTPException(429, "Too many pending report jobs; wait or cancel one")
    global_pending = db.scalar(
        select(func.count())
        .select_from(ReportJob)
        .where(ReportJob.status.in_(["queued", "running", "retry_wait"]))
    )
    if global_pending >= 200:
        raise HTTPException(429, "Report queue is full; retry later")
    if body.kind == "review" and body.section_id not in state.get("sections", {}):
        raise HTTPException(409, "Write and save a section before requesting advisory review")
    # Dedupe repeated clicks across tabs, even with different request keys.
    from app.reporting.exports import RENDERER_VERSION

    content_key = hashlib.sha256(
        json.dumps(
            {
                "revision": project.revision,
                **({"renderer_version": RENDERER_VERSION} if body.kind == "export" else {}),
                "kind": body.kind,
                "section": body.section_id,
                "paper": body.paper_id,
                "query": body.query,
                "format": body.format,
                "export_revision": body.export_revision,
                "model": model_for(body.kind),
                "prompt": provider.PROMPT_VERSION,
                "prompt_hash": hashlib.sha256(provider.PROMPT.encode()).hexdigest(),
                "input_limit": settings.report_max_input_tokens,
                "output_limit": settings.report_max_output_tokens,
                "providers": settings.report_provider_order,
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    duplicate = db.scalar(
        select(ReportJob).where(
            ReportJob.project_id == project.id,
            ReportJob.payload["cache_key"].as_string() == content_key,
            ReportJob.status.in_(["queued", "running", "retry_wait", "completed"]),
        )
    )
    if duplicate:
        return duplicate
    payload = body.model_dump() | {
        "cache_key": content_key,
        "prompt_version": provider.PROMPT_VERSION,
        "input_limit": settings.report_max_input_tokens,
        "output_limit": settings.report_max_output_tokens,
        "prompt_hash": hashlib.sha256(provider.PROMPT.encode()).hexdigest(),
    }
    reserve = 0
    if body.kind in PAID:
        info = preflight_info or await preflight(body.kind, body.consent)
        reserve = provider.estimate(info)
        if (
            settings.report_spending_limit_enabled
            and project.spent_micros + project.reserved_micros + reserve > project.budget_micros
        ):
            raise HTTPException(409, "Insufficient report budget; existing drafts remain available")
        payload["provider_info"] = info
    project.reserved_micros += reserve
    job = ReportJob(
        project_id=project.id,
        owner=quota_owner,
        kind=body.kind,
        idempotency_key=body.idempotency_key,
        base_revision=project.revision,
        payload=payload,
        reserved_micros=reserve,
    )
    db.add(job)
    db.flush()
    return job


def settle(project, job, usage=None, uncertain=False):
    # Conservative accounting reserves the entire amount when billing is unknown.
    # Cancelling a retry must charge responses already received by earlier attempts.
    if usage is None:
        usage = job.usage or {}
        if not job.reserved_micros and "charged_micros" in usage:
            return
    project.reserved_micros = max(0, project.reserved_micros - job.reserved_micros)
    charge = job.reserved_micros if uncertain else (usage or {}).get("cost_micros", 0)
    project.spent_micros += charge
    job.usage = (usage or {}) | {
        "charged_micros": charge,
        "billing_uncertain": uncertain,
        "reserved_micros": job.reserved_micros,
    }
    job.reserved_micros = 0


def claim(factory=SessionLocal):
    now = datetime.now(UTC)
    with factory() as db:
        scheduler(db)
        expired = db.scalars(
            select(ReportJob).where(ReportJob.status == "running", ReportJob.lease_until < now)
        ).all()
        for job in expired:
            project = db.get(ReportProject, job.project_id)
            job.lease_token = None
            if job.kind in PAID:
                job.status = "billing_uncertain" if job.payload.get("paid_started") else "failed"
                job.error = (
                    "Worker lease expired during a paid stage. Check provider usage "
                    "before explicitly retrying."
                )
                settle(
                    project, job, usage=job.usage, uncertain=bool(job.payload.get("paid_started"))
                )
            elif job.attempts < 3 and not job.cancel_requested:
                job.status = "retry_wait"
                job.available_at = now + timedelta(seconds=5)
            else:
                job.status = "cancelled" if job.cancel_requested else "failed"
                job.error = "Worker lease expired; bounded recovery exhausted"
                if job.kind == "ingest":
                    paper = db.get(ReportPaper, job.payload["paper_id"])
                    if paper.document_id == job.payload["file_id"]:
                        paper.extraction_status = job.status
                        paper.extraction_error = job.error
        from app.reporting.autonomy import job_stopped

        for expired_job in expired:
            job_stopped(db, db.get(ReportProject, expired_job.project_id), expired_job)
        running = db.scalars(select(ReportJob).where(ReportJob.status == "running")).all()
        if len(running) >= settings.report_max_concurrency:
            db.commit()
            return None
        jobs = db.scalars(
            select(ReportJob)
            .where(ReportJob.status.in_(["queued", "retry_wait"]), ReportJob.available_at <= now)
            .order_by(ReportJob.created_at)
            .limit(100)
        ).all()
        for job in jobs:
            if job.cancel_requested:
                job.status = "cancelled"
                settle(db.get(ReportProject, job.project_id), job)
                continue
            batch = job.payload.get("section_batch")
            siblings = [j for j in running if batch and j.payload.get("section_batch") == batch]
            owner_slots = {
                j.payload.get("section_batch") or j.id for j in running if j.owner == job.owner
            }
            if not siblings and len(owner_slots) >= settings.report_user_concurrency:
                continue
            limit = (
                settings.report_task_concurrency
                if job.payload.get("workflow_version") == dag.VERSION
                else 2
            )
            if len(siblings) >= limit:
                continue
            if any(j.project_id == job.project_id and j not in siblings for j in running):
                continue
            job.status = "running"
            queued_at = (
                datetime.fromisoformat(job.payload["queued_at"])
                if job.payload.get("queued_at")
                else job.created_at
            )
            queued_at = queued_at.replace(tzinfo=UTC) if queued_at.tzinfo is None else queued_at
            job.payload = job.payload | {
                "queue_seconds": round(
                    job.payload.get("queue_seconds", 0) + (now - queued_at).total_seconds(), 3
                ),
                "started_at": now.isoformat(),
            }
            if job.payload.get("dag_task"):
                run = db.get(ReportRun, job.payload["run_id"])
                context = deepcopy(run.context)
                context["graph"]["peak_running"] = max(
                    context["graph"].get("peak_running", 0), len(siblings) + 1
                )
                run.context = context
            job.attempts += 1
            job.progress = "Preparing scoped evidence"
            job.lease_token = str(uuid4())
            job.lease_until = now + timedelta(seconds=90)
            job.updated_at = now
            result = (job.id, job.lease_token)
            db.commit()
            return result
        db.commit()
        return None


async def heartbeat(job_id, token, task, factory):
    while not task.done():
        await asyncio.sleep(10)
        with factory() as db:
            scheduler(db)
            job = db.get(ReportJob, job_id)
            if not job or job.lease_token != token or job.status != "running":
                task.cancel()
                return
            if job.cancel_requested:
                task.cancel()
                return
            job.lease_until = datetime.now(UTC) + timedelta(seconds=90)
            db.commit()


def checkpoint(factory, job_id, token, progress, paid_start=False):
    with factory() as db:
        scheduler(db)
        job = db.get(ReportJob, job_id)
        if not job or job.lease_token != token or job.cancel_requested:
            raise asyncio.CancelledError()
        if paid_start:
            project = db.get(ReportProject, job.project_id)
            if project.revision != job.base_revision and not dag.valid_job(db, project, job):
                raise ValueError("Project changed before generation; create a new job")
            job.payload = job.payload | {"paid_started": True}
        # Model summaries may exceed the VARCHAR progress label; full text stays in messages.
        job.progress = progress[:200]
        job.lease_until = datetime.now(UTC) + timedelta(seconds=90)
        db.commit()


def reserve_provider_call(factory, job_id, token, required, usage):
    """Reserve the bounded next call using its actual context, under the queue lock."""
    with factory() as db:
        scheduler(db)
        job = db.get(ReportJob, job_id)
        if not job or job.lease_token != token or job.status != "running" or job.cancel_requested:
            raise asyncio.CancelledError()
        project = db.scalar(
            select(ReportProject).where(ReportProject.id == job.project_id).with_for_update()
        )
        total = usage.get("cost_micros", 0) + required
        remaining_reservations = project.reserved_micros - job.reserved_micros
        if (
            settings.report_spending_limit_enabled
            and project.spent_micros + remaining_reservations + total > project.budget_micros
        ):
            job.payload = job.payload | {"budget_wait": True}
            db.commit()
            raise provider.ProviderFailure(
                "Spending limit reached before the next paid call; saved work is preserved.", usage
            )
        project.reserved_micros = remaining_reservations + total
        job.reserved_micros = total
        db.commit()


def publish_preview(factory, job_id, token, preview):
    """Ephemeral, private job metadata; no partial JSON enters a report revision."""
    with factory() as db:
        job = db.scalar(select(ReportJob).where(ReportJob.id == job_id).with_for_update())
        if not job or job.lease_token != token or job.status != "running" or job.cancel_requested:
            raise asyncio.CancelledError()
        project = db.get(ReportProject, job.project_id)
        if project.revision != job.base_revision and not dag.valid_job(db, project, job):
            raise asyncio.CancelledError()
        job.payload = job.payload | {
            "stream_preview": preview | {"run_id": job.payload.get("run_id")},
            "stream_preview_lease": token,
        }
        db.commit()


def cache_provider_response(factory, job_id, token, key, output, call_usage, total_usage):
    with factory() as db:
        job = db.scalar(select(ReportJob).where(ReportJob.id == job_id).with_for_update())
        if not job or job.lease_token != token or job.status != "running" or job.cancel_requested:
            raise asyncio.CancelledError()
        cache = job.payload.get("provider_cache", {}) | {
            key: {"output": output, "usage": call_usage}
        }
        job.payload = job.payload | {"provider_cache": cache, "paid_started": False}
        job.usage = total_usage
        db.commit()


def make_context(db, project, job):
    # Snapshot is built by trusted host code after project ownership was checked at admission.
    session = db.get(AnalysisSession, project.analysis_id)
    evidence = domain.resolve_evidence(db, project)
    results = {
        r.agent_name: r.result_json
        for r in db.scalars(select(AnalysisResult).where(AnalysisResult.session_id == session.id))
    }
    analysis = {
        "id": session.id,
        "goal": session.goal,
        "corpus_stats": session.corpus_stats,
        "executive_summary": session.executive_summary,
        "results": bounded_analysis(results),
        "response_limits": (
            "Long arrays/text are explicitly truncated; use the analysis UI for full results."
        ),
    }
    analysis = deepcopy(project.state.get("analysis_snapshot") or analysis)
    corpus = []
    if job.kind == "recommend":
        domain.check_corpus_version(project, session)
        terms = set(project.state["brief"]["direction"].casefold().split())
        records = sorted(
            session.parsed_records or [],
            key=lambda r: (
                -sum(
                    t in (str(r.get("title", "")) + " " + str(r.get("abstract", ""))).casefold()
                    for t in terms
                )
            ),
        )[:20]
        for record in records:
            paper = domain.add_paper(
                db,
                project,
                record,
                {
                    "source": "analysis_corpus",
                    "analysis_id": session.id,
                    "record_id": record.get("id"),
                },
            )
            corpus.append(domain.paper_out(paper))
        db.flush()
    return evidence | {
        "analysis": analysis,
        "corpus": corpus,
        "external_query": job.payload.get("query"),
    }


async def execute(job_id, token, factory):
    checkpoint(factory, job_id, token, "Reading the saved project and document version")
    with factory() as db:
        job = db.get(ReportJob, job_id)
        project = db.get(ReportProject, job.project_id)
        kind = job.kind
        if kind in ("section", "review") and not (job.payload.get("section_id") or "").startswith(
            ("1.", "2.", "3.")
        ):
            raise ValueError("Select a valid section in Chapters 1, 2 or 3")
        data = deepcopy(job.payload)
        state = deepcopy(project.state)
        if (
            project.revision != job.base_revision
            and not dag.valid_job(db, project, job)
            and job.kind
            not in (
                "export",
                "ingest",
                "template_ingest",
            )
        ):
            return {"stale": True}, {}
        if job.kind == "autonomy":
            from app.reporting.autonomy import execute as execute_autonomous

            db.close()
            return await execute_autonomous(job_id, token, factory)
        if job.kind in ("ingest", "template_ingest"):
            file = db.get(ReportFile, data["file_id"])
            path = storage.path(file.storage_key)
            from app.reporting.subprocesses import isolated

            returncode, stdout = await isolated(
                "app.reporting.parse_pdf", [str(path), str(settings.report_max_pdf_pages)], 35, 512
            )
            parsed = json.loads(stdout or "{}")
            if returncode or parsed.get("error"):
                raise ValueError(parsed.get("error", "PDF parser failed"))
            return {"extraction": parsed, "file_id": file.id, "paper_id": data.get("paper_id")}, {}
        if job.kind == "export":
            from app.reporting.exports import RENDERER_VERSION

            revision = data.get("export_revision") or job.base_revision
            saved = db.scalar(
                select(ReportRevision).where(
                    ReportRevision.project_id == project.id, ReportRevision.revision == revision
                )
            )
            if saved.snapshot.get("mode") == "autonomous":
                findings = domain.validate_project(
                    saved.snapshot, domain.resolve_evidence(db, project, saved.snapshot)
                )
                if any(f["severity"] == "error" for f in findings):
                    raise ValueError("Resolve citation errors before export")
                if not saved.snapshot.get("sections"):
                    raise ValueError("Write report content before exporting")
            cached = db.scalars(
                select(ReportFile).where(
                    ReportFile.project_id == project.id, ReportFile.kind == "export"
                )
            ).all()
            for file in cached:
                if (
                    file.metadata_json.get("revision") == revision
                    and file.metadata_json.get("format") == data["format"]
                    and file.metadata_json.get("renderer_version") == RENDERER_VERSION
                    and file.metadata_json.get("template_version")
                    == saved.snapshot["template_version"]
                ):
                    return {"file_id": file.id, "revision": revision, "cached": True}, {}
            # Rendering runs in a killable subprocess, with time and memory limits.
            import tempfile
            from pathlib import Path

            with tempfile.TemporaryDirectory(prefix="biblionova-export-") as temp:
                snapshot_path = Path(temp) / "snapshot.json"
                from app.reporting.exports import with_images

                snapshot_path.write_text(json.dumps(with_images(db, project.id, saved.snapshot)))
                snapshot_path.chmod(0o600)
                output_path = Path(temp) / "export"
                from app.reporting.subprocesses import isolated

                returncode, stdout = await isolated(
                    "app.reporting.render_export",
                    [str(snapshot_path), str(output_path), data["format"]],
                    90,
                    768,
                )
                if returncode:
                    raise ValueError("Document rendering failed; saved draft is unchanged")
                content = output_path.read_bytes()
                metadata = json.loads(stdout)
            key, digest = storage.put(content)
            return {
                "storage_key": key,
                "content_hash": digest,
                "size": len(content),
                "metadata": metadata
                | {
                    "revision": revision,
                    "format": data["format"],
                    "template_version": saved.snapshot["template_version"],
                    "renderer_version": RENDERER_VERSION,
                },
            }, {}
        snapshot = make_context(db, project, job)
        db.commit()
    if kind == "external_search":
        async with evidence_client(snapshot, "external") as (call, discovered):
            result = await call("search_external_papers", query=data["query"], limit=15)
            return {"external": result, "mcp_tools": discovered}, {}
    role = (
        "literature"
        if kind in ("recommend", "notes")
        else "review"
        if kind == "review"
        else "writer"
    )
    checkpoint(factory, job_id, token, "Discovering scoped MCP tools and retrieving evidence")
    async with evidence_client(snapshot, role) as (call, discovered):
        if kind == "recommend":
            evidence = await call("search_corpus", query=state["brief"]["direction"], limit=8)
            schema = RecommendationOutput
            context = {
                "task": "Recommend relevant papers; do not change inclusion decisions.",
                "direction": state["brief"]["direction"],
                "candidates": [
                    {
                        **p,
                        "metadata": {
                            k: str(v)[:500]
                            for k, v in p["metadata"].items()
                            if k in ("title", "abstract", "author", "year", "doi")
                        },
                    }
                    for p in evidence["items"]
                ],
            }
        else:
            if kind == "notes":
                passages = (await call("get_paper_content", paper_id=data["paper_id"], limit=8))[
                    "items"
                ]
                schema = LiteratureOutput
            else:
                item = next((s for s in state["outline"] if s["id"] == data.get("section_id")), {})
                passages = (
                    await call(
                        "search_evidence",
                        query=item.get("title", "") + " " + state["brief"]["direction"],
                        limit=8,
                    )
                )["items"]
                schema = ReviewOutput if kind == "review" else SectionContent
            # Bound actual context in addition to tool page sizes; keep only supplied passage IDs.
            passages = passages[:3]
            for p in passages:
                p["text"] = p["text"][:800]
            context = {
                "task": kind,
                "brief": {
                    k: v
                    for k, v in state["brief"].items()
                    if k not in ("author", "programme", "institution", "template")
                },
                "outline": state["outline"],
                "section": data.get("section_id"),
                "passages": passages,
                "evidence_limitations": {p["id"]: p["evidence_level"] for p in snapshot["papers"]},
            }
            if role in ("writer", "review"):
                analysis = await call("get_analysis_results")
                context["completed_analysis"] = {
                    k: analysis[k] for k in ("id", "goal", "corpus_stats")
                }
            if kind == "review":
                # Bounded advisory checks; ask about one section per job when supplied.
                context["current_section"] = state["sections"].get(data.get("section_id"), {})
        if kind == "notes" and not context["passages"]:
            return {
                "suggestion": {
                    "notes": [],
                    "uncertainties": [
                        (
                            "Metadata only: no supporting text is available "
                            "to extract research details."
                        )
                    ],
                },
                "context": context,
                "mcp_tools": discovered,
                "model": None,
                "prompt_version": provider.PROMPT_VERSION,
            }, {"cost_micros": 0, "calls": []}
        if (
            data.get("prompt_version") != provider.PROMPT_VERSION
            or data.get("prompt_hash") != hashlib.sha256(provider.PROMPT.encode()).hexdigest()
        ):
            raise ValueError("Prompt version changed; create a new generation request")
        info = data["provider_info"]
        checkpoint(
            factory, job_id, token, f"Generating {kind} with {info['model']}", paid_start=True
        )
        if role == "literature":
            from agents.nodes.literature_review import literature_review_node

            output, usage = await literature_review_node(
                context, info, job_id, recommend=kind == "recommend"
            )
        elif role == "writer":
            from agents.nodes.insights_reporting import draft_proposal_section

            output, usage = await draft_proposal_section(context, info, job_id)
        else:
            output, usage = await provider.generate(info, schema, context, job_id)
        return {
            "suggestion": output,
            "context": context,
            "mcp_tools": discovered,
            "model": info["model"],
            "prompt_version": provider.PROMPT_VERSION,
        }, usage


def complete(job_id, token, result=None, usage=None, error=None, factory=SessionLocal):
    with factory() as db:
        scheduler(db)
        job = db.get(ReportJob, job_id)
        if not job or job.lease_token != token or job.status != "running":
            if result and result.get("storage_key"):
                storage.delete(result["storage_key"])
            return
        project = db.scalar(
            select(ReportProject).where(ReportProject.id == job.project_id).with_for_update()
        )
        uncertain = (isinstance(error, provider.ProviderFailure) and "uncertain" in str(error)) or (
            error is not None
            and not isinstance(error, provider.ProviderFailure)
            and job.kind in PAID
            and job.payload.get("paid_started")
        )
        if (
            error
            and getattr(error, "retryable", False)
            and job.attempts < 3
            and not job.cancel_requested
        ):
            job.status = "retry_wait"
            job.available_at = datetime.now(UTC) + timedelta(
                seconds=max(15 * 2 ** (job.attempts - 1), getattr(error, "retry_after", 15))
            )
            job.progress = "Temporary provider failure; retry scheduled"
            job.payload = job.payload | {
                "paid_started": False,
                "queued_at": datetime.now(UTC).isoformat(),
            }
            job.usage = usage or job.usage
            job.lease_token = None
            db.commit()
            return
        usage = (usage or job.usage or {}) | {
            "queue_seconds": job.payload.get("queue_seconds"),
            "attempts": job.attempts,
            "action": (result or {}).get("action", {}).get("action") or job.kind,
            "section": (result or {}).get("action", {}).get("section_id")
            or job.payload.get("section_id"),
        }
        usage |= {
            "workflow_version": job.payload.get("workflow_version", "legacy.v1"),
            "task": job.payload.get("dag_task"),
            "reservation_micros": job.reserved_micros,
        }
        if job.payload.get("dag_task"):
            run = db.get(ReportRun, job.payload["run_id"])
            node = (
                run.context.get("graph", {}).get("tasks", {}).get(job.payload["dag_task"], {})
                if run
                else {}
            )
            usage["action"] = node.get("kind", usage["action"])
            usage["section"] = node.get("section_id")
        settle(project, job, usage, uncertain)
        job.lease_token = None
        job.updated_at = datetime.now(UTC)
        job.result = result or {}
        if job.cancel_requested or isinstance(error, asyncio.CancelledError):
            job.status = "cancelled"
            job.progress = "Cancelled; completed work preserved"
            if job.kind == "ingest":
                paper = db.get(ReportPaper, job.payload["paper_id"])
                if paper.document_id == job.payload["file_id"]:
                    paper.extraction_status = "cancelled"
                    paper.extraction_error = (
                        "Extraction cancelled; metadata or abstract evidence remains available."
                    )
        elif error:
            job.status = "billing_uncertain" if uncertain else "failed"
            job.error = (
                str(error)[:1000]
                if isinstance(error, (ValueError, provider.ProviderFailure))
                else f"Internal report error ({failure_details(error)[0][0]}); "
                "saved work is preserved. "
                f"Diagnostic request ID: {job.id}."
            )
            job.progress = "Failed; retry explicitly after reviewing the error"
            if job.kind == "template_ingest":
                state = deepcopy(project.state)
                if state.get("template_source", {}).get("file_id") == job.payload["file_id"]:
                    state["template_source"] = state["template_source"] | {
                        "status": "failed",
                        "error": job.error,
                    }
                    domain.save_revision(db, project, state)
            if job.kind == "ingest":
                paper = db.get(ReportPaper, job.payload["paper_id"])
                if paper.document_id == job.payload["file_id"]:
                    paper.extraction_status = "failed"
                    paper.extraction_error = job.error
        elif (result or {}).get("stale") or (
            project.revision != job.base_revision
            and not dag.valid_job(db, project, job)
            and job.kind not in ("export", "ingest", "template_ingest")
        ):
            job.status = "stale"
            job.progress = "Project changed; result retained for inspection, not applied"
        else:
            job.status = "completed"
            job.progress = "Completed"
            state = deepcopy(project.state)
            if job.kind == "autonomy":
                from app.reporting.autonomy import apply

                try:
                    with db.begin_nested():
                        apply(db, project, job, result)
                except (ValueError, HTTPException) as exc:
                    job.status = "failed"
                    job.error = str(exc)[:1000]
                    from app.reporting.autonomy import recover_action

                    recover_action(db, project, job)
            elif job.kind == "template_ingest":
                if state.get("template_source", {}).get("file_id") != result["file_id"]:
                    job.status = "stale"
                else:
                    import re

                    headings = []
                    for passage in result["extraction"]["passages"]:
                        for line in passage["text"].splitlines():
                            line = line.strip()
                            if len(line) <= 160 and re.match(
                                r"^(?:CHAPTER\s+(?:[1-3]|ONE|TWO|THREE)|[1-3]\.[1-9][0-9]?(?:\.[1-9])?\s+)",
                                line,
                                re.I,
                            ):
                                headings.append({"text": line, "page_index": passage["page_index"]})
                    state["template_source"] = state["template_source"] | {
                        "status": "completed",
                        "headings": headings[:60],
                        "page_count": result["extraction"]["page_count"],
                        "purpose": "untrusted_structure_only",
                    }
                    domain.save_revision(db, project, state)
                    job.result = {
                        "file_id": result["file_id"],
                        "heading_count": len(headings),
                        "purpose": "structure_only",
                    }
            elif job.kind == "ingest":
                paper = db.get(ReportPaper, result["paper_id"])
                if paper.document_id != result["file_id"]:
                    job.status = "stale"
                    job.progress = "A newer document version replaced this upload"
                    db.commit()
                    return
                file = db.get(ReportFile, result["file_id"])
                existing_total = (
                    db.scalar(
                        select(func.sum(func.length(ReportPassage.text))).where(
                            ReportPassage.project_id == project.id
                        )
                    )
                    or 0
                )
                if (
                    existing_total + sum(len(p["text"]) for p in result["extraction"]["passages"])
                    > 2000000
                ):
                    job.status = "failed"
                    job.error = "Project evidence text limit exceeded (2 million characters)"
                    paper.extraction_status = "failed"
                    paper.extraction_error = job.error
                else:
                    for i, p in enumerate(result["extraction"]["passages"]):
                        passage_id = f"{paper.id}:{file.content_hash[:16]}:{i}"
                        if not db.get(ReportPassage, passage_id):
                            db.add(
                                ReportPassage(
                                    id=passage_id,
                                    project_id=project.id,
                                    paper_id=paper.id,
                                    document_hash=file.content_hash,
                                    **p,
                                )
                            )
                    paper.document_id = file.id
                    paper.evidence_level = "full_text"
                    paper.extraction_status = "completed"
                    paper.extraction_error = None
                    file.metadata_json = file.metadata_json | {
                        "page_count": result["extraction"]["page_count"],
                        "warning": result["extraction"]["partial_text_warning"],
                    }
                    domain.invalidate(state, "evidence")
                    domain.save_revision(db, project, state)
                job.result = {
                    "file_id": file.id,
                    "paper_id": paper.id,
                    "passage_count": len(result["extraction"]["passages"]),
                }
            elif job.kind == "export" and result.get("storage_key"):
                file = ReportFile(
                    project_id=project.id,
                    kind="export",
                    storage_key=result["storage_key"],
                    content_hash=result["content_hash"],
                    size=result["size"],
                    metadata_json=result["metadata"],
                )
                db.add(file)
                db.flush()
                job.result = {"file_id": file.id, **result["metadata"]}
            elif job.kind == "external_search":
                count = db.scalar(
                    select(func.count())
                    .select_from(ReportPaper)
                    .where(ReportPaper.project_id == project.id)
                )
                for record in result["external"]["items"][: max(0, 100 - count)]:
                    domain.add_paper(
                        db,
                        project,
                        record,
                        {
                            "source": record.get("source"),
                            "query": job.payload["query"],
                            "acquired_at": datetime.now(UTC).isoformat(),
                            "original_analysis_corpus": False,
                        },
                    )
                job.result = {
                    "count": len(result["external"]["items"]),
                    "errors": result["external"]["errors"],
                    "mcp_tools": result["mcp_tools"],
                }
                if not result["external"]["items"] and result["external"]["errors"]:
                    job.status = "failed"
                    job.error = (
                        "External providers could not retrieve papers; "
                        "existing collection is unchanged."
                    )
                else:
                    state["last_external_search"] = job.result
                    domain.save_revision(db, project, state)
            elif job.kind == "recommend":
                permitted = {p["id"] for p in result["context"]["candidates"]}
                if any(
                    r["paper_id"] not in permitted for r in result["suggestion"]["recommendations"]
                ):
                    job.status = "failed"
                    job.error = "Recommendation referenced an unknown candidate"
                else:
                    state["recommendations"] = result["suggestion"]["recommendations"]
                    domain.save_revision(db, project, state)
            elif job.kind in ("section", "notes"):
                supplied = {p["id"]: p for p in result["context"].get("passages", [])}
                if job.kind == "section":
                    findings = domain.validate_content(
                        result["suggestion"],
                        domain.resolve_evidence(db, project, state),
                        state["brief"],
                    )
                else:
                    paragraphs = [
                        {"text": n["statement"], "kind": n["kind"], "citations": [n["citation"]]}
                        for n in result["suggestion"]["notes"]
                    ]
                    findings = (
                        domain.validate_content(
                            {"paragraphs": paragraphs, "missing_evidence": []},
                            domain.resolve_evidence(db, project, state),
                            state["brief"],
                        )
                        if paragraphs
                        else [
                            {
                                "severity": "notice",
                                "code": "missing_evidence",
                                "message": (
                                    "No supported details were extracted; "
                                    "inspect the uncertainties."
                                ),
                            }
                        ]
                    )
                citations = (
                    [c for p in result["suggestion"]["paragraphs"] for c in p["citations"]]
                    if job.kind == "section"
                    else [n["citation"] for n in result["suggestion"]["notes"]]
                )
                if any(
                    c["passage_id"] not in supplied
                    or c["quote"] not in supplied[c["passage_id"]]["text"]
                    for c in citations
                ):
                    findings.append(
                        {
                            "severity": "error",
                            "code": "unsupplied_passage",
                            "message": "Citation was not supplied to this generation.",
                        }
                    )
                job.result = result | {"findings": findings}
                if any(f["severity"] == "error" for f in findings):
                    job.status = "failed"
                    job.error = (
                        "Unknown citation or non-matching quote; suggestion cannot be accepted"
                    )
            elif job.kind == "review":
                state["advisory_findings"] = result["suggestion"]["findings"]
                state["findings"] = domain.validate_project(
                    state, domain.resolve_evidence(db, project, state)
                )
                domain.save_revision(db, project, state)
        if job.status in ("cancelled", "stale", "failed") and result and result.get("storage_key"):
            storage.delete(result["storage_key"])
        from app.reporting.autonomy import job_stopped

        job_stopped(db, project, job)
        db.commit()
        log.info(
            "report_job id=%s kind=%s status=%s attempts=%s model=%s",
            job.id,
            job.kind,
            job.status,
            job.attempts,
            job.payload.get("provider_info", {}).get("model"),
        )


async def run_claim(claimed, factory=SessionLocal):
    job_id, token = claimed
    started = time.monotonic()
    usage = None
    task = asyncio.create_task(execute(job_id, token, factory))
    pulse = asyncio.create_task(heartbeat(job_id, token, task, factory))
    try:
        result, usage = await task
        usage["latency_seconds"] = round(time.monotonic() - started, 3)
        complete(job_id, token, result, usage, factory=factory)
    except BaseException as exc:
        # Log code locations and exception class only; exception strings can contain source
        # documents, SQL parameters, or provider secrets. Never log locals or raw responses.
        for error_type, locations in failure_details(exc):
            log.error("report_failure id=%s type=%s locations=%s", job_id, error_type, locations)
        if isinstance(exc, (KeyboardInterrupt, SystemExit)):
            raise
        complete(
            job_id,
            token,
            usage=(getattr(exc, "usage", None) or usage or {})
            | {"latency_seconds": round(time.monotonic() - started, 3)},
            error=exc,
            factory=factory,
        )
    finally:
        pulse.cancel()
        try:
            await pulse
        except asyncio.CancelledError:
            pass


async def worker():
    tasks = set()
    while True:
        tasks = {t for t in tasks if not t.done()}
        if len(tasks) < settings.report_max_concurrency:
            try:
                claimed = claim()
            except OperationalError:
                log.warning("report_worker database unavailable; retrying queue poll in 5 seconds")
                await asyncio.sleep(5)
                continue
            if claimed:
                tasks.add(asyncio.create_task(run_claim(claimed)))
                continue
        await asyncio.sleep(1)


def bounded_analysis(value, depth=0):
    """Keep MCP analysis responses bounded without substituting invented summaries."""
    if depth > 6:
        return {"omitted": True, "reason": "MCP nesting limit"}
    if isinstance(value, dict):
        result = {k: bounded_analysis(v, depth + 1) for k, v in list(value.items())[:40]}
        if len(value) > 40:
            result["_omitted_keys"] = len(value) - 40
        return result
    if isinstance(value, list):
        items = [bounded_analysis(v, depth + 1) for v in value[:20]]
        return (
            {"items": items, "total": len(value), "truncated": True} if len(value) > 20 else items
        )
    if isinstance(value, str) and len(value) > 2000:
        return {"excerpt": value[:2000], "truncated": True}
    return value


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(worker())
