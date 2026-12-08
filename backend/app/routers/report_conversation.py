"""Authenticated conversational commands; routine decisions are delegated, never approvals."""

from copy import deepcopy
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.auth import Actor, get_actor
from app.config import settings
from app.db import get_db
from app.reporting import autonomy, domain, jobs, provider
from app.reporting.autonomy_schemas import AnswerQuestion, StartRun
from app.reporting.models import ReportJob, ReportMessage, ReportQuestion, ReportRevision, ReportRun
from app.reporting.schemas import Strict
from app.routers.report_projects import mutation

router = APIRouter(prefix="/report-projects", tags=["report-conversation"])


def run_out(run):
    if not run:
        return None
    return {
        "workflow_version": run.context.get("workflow_version", "legacy.v1"),
        "graph": autonomy.dag.progress(run),
        "id": run.id,
        "status": run.status,
        "active_job_id": run.active_job_id,
        "revision": run.revision,
        "steps": run.context.get("steps", 0),
        "first_section_at": run.context.get("first_section_at"),
        "completed_sections": len(run.context.get("completed_sections", [])),
        "planned_sections": len(run.context.get("targets", [])),
        "file_id": run.context.get("file_id"),
        "export_revision": run.context.get("export_revision"),
        "external_search": run.context.get("external_search", False),
        "updated_at": run.updated_at,
        "created_at": run.created_at,
    }


@router.get("/{project_id}/conversation")
def conversation(
    project_id: str,
    after: int = Query(0, ge=0),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = domain.project_for(db, actor, project_id)
    latest = db.scalar(
        select(ReportRun)
        .where(ReportRun.project_id == project.id)
        .order_by(ReportRun.created_at.desc())
        .limit(1)
    )
    rows = db.scalars(
        select(ReportMessage)
        .where(ReportMessage.project_id == project.id, ReportMessage.sequence > after)
        .order_by(ReportMessage.sequence)
        .limit(100)
    ).all()
    q = db.scalar(
        select(ReportQuestion)
        .where(ReportQuestion.project_id == project.id, ReportQuestion.status == "pending")
        .limit(1)
    )
    return {
        "run": run_out(latest),
        "messages": [
            {"id": m.id, "sequence": m.sequence, "role": m.role, "text": m.text, "run_id": m.run_id}
            for m in rows
        ],
        "next_after": rows[-1].sequence if rows else after,
        "question": {
            "id": q.id,
            "run_id": q.run_id,
            "revision": q.revision,
            "text": q.question,
            "reason": q.reason,
            "optional": bool(q.optional),
            "suggestions": autonomy.clarification_options(db, project, q.question, q.suggestions),
        }
        if q
        else None,
    }


@router.get("/{project_id}/stream")
def stream(
    project_id: str,
    request: Request,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    domain.project_for(db, actor, project_id)
    factory = sessionmaker(bind=db.get_bind())
    db.close()
    from app.reporting.live import events

    return StreamingResponse(
        events(factory, project_id, actor, request.is_disconnected),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-store", "X-Accel-Buffering": "no"},
    )


async def infos(saved_models=None):
    # Free current catalogs, outside row locks. No provider credits are consumed.
    models = {
        "coordinator": settings.report_coordinator_model,
        "writer": settings.report_writer_model,
        "literature": settings.report_literature_model,
        "review": settings.report_review_model,
    }
    if saved_models:
        models = {role: info["model"] for role, info in saved_models.items()}
    cache = {}
    try:
        for model in set(models.values()):
            cache[model] = await provider.model_info(model)
    except Exception as exc:
        raise HTTPException(
            503,
            f"Configured model {model} capability or price lookup unavailable. "
            "No substitute was selected; your draft is unchanged.",
        ) from exc
    return {
        role: cache[model]
        | {
            "provider_sort": (saved_models[role].get("provider_sort") if saved_models else None)
            or getattr(settings, f"report_{role}_provider_sort")
            or settings.report_provider_sort
        }
        for role, model in models.items()
    }


@router.post("/{project_id}/conversation", status_code=202)
async def send(
    project_id: str,
    body: StartRun,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = domain.project_for(db, actor, project_id)
    existing = db.scalar(
        select(ReportRun).where(
            ReportRun.project_id == project.id, ReportRun.request_key == body.request_key
        )
    )
    if existing:
        return run_out(existing)
    consent = body.consent or project.state.get("delegation", {}).get("provider_consent", False)
    if not consent:
        raise HTTPException(
            422,
            (
                "Consent to send selected content to the configured model provider is "
                "required once for this report."
            ),
        )
    if body.text.strip().casefold() in ("stop", "pause"):
        project = mutation(db, actor, project_id, body.revision)
        autonomy.stop(db, project)
        db.commit()
        return {"status": "paused"}
    if body.text.strip().casefold() in ("continue", "resume"):
        latest = db.scalar(
            select(ReportRun)
            .where(ReportRun.project_id == project.id)
            .order_by(ReportRun.created_at.desc())
            .limit(1)
        )
        if latest:
            return await resume(
                project_id, latest.id, RevisionCommand(revision=body.revision), actor, db
            )
    model_infos = await infos()
    db.rollback()
    project = mutation(db, actor, project_id)
    # Duplicate check is repeated under the scheduler lock.
    body = body.model_copy(update={"consent": consent})
    run = autonomy.start(db, project, body, model_infos, request_owner=domain.owner_key(actor))
    db.commit()
    return run_out(run)


class RevisionCommand(Strict):
    revision: int = Field(ge=1)


@router.post("/{project_id}/runs/{run_id}/stop")
def stop(
    project_id: str, run_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)
):
    project = mutation(db, actor, project_id)
    run = db.get(ReportRun, run_id)
    if not run or run.project_id != project.id:
        raise HTTPException(404, "Request not found")
    if run.status in autonomy.ACTIVE:
        autonomy.stop(db, project)
    db.commit()
    return run_out(run)


@router.post("/{project_id}/runs/{run_id}/resume", status_code=202)
async def resume(
    project_id: str,
    run_id: str,
    body: RevisionCommand,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = domain.project_for(db, actor, project_id)
    run = db.get(ReportRun, run_id)
    if not run or run.project_id != project.id:
        raise HTTPException(404, "Request not found")
    model_infos = await infos(run.context.get("models"))
    db.rollback()
    project = mutation(db, actor, project_id, body.revision)
    db.refresh(run)
    if run.status in ("running", "completed"):
        return run_out(run)
    if run.status == "superseded":
        raise HTTPException(409, "A newer instruction replaced this request")
    pending = db.scalar(
        select(ReportQuestion).where(
            ReportQuestion.run_id == run.id, ReportQuestion.status == "pending"
        )
    )
    if pending:
        if pending.revision != project.revision:
            pending.status = "superseded"
            db.flush()
            run.revision = project.revision
            autonomy.ask(
                db,
                project,
                run,
                pending.question,
                pending.reason,
                bool(pending.optional),
                pending.suggestions,
            )
        run.status = "waiting"
        db.commit()
        return run_out(run)
    previous = db.get(ReportJob, run.active_job_id) if run.active_job_id else None
    if any(j.status == "running" for j in autonomy.pending_jobs(db, run)) or (
        previous and previous.status == "running"
    ):
        raise HTTPException(409, "Waiting for the stopped worker to release its lease")
    context = deepcopy(run.context)
    context["models"] = model_infos
    if project.state.get("template_source", {}).get("status") != "queued":
        context["await_template"] = None
    context["targets"] = [i for i in context["targets"] if i.startswith(("1.", "2.", "3."))]
    context["version"] = autonomy.VERSION
    # Each resumption receives a new checkpoint index; an old job cannot be claimed twice.
    context["steps"] += 1
    context["errors"] = 0
    if run.revision != project.revision and not autonomy.dag.enabled(run):
        affected = {
            key for key, section in project.state["sections"].items() if section.get("needs_review")
        }
        context["completed_sections"] = [
            i for i in context["completed_sections"] if i not in affected
        ]
        context["reviewed_sections"] = [
            i for i in context.get("reviewed_sections", []) if i not in affected
        ]
        context["validated"] = False
        context["exported"] = False
    run.context = context
    run.revision = project.revision
    run.status = "running"
    if autonomy.dag.enabled(run) and run.context.get("graph"):
        try:
            autonomy.dag.install(db, project, run, resume=True)
        except ValueError as exc:
            raise HTTPException(
                409,
                "The saved plan needs valid Chapter 1–3 dependencies "
                "and selected evidence before Resume.",
            ) from exc
    autonomy.message(db, project, run, "Continuing from the saved draft and evidence.")
    autonomy.schedule(db, project, run)
    db.commit()
    return run_out(run)


@router.post("/{project_id}/questions/{question_id}/answer", status_code=202)
def answer(
    project_id: str,
    question_id: str,
    body: AnswerQuestion,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id)
    q = db.get(ReportQuestion, question_id)
    if not q or q.project_id != project.id:
        raise HTTPException(404, "Question not found")
    run = autonomy.answer(db, project, q, body)
    db.commit()
    return run_out(run)


class BudgetCommand(RevisionCommand):
    limit_usd: float = Field(gt=0, le=100)


@router.put("/{project_id}/budget")
def budget(
    project_id: str,
    body: BudgetCommand,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    if settings.report_spending_limit_enabled and body.limit_usd > settings.report_max_cost_usd:
        raise HTTPException(422, "Budget exceeds the configured per-report maximum")
    if body.limit_usd * 1e6 < project.spent_micros + project.reserved_micros:
        raise HTTPException(409, "Budget cannot be lower than existing charges and reservations")
    project.budget_micros = int(body.limit_usd * 1e6)
    db.commit()
    return {
        "limit_usd": project.budget_micros / 1e6 if settings.report_spending_limit_enabled else None
    }


@router.post("/{project_id}/reviewed")
def reviewed(
    project_id: str,
    body: RevisionCommand,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    state = deepcopy(project.state)
    state["user_review"] = {
        "at": datetime.now(UTC).isoformat(),
        "reviewed_revision": project.revision,
    }
    domain.save_revision(db, project, state)
    db.commit()
    return {"revision": project.revision}


class UndoCommand(RevisionCommand):
    restore_revision: int = Field(ge=1)


@router.post("/{project_id}/restore")
def restore(
    project_id: str,
    body: UndoCommand,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    row = db.scalar(
        select(ReportRevision).where(
            ReportRevision.project_id == project.id,
            ReportRevision.revision == body.restore_revision,
        )
    )
    if not row:
        raise HTTPException(404, "Revision not found")
    autonomy.stop(db, project, "superseded")
    state = deepcopy(row.snapshot)
    state.pop("user_review", None)
    domain.save_revision(db, project, state)
    db.commit()
    return {"revision": project.revision}


@router.post("/{project_id}/template", status_code=202)
async def template_upload(
    project_id: str,
    revision: int = Query(ge=1),
    file: UploadFile = File(...),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    import hashlib

    from app.reporting.ingestion import check_queue, read_pdf
    from app.reporting.models import ReportFile
    from app.reporting.storage import storage

    content = await read_pdf(file)
    project = mutation(db, actor, project_id, revision)
    digest = hashlib.sha256(content).hexdigest()
    key = "template-" + digest[:50]
    existing = db.scalar(
        select(ReportJob).where(
            ReportJob.project_id == project.id, ReportJob.idempotency_key == key
        )
    )
    if existing:
        return jobs.job_out(existing)
    check_queue(db, domain.owner_key(actor))
    storage_key, digest = storage.put(content)
    try:
        stored = ReportFile(
            project_id=project.id,
            kind="template",
            storage_key=storage_key,
            content_hash=digest,
            size=len(content),
            metadata_json={"version": digest, "purpose": "structure_only"},
        )
        db.add(stored)
        db.flush()
        state = deepcopy(project.state)
        state["template_source"] = {"file_id": stored.id, "status": "queued", "version": digest}
        domain.invalidate(state, "outline")
        domain.save_revision(db, project, state)
        job = ReportJob(
            project_id=project.id,
            owner=domain.owner_key(actor),
            kind="template_ingest",
            idempotency_key=key,
            base_revision=project.revision,
            payload={"file_id": stored.id},
        )
        db.add(job)
        db.commit()
        return jobs.job_out(job)
    except Exception:
        db.rollback()
        storage.delete(storage_key)
        raise


@router.get("/{project_id}/runs/{run_id}/metrics")
def run_metrics(
    project_id: str, run_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)
):
    project = domain.project_for(db, actor, project_id)
    run = db.get(ReportRun, run_id)
    if not run or run.project_id != project.id:
        raise HTTPException(404, "Request not found")
    from app.reporting.metrics import for_run

    return for_run(db, run)
