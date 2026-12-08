from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session as DBSession

from app.auth import Actor, get_actor
from app.billing import features_for, reserve
from app.db import get_db
from app.models import AnalysisSession
from app.schemas import AnalyzeTriggerResponse

router = APIRouter(prefix="/sessions", tags=["analysis"])


@router.post("/{session_id}/analyze", response_model=AnalyzeTriggerResponse)
def trigger_analysis(
    session_id: str,
    background_tasks: BackgroundTasks,
    db: DBSession = Depends(get_db),
    actor: Actor = Depends(get_actor),
) -> dict:
    # Deferred: this drags in the whole agent graph (LangGraph, LangChain,
    # sentence-transformers, torch) — several seconds of import time. Doing
    # that at module load would happen on every server boot; on a CPU-
    # throttled host it was slow enough to blow past Render's port-bind
    # timeout before uvicorn ever got to listen. Paid once, on first request.
    from app.services.analysis_runner import run_analysis

    session = db.scalar(
        select(AnalysisSession)
        .where(AnalysisSession.id == session_id)
        .execution_options(populate_existing=True)
        .with_for_update()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.status == "running":
        raise HTTPException(status_code=409, detail="Analysis already running for this session")
    if not session.goal.strip():
        raise HTTPException(status_code=400, detail="Enter a research goal before running analysis")
    if not session.parsed_records:
        raise HTTPException(status_code=400, detail="Add a valid dataset before running analysis")

    reserve(db, actor, "analyses", paper_count=len(session.parsed_records))
    session.analysis_features = features_for(db, actor)
    session.status = "running"
    db.commit()

    background_tasks.add_task(run_analysis, session_id)
    return {"id": session_id, "status": "running"}
