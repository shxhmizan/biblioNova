"""Ownership checks precede every project, job, evidence and file operation."""

import hashlib
from copy import deepcopy
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.auth import Actor, get_actor
from app.config import settings
from app.db import get_db
from app.models import AnalysisResult, AnalysisSession, Report
from app.reporting import dag, domain, jobs
from app.reporting.models import (
    ReportFile,
    ReportJob,
    ReportPaper,
    ReportPassage,
    ReportProject,
    ReportRevision,
)
from app.reporting.schemas import (
    Approval,
    CreateProject,
    EditProject,
    Enqueue,
    PaperDecision,
    SectionEdit,
    SuggestionDecision,
)
from app.reporting.storage import storage

router = APIRouter(prefix="/report-projects", tags=["report-generation"])


def output(project):
    return {
        "id": project.id,
        "analysis_id": project.analysis_id,
        "revision": project.revision,
        "state": project.state,
        "updated_at": project.updated_at,
        "budget": {
            "limit_usd": project.budget_micros / 1e6
            if settings.report_spending_limit_enabled
            else None,
            "spent_usd": project.spent_micros / 1e6,
            "reserved_usd": project.reserved_micros / 1e6,
        },
    }


def mutation(db, actor, project_id, revision=None):
    jobs.scheduler(db)
    project = domain.project_for(db, actor, project_id, lock=True)
    if revision is not None:
        domain.check_revision(project, revision)
    return project


def paper_for(db, project, paper_id):
    paper = db.get(ReportPaper, paper_id)
    if not paper or paper.project_id != project.id:
        raise HTTPException(404, "Paper not found")
    return paper


@router.get("/analyses")
def analyses(
    offset: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=100),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    domain.owner_key(actor)
    scope = []
    if actor.user_id:
        scope.append(AnalysisSession.user_id == actor.user_id)
    if actor.guest_hash:
        scope.append(
            (AnalysisSession.user_id.is_(None))
            & (AnalysisSession.guest_token_hash == actor.guest_hash)
        )
    rows = db.scalars(
        select(AnalysisSession)
        .where(or_(*scope), AnalysisSession.status == "completed")
        .order_by(AnalysisSession.updated_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    items = []
    for row in rows:
        recs = db.scalar(
            select(AnalysisResult).where(
                AnalysisResult.session_id == row.id, AnalysisResult.agent_name == "research_advisor"
            )
        )
        items.append(
            {
                "id": row.id,
                "name": row.name,
                "recommendations": (recs.result_json if recs else {}).get("recommendations", []),
            }
        )
    return {"items": items, "offset": offset}


@router.get("/analysis-drafts")
def analysis_report_drafts(
    offset: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=100),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    domain.owner_key(actor)
    scope = []
    if actor.user_id:
        scope.append(AnalysisSession.user_id == actor.user_id)
    if actor.guest_hash:
        scope.append(
            (AnalysisSession.user_id.is_(None))
            & (AnalysisSession.guest_token_hash == actor.guest_hash)
        )
    rows = db.execute(
        select(
            Report.session_id,
            Report.title,
            Report.revision,
            Report.updated_at,
            AnalysisSession.name,
        )
        .join(AnalysisSession, Report.session_id == AnalysisSession.id)
        .where(or_(*scope), Report.content.is_not(None))
        .order_by(Report.updated_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [
            {
                "analysis_id": row.session_id,
                "title": row.title or row.name,
                "revision": row.revision,
                "updated_at": row.updated_at,
            }
            for row in rows
        ],
        "offset": offset,
    }


@router.get("")
def list_projects(
    offset: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=100),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(ReportProject)
        .where(ReportProject.owner.in_(domain.owner_keys(actor)))
        .order_by(ReportProject.updated_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [
            {k: v for k, v in output(p).items() if k != "state"}
            | {"title": p.state["brief"]["working_title"], "stage": p.state["stage"]}
            for p in rows
        ],
        "offset": offset,
    }


@router.post("", status_code=201)
def create(body: CreateProject, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    from app.billing import reserve

    jobs.scheduler(db)
    if (
        len(
            db.scalars(
                select(ReportProject.id)
                .where(ReportProject.owner.in_(domain.owner_keys(actor)))
                .limit(101)
            ).all()
        )
        >= 100
    ):
        raise HTTPException(429, "Project limit reached; delete an unused report project")
    p = domain.create_project(db, actor, body)
    reserve(db, actor, "reports")
    # Preserve the original publication figure data in the revision snapshot.
    result = db.scalar(
        select(AnalysisResult).where(
            AnalysisResult.session_id == p.analysis_id,
            AnalysisResult.agent_name == "bibliometric_analyst",
        )
    )
    state = deepcopy(p.state)
    state["analysis_id"] = p.analysis_id
    analysis = db.get(AnalysisSession, p.analysis_id)
    source_results = {
        r.agent_name: r.result_json
        for r in db.scalars(
            select(AnalysisResult).where(AnalysisResult.session_id == p.analysis_id)
        )
    }
    state["analysis_corpus_hash"] = domain.corpus_digest(analysis.parsed_records)
    state["analysis_numbers"] = domain.numeric_evidence(
        {"stats": analysis.corpus_stats, "results": source_results}
    )
    state["analysis_snapshot"] = {
        "id": analysis.id,
        "goal": analysis.goal,
        "corpus_stats": analysis.corpus_stats,
        "executive_summary": analysis.executive_summary,
        "results": jobs.bounded_analysis(source_results),
        "captured_at": datetime.now(UTC).isoformat(),
        "response_limits": "Long arrays and text are explicitly truncated.",
    }
    trend = (result.result_json if result else {}).get("publication_trend", {})
    if trend.get("years") and trend.get("publications_per_year"):
        state["analysis_figure"] = {k: trend[k] for k in ("years", "publications_per_year")}
    p.state = state
    db.flush()
    rev = db.scalar(
        select(ReportRevision).where(
            ReportRevision.project_id == p.id, ReportRevision.revision == 1
        )
    )
    rev.snapshot = deepcopy(state)
    db.commit()
    db.refresh(p)
    return output(p)


@router.get("/{project_id}")
def get(project_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    return output(domain.project_for(db, actor, project_id))


@router.put("/{project_id}")
def edit(
    project_id: str,
    body: EditProject,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    state = deepcopy(project.state)
    if body.brief is not None and body.brief.model_dump() != state["brief"]:
        domain.invalidate(
            state, "direction" if body.brief.direction != state["brief"]["direction"] else "brief"
        )
        state["brief"] = body.brief.model_dump()
    if body.outline is not None:
        outline = [s.model_dump() for s in body.outline]
        if len({s["id"] for s in outline}) != len(outline) or any(
            not s["id"].startswith(s["chapter"] + ".") for s in outline
        ):
            raise HTTPException(422, "Outline needs unique section IDs matching each chapter")
        if not {s["chapter"] for s in outline} <= {"1", "2", "3"}:
            raise HTTPException(422, "Select chapters from Chapters 1–3")
        from app.reporting.autonomy_schemas import validate_dependencies

        try:
            validate_dependencies(outline)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        if outline != state["outline"]:
            domain.invalidate(state, "outline")
            state["outline"] = outline
    domain.save_revision(db, project, state)
    dag.reconcile_edit(db, project)
    db.commit()
    db.refresh(project)
    return output(project)


@router.post("/{project_id}/approve")
def approve(
    project_id: str,
    body: Approval,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    domain.approve(db, project, body.stage)
    db.commit()
    db.refresh(project)
    return output(project)


@router.get("/{project_id}/corpus")
def corpus(
    project_id: str,
    query: str = Query("", max_length=300),
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=50),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = domain.project_for(db, actor, project_id)
    # The report owner was authorized at creation; ownership transfer of the source analysis
    # cannot grant another user access to a report or to its copied literature.
    analysis = domain.owned_analysis(db, actor, project.analysis_id)
    domain.check_corpus_version(project, analysis)
    rows = [
        r
        for r in analysis.parsed_records or []
        if query.casefold() in str(r.get("title", "")).casefold()
    ]
    return {
        "items": [
            {**r, "abstract": str(r.get("abstract") or "")[:3000]}
            for r in rows[offset : offset + limit]
        ],
        "total": len(rows),
        "offset": offset,
    }


class SelectCorpus(BaseModel):
    revision: int = Field(ge=1)
    record_id: str = Field(max_length=255)


@router.post("/{project_id}/papers")
def select_paper(
    project_id: str,
    body: SelectCorpus,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    analysis = domain.owned_analysis(db, actor, project.analysis_id)
    domain.check_corpus_version(project, analysis)
    record = next(
        (r for r in analysis.parsed_records or [] if str(r.get("id")) == body.record_id), None
    )
    if record is None:
        raise HTTPException(404, "Corpus record not found")
    if (
        len(db.scalars(select(ReportPaper.id).where(ReportPaper.project_id == project.id)).all())
        >= 100
    ):
        raise HTTPException(422, "Collection limit is 100 candidate papers")
    paper = domain.add_paper(
        db,
        project,
        record,
        {"source": "analysis_corpus", "analysis_id": analysis.id, "record_id": body.record_id},
    )
    paper.decision = "include"
    state = deepcopy(project.state)
    domain.invalidate(state, "papers")
    domain.save_revision(db, project, state)
    dag.reconcile_edit(db, project)
    db.commit()
    return domain.paper_out(paper)


@router.get("/{project_id}/papers")
def papers(project_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    project = domain.project_for(db, actor, project_id)
    return {
        "items": [
            domain.paper_out(p)
            for p in db.scalars(
                select(ReportPaper).where(ReportPaper.project_id == project.id).limit(100)
            )
        ]
    }


@router.put("/{project_id}/papers/{paper_id}")
def decide(
    project_id: str,
    paper_id: str,
    body: PaperDecision,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    paper = paper_for(db, project, paper_id)
    paper.decision, paper.reason = body.decision, body.reason
    state = deepcopy(project.state)
    domain.invalidate(state, "papers")
    domain.save_revision(db, project, state)
    dag.reconcile_edit(db, project)
    db.commit()
    return domain.paper_out(paper)


@router.post("/{project_id}/papers/{paper_id}/document")
async def upload(
    project_id: str,
    paper_id: str,
    revision: int,
    file: UploadFile = File(...),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, revision)
    paper = paper_for(db, project, paper_id)
    from app.reporting.ingestion import read_pdf

    content = await read_pdf(file)
    digest = hashlib.sha256(content).hexdigest()
    existing = db.scalar(
        select(ReportJob).where(
            ReportJob.project_id == project.id,
            ReportJob.idempotency_key
            == "pdf-" + hashlib.sha256((paper.id + digest).encode()).hexdigest()[:56],
        )
    )
    if existing:
        return jobs.job_out(existing)
    count = db.scalar(
        select(func.count())
        .select_from(ReportJob)
        .where(
            ReportJob.owner == domain.owner_key(actor),
            ReportJob.status.in_(["queued", "running", "retry_wait"]),
        )
    )
    if count >= 12:
        raise HTTPException(429, "Wait for pending jobs before uploading")
    global_pending = db.scalar(
        select(func.count())
        .select_from(ReportJob)
        .where(ReportJob.status.in_(["queued", "running", "retry_wait"]))
    )
    if global_pending >= 200:
        raise HTTPException(429, "Report queue is full; retry the upload later")
    key, digest = storage.put(content)
    doc = ReportFile(
        project_id=project.id,
        kind="document",
        storage_key=key,
        content_hash=digest,
        size=len(content),
        metadata_json={"version": digest, "paper_id": paper.id},
    )
    try:
        db.add(doc)
        db.flush()
        paper.document_id = doc.id
        paper.evidence_level = (
            "abstract_only" if paper.metadata_json.get("abstract") else "metadata_only"
        )
        paper.extraction_status = "queued"
        paper.extraction_error = None
        state = deepcopy(project.state)
        domain.invalidate(state, "evidence")
        domain.save_revision(db, project, state)
        job = ReportJob(
            project_id=project.id,
            owner=domain.owner_key(actor),
            kind="ingest",
            idempotency_key=f"pdf-{paper.id}-{digest[:16]}",
            base_revision=project.revision,
            payload={"paper_id": paper.id, "file_id": doc.id},
        )
        # 36+4+16 exceeds legacy idempotency key width; use a stable hash instead.
        job.idempotency_key = "pdf-" + hashlib.sha256((paper.id + digest).encode()).hexdigest()[:56]
        db.add(job)
        db.commit()
        db.refresh(job)
    except Exception:
        db.rollback()
        storage.delete(key)
        raise
    return jobs.job_out(job)


@router.get("/{project_id}/evidence")
def evidence(
    project_id: str,
    query: str = Query("", max_length=300),
    paper_id: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(15, ge=1, le=30),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = domain.project_for(db, actor, project_id)
    stmt = (
        select(ReportPassage)
        .join(ReportPaper, ReportPassage.paper_id == ReportPaper.id)
        .where(ReportPassage.project_id == project.id, ReportPaper.decision == "include")
    )
    if paper_id:
        stmt = stmt.where(ReportPassage.paper_id == paper_id)
    if query:
        stmt = stmt.where(
            ReportPassage.text.ilike("%" + query.replace("%", "").replace("_", "") + "%")
        )
    rows = db.scalars(stmt.order_by(ReportPassage.id).offset(offset).limit(limit)).all()
    return {
        "items": [
            {
                "id": p.id,
                "paper_id": p.paper_id,
                "page_index": p.page_index,
                "section": p.section,
                "text": p.text,
                "document_hash": p.document_hash,
            }
            for p in rows
        ],
        "offset": offset,
    }


@router.get("/{project_id}/evidence/{passage_id}")
def passage(
    project_id: str,
    passage_id: str,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = domain.project_for(db, actor, project_id)
    p = db.get(ReportPassage, passage_id)
    if (
        not p
        or p.project_id != project.id
        or paper_for(db, project, p.paper_id).decision != "include"
    ):
        raise HTTPException(404, "Passage not found")
    return {
        "id": p.id,
        "paper_id": p.paper_id,
        "text": p.text,
        "page_index": p.page_index,
        "section": p.section,
        "document_hash": p.document_hash,
    }


@router.put("/{project_id}/sections/{section_id}")
def section(
    project_id: str,
    section_id: str,
    body: SectionEdit,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    state = deepcopy(project.state)
    if (
        "outline" not in state["approvals"] and state.get("mode") != "autonomous"
    ) or section_id not in {s["id"] for s in state["outline"]}:
        raise HTTPException(409, "Approve the outline before writing this section")
    content = body.content.model_dump()
    findings = domain.validate_content(
        content,
        domain.resolve_evidence(db, project, state),
        state["brief"],
        state.get("analysis_numbers", []),
    )
    if any(f["severity"] == "error" for f in findings):
        raise HTTPException(422, findings)
    state["sections"][section_id] = {
        "content": content,
        "needs_review": False,
        "origin": "user",
        "evidence_snapshot": state.get("approved_evidence", {}),
    }
    state["approvals"].pop("review", None)
    state.pop("user_review", None)
    state["stage"] = "review"
    state["findings"] = domain.validate_project(state, domain.resolve_evidence(db, project, state))
    domain.save_revision(db, project, state)
    dag.reconcile_edit(db, project)
    db.commit()
    db.refresh(project)
    return output(project)


@router.post("/{project_id}/suggestions")
def accept_suggestion(
    project_id: str,
    body: SuggestionDecision,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = mutation(db, actor, project_id, body.revision)
    job = db.get(ReportJob, body.job_id)
    if (
        not job
        or job.project_id != project.id
        or job.status != "completed"
        or job.kind not in ("section", "notes")
    ):
        raise HTTPException(404, "Suggestion not found")
    if job.result.get("decision"):
        raise HTTPException(409, "Suggestion was already reviewed")
    if body.accept:
        if project.revision != job.base_revision:
            raise HTTPException(
                409, "Project changed since generation. Regenerate against the current revision."
            )
        state = deepcopy(project.state)
        if job.kind == "section":
            section_id = job.payload["section_id"]
            if not section_id.startswith(("1.", "2.", "3.")):
                raise HTTPException(422, "Select a section in Chapters 1–3")
            state["sections"][section_id] = {
                "content": job.result["suggestion"],
                "needs_review": False,
                "origin": "accepted_suggestion",
                "job_id": job.id,
                "evidence_snapshot": [p["id"] for p in job.result["context"].get("passages", [])],
            }
            state["approvals"].pop("review", None)
            state["stage"] = "review"
        else:
            paper = paper_for(db, project, job.payload["paper_id"])
            paper.notes = job.result["suggestion"]
            domain.invalidate(state, "evidence")
        state["findings"] = domain.validate_project(
            state, domain.resolve_evidence(db, project, state)
        )
        domain.save_revision(db, project, state)
    job.result = job.result | {"decision": "accepted" if body.accept else "rejected"}
    db.commit()
    db.refresh(project)
    return output(project)


@router.post("/{project_id}/validate")
def validate(project_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    project = domain.project_for(db, actor, project_id)
    return {
        "revision": project.revision,
        "findings": domain.validate_project(project.state, domain.resolve_evidence(db, project)),
    }


@router.post("/{project_id}/jobs", status_code=202)
async def enqueue(
    project_id: str, body: Enqueue, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)
):
    project = domain.project_for(db, actor, project_id)
    existing = db.scalar(
        select(ReportJob).where(
            ReportJob.project_id == project.id, ReportJob.idempotency_key == body.idempotency_key
        )
    )
    if existing:
        return jobs.job_out(existing)
    info = await jobs.preflight(body.kind, body.consent)
    db.rollback()
    project = mutation(db, actor, project_id)
    job = await jobs.enqueue(db, project, body, info, domain.owner_key(actor))
    db.commit()
    db.refresh(job)
    return jobs.job_out(job)


@router.get("/{project_id}/jobs")
def list_jobs(
    project_id: str,
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=50),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    project = domain.project_for(db, actor, project_id)
    return {
        "items": [
            jobs.job_out(j)
            for j in db.scalars(
                select(ReportJob)
                .where(ReportJob.project_id == project.id)
                .order_by(ReportJob.created_at.desc())
                .offset(offset)
                .limit(limit)
            )
        ]
    }


@router.post("/{project_id}/jobs/{job_id}/cancel")
def cancel(
    project_id: str, job_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)
):
    project = mutation(db, actor, project_id)
    job = db.get(ReportJob, job_id)
    if not job or job.project_id != project.id:
        raise HTTPException(404, "Job not found")
    if job.status in jobs.TERMINAL:
        return jobs.job_out(job)
    job.cancel_requested = 1
    if job.status in ("queued", "retry_wait"):
        job.status = "cancelled"
        jobs.settle(project, job)
        if job.kind == "ingest":
            paper = paper_for(db, project, job.payload["paper_id"])
            if paper.document_id == job.payload["file_id"]:
                paper.extraction_status = "cancelled"
                paper.extraction_error = (
                    "Extraction cancelled; metadata or abstract evidence remains available."
                )
    db.commit()
    db.refresh(job)
    return jobs.job_out(job)


@router.get("/{project_id}/files/{file_id}")
def download(
    project_id: str, file_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)
):
    project = domain.project_for(db, actor, project_id)
    file = db.get(ReportFile, file_id)
    if not file or file.project_id != project.id:
        raise HTTPException(404, "File not found")
    format = file.metadata_json.get("format", "pdf")
    mime = (
        "image/png"
        if format == "png"
        else "application/pdf"
        if format == "pdf"
        else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    try:
        content = storage.read(file.storage_key)
    except FileNotFoundError as exc:
        raise HTTPException(
            404, "Stored file is unavailable; regenerate the export or upload again"
        ) from exc
    return Response(
        content,
        media_type=mime,
        headers={
            "Content-Disposition": (
                f'attachment; filename="report-{file.id}-r'
                f'{file.metadata_json.get("revision", 0)}.{format}"'
            ),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/{project_id}")
def remove(project_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    project = mutation(db, actor, project_id)
    if db.scalar(
        select(ReportJob.id).where(
            ReportJob.project_id == project.id, ReportJob.status == "running"
        )
    ):
        raise HTTPException(409, "Cancel active jobs and wait for them to stop before deleting")
    files = db.scalars(select(ReportFile).where(ReportFile.project_id == project.id)).all()
    # File deletion is idempotent; retain rows until storage deletion succeeds.
    for file in files:
        storage.delete(file.storage_key)
    from app.reporting.models import ReportMessage, ReportQuestion, ReportRun

    for model in [
        ReportMessage,
        ReportQuestion,
        ReportRun,
        ReportPassage,
        ReportPaper,
        ReportFile,
        ReportJob,
        ReportRevision,
    ]:
        db.execute(delete(model).where(model.project_id == project.id))
    db.delete(project)
    db.commit()
    return {"deleted": True}


@router.post("/{project_id}/jobs/{job_id}/retry", status_code=202)
async def retry(
    project_id: str,
    job_id: str,
    consent: bool = False,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    from uuid import uuid4

    project = domain.project_for(db, actor, project_id)
    old = db.get(ReportJob, job_id)
    if not old or old.project_id != project.id:
        raise HTTPException(404, "Job not found")
    if old.status not in ("failed", "cancelled", "stale", "billing_uncertain"):
        raise HTTPException(409, "Only a stopped job can be retried")
    if old.kind == "autonomy":
        raise HTTPException(409, "Resume the conversation request to continue autonomous work")
    info = await jobs.preflight(old.kind, consent)
    db.rollback()
    project = mutation(db, actor, project_id)
    db.refresh(old)
    if old.status not in ("failed", "cancelled", "stale", "billing_uncertain"):
        raise HTTPException(409, "The job changed while preparing the retry")
    if old.kind == "template_ingest":
        if old.attempts >= 3:
            raise HTTPException(
                409, "Template extraction retry limit reached; upload a corrected PDF"
            )
        if project.state.get("template_source", {}).get("file_id") != old.payload["file_id"]:
            raise HTTPException(409, "A newer example exists; retry its job instead")
        state = deepcopy(project.state)
        state["template_source"] = state["template_source"] | {"status": "queued", "error": None}
        domain.save_revision(db, project, state)
        old.owner = domain.owner_key(actor)
        old.cancel_requested = 0
        old.status = "queued"
        old.error = None
        old.base_revision = project.revision
        old.available_at = datetime.now(UTC)
        db.commit()
        return jobs.job_out(old)
    if old.kind == "ingest":
        if old.attempts >= 3:
            raise HTTPException(409, "Ingestion retry limit reached; upload a corrected PDF")
        paper = paper_for(db, project, old.payload["paper_id"])
        if paper.document_id != old.payload["file_id"]:
            raise HTTPException(409, "A newer PDF version exists; retry its job instead")
        old.owner = domain.owner_key(actor)
        old.cancel_requested = 0
        old.status = "queued"
        old.error = None
        old.base_revision = project.revision
        old.available_at = datetime.now(UTC)
        paper.extraction_status = "queued"
        db.commit()
        db.refresh(old)
        return jobs.job_out(old)
    fields = {k: v for k, v in old.payload.items() if k in Enqueue.model_fields}
    fields.update(revision=project.revision, consent=consent, idempotency_key=uuid4().hex)
    new = await jobs.enqueue(
        db, project, Enqueue.model_validate(fields), info, domain.owner_key(actor)
    )
    db.commit()
    db.refresh(new)
    return jobs.job_out(new)
