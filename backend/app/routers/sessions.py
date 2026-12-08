from pathlib import Path

from fastapi import APIRouter, Depends, Form, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.billing_access import report_export_access
from app.auth import Actor, get_actor
from app.models import AgentEvent, AnalysisResult, AnalysisSession, Report
from app.schemas import (
    AgentEventResponse,
    AnalysisResultResponse,
    SessionCreateResponse,
    SessionDetailResponse,
    SessionListItemResponse,
    SessionRenameRequest,
    SessionDraftResponse,
    SessionDraftUpdate,
)
from app.services.mcp_tools import parse_and_extract

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _editable_draft(session_id: str, db: DBSession) -> AnalysisSession:
    session = db.get(AnalysisSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.status not in {"uploaded", "awaiting_selection"}:
        raise HTTPException(status_code=409, detail="Only draft sessions can be edited")
    return session


@router.get("/{session_id}/draft", response_model=SessionDraftResponse)
def get_session_draft(session_id: str, db: DBSession = Depends(get_db)) -> AnalysisSession:
    return _editable_draft(session_id, db)


@router.patch("/{session_id}/draft", response_model=SessionDraftResponse)
async def update_session_draft(
    session_id: str, body: SessionDraftUpdate, db: DBSession = Depends(get_db)
) -> AnalysisSession:
    session = _editable_draft(session_id, db)
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Enter a session name")
    parsed = None
    if body.raw_bib.strip():
        parsed = await parse_and_extract(body.raw_bib)
        if not parsed["records"]:
            raise HTTPException(status_code=400, detail="No valid BibTeX records found; your draft was not changed")
    elif session.raw_bib.strip():
        raise HTTPException(status_code=400, detail="The dataset cannot be empty; replace it with a valid BibTeX file")
    values = {"name": body.name.strip(), "goal": body.goal.strip(), "filename": body.filename}
    if parsed:
        values.update(raw_bib=body.raw_bib, parsed_records=parsed["records"], corpus_stats=parsed["corpus_stats"], status="uploaded")
    changed = db.query(AnalysisSession).filter(
        AnalysisSession.id == session_id,
        AnalysisSession.status.in_(["uploaded", "awaiting_selection"]),
        AnalysisSession.updated_at == body.updated_at,
    ).update(values, synchronize_session=False)
    if not changed:
        db.rollback()
        raise HTTPException(status_code=409, detail="This draft changed or started running. Reload it before saving again.")
    db.commit()
    db.refresh(session)
    return session


@router.post("", response_model=SessionCreateResponse, status_code=201)
async def create_session(
    file: UploadFile,
    goal: str = Form(default="", max_length=2000),
    db: DBSession = Depends(get_db),
    actor: Actor = Depends(get_actor),
) -> AnalysisSession:
    owner = actor.session_owner()
    if not file.filename or not file.filename.lower().endswith(".bib"):
        raise HTTPException(status_code=400, detail="Only .bib files are accepted")

    raw_bytes = await file.read()
    try:
        raw_bib = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="File is not valid UTF-8 text") from exc

    parsed = await parse_and_extract(raw_bib)
    if not parsed["records"]:
        raise HTTPException(status_code=400, detail="No valid BibTeX records found")

    session = AnalysisSession(
        **owner,
        name=Path(file.filename).stem,
        filename=file.filename,
        goal=goal,
        status="uploaded",
        raw_bib=raw_bib,
        corpus_stats=parsed["corpus_stats"],
        parsed_records=parsed["records"],
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


@router.get("", response_model=list[SessionListItemResponse])
def list_sessions(
    db: DBSession = Depends(get_db), actor: Actor = Depends(get_actor)
) -> list[AnalysisSession]:
    if not actor.user_id:
        return []
    return (db.query(AnalysisSession).filter_by(user_id=actor.user_id)
            .order_by(AnalysisSession.created_at.desc()).all())


@router.post("/{session_id}/save", response_model=SessionDetailResponse)
def save_session(
    session_id: str, db: DBSession = Depends(get_db), actor: Actor = Depends(get_actor)
) -> AnalysisSession:
    if not actor.user_id:
        raise HTTPException(401, "Sign in to save your session")
    session = db.get(AnalysisSession, session_id)
    if session.user_id == actor.user_id:
        return session
    changed = db.query(AnalysisSession).filter_by(
        id=session_id, user_id=None, guest_token_hash=actor.guest_hash
    ).update({"user_id": actor.user_id, "guest_token_hash": None}, synchronize_session=False)
    if not changed:
        db.rollback()
        raise HTTPException(404, "Session not found")
    # Transfer only report projects backed by the same verified guest proof.
    from app.reporting.models import ReportJob, ReportProject
    if actor.guest_hash:
        old_owner, new_owner = "guest:" + actor.guest_hash, "user:" + actor.user_id
        project_ids = [r.id for r in db.query(ReportProject).filter_by(
            analysis_id=session_id, owner=old_owner).with_for_update()]
        if project_ids:
            db.query(ReportProject).filter(ReportProject.id.in_(project_ids)).update(
                {"owner": new_owner}, synchronize_session=False)
            db.query(ReportJob).filter(ReportJob.project_id.in_(project_ids)).update(
                {"owner": new_owner}, synchronize_session=False)
    db.commit()
    db.refresh(session)
    return session


@router.get("/{session_id}", response_model=SessionDetailResponse)
def get_session(session_id: str, db: DBSession = Depends(get_db)) -> AnalysisSession:
    session = db.get(AnalysisSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return session


@router.patch("/{session_id}", response_model=SessionDetailResponse)
def rename_session(
    session_id: str, body: SessionRenameRequest, db: DBSession = Depends(get_db)
) -> AnalysisSession:
    session = db.get(AnalysisSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    session.name = body.name
    db.commit()
    db.refresh(session)
    return session


@router.delete("/{session_id}", status_code=204)
def delete_session(session_id: str, db: DBSession = Depends(get_db)) -> None:
    session = db.get(AnalysisSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    from app.reporting.models import ReportProject
    if db.query(ReportProject).filter_by(analysis_id=session_id).first():
        raise HTTPException(409, "Delete linked proposal projects before deleting this analysis")
    db.delete(session)
    db.commit()


@router.get("/{session_id}/events", response_model=list[AgentEventResponse])
def get_session_events(session_id: str, db: DBSession = Depends(get_db)) -> list[AgentEvent]:
    session = db.get(AnalysisSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return (
        db.query(AgentEvent)
        .filter(AgentEvent.session_id == session_id)
        .order_by(AgentEvent.created_at)
        .all()
    )


@router.get("/{session_id}/results", response_model=list[AnalysisResultResponse])
def get_session_results(session_id: str, db: DBSession = Depends(get_db)) -> list[dict]:
    session = db.get(AnalysisSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    rows = db.query(AnalysisResult).filter(AnalysisResult.session_id == session_id).all()
    papers = {
        record["id"]: {key: record.get(key) or "" for key in ("id", "title", "doi", "url")}
        for record in session.parsed_records or [] if record.get("id")
    }
    output = []
    for row in rows:
        result = row.result_json
        if row.agent_name == "text_mining":
            # Enrich the response by original ID; never rewrite saved cluster results.
            result = {**result, "clusters": [
                {**cluster, "papers": [
                    papers.get(rid, {"id": rid, "title": "", "doi": "", "url": ""})
                    for rid in cluster.get("record_ids", [])
                ]} for cluster in result.get("clusters", [])
            ]}
        output.append({"agent_name": row.agent_name, "result_json": result, "created_at": row.created_at})
    return output


@router.get("/{session_id}/overview.pdf", dependencies=[Depends(report_export_access)])
def get_analysis_overview(session_id: str, db: DBSession = Depends(get_db)) -> Response:
    from app.services.reports import _by_agent, render_analysis_overview

    session = db.get(AnalysisSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.status != "completed":
        raise HTTPException(status_code=409, detail="Complete the analysis before downloading its overview")
    pdf, _ = render_analysis_overview(session, _by_agent(db, session_id))
    return Response(pdf, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="{session_id}-overview.pdf"',
        "Cache-Control": "private, no-store",
    })


@router.get("/{session_id}/report")
def get_session_report(session_id: str, db: DBSession = Depends(get_db)) -> Response:
    session = db.get(AnalysisSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    report = db.query(Report).filter(Report.session_id == session_id).first()
    if report is None:
        raise HTTPException(status_code=404, detail="Report not generated for this session yet")
    return Response(
        content=report.pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{session_id}-report.pdf"'},
    )
