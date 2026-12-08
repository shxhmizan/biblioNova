"""Public, opt-in workflows with authenticated publishing and owner-only removal."""

from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, defer

from app.auth import Actor, get_actor
from app.db import get_db
from app.models import AnalysisSession, HubPost
from app.services.reports import _by_agent, render_analysis_overview

router = APIRouter(prefix="/bibliohub", tags=["bibliohub"])


def public_post(post: HubPost, actor: Actor) -> dict:
    return {
        "id": post.id,
        "title": post.title,
        "summary": post.summary,
        "workflow": post.workflow,
        "created_at": post.created_at,
        "is_owner": bool(actor.user_id and post.user_id == actor.user_id),
        "filename": post.filename,
        "file_type": post.file_type,
    }


@router.get("")
def list_posts(
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=50),
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    posts = db.scalars(
        select(HubPost)
        .options(defer(HubPost.file_content))
        .order_by(HubPost.created_at.desc(), HubPost.id)
        .offset(offset)
        .limit(limit + 1)
    ).all()
    return {"items": [public_post(p, actor) for p in posts[:limit]], "has_more": len(posts) > limit}


@router.delete("/{post_id}", status_code=204)
def remove(post_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if not actor.user_id:
        raise HTTPException(401, "Sign in to remove a workflow")
    post = db.get(HubPost, post_id)
    if post is None or post.user_id != actor.user_id:
        raise HTTPException(404, "Workflow not found")
    db.delete(post)
    db.commit()
    return Response(status_code=204)


class PublishSession(BaseModel):
    consent: Literal[True]


def session_snapshot(session_id: str, actor: Actor, db: Session) -> tuple[AnalysisSession, bytes]:
    if not actor.user_id:
        raise HTTPException(401, "Sign in to share a past analysis")
    session = db.get(AnalysisSession, session_id)
    if session is None or session.user_id != actor.user_id:
        raise HTTPException(404, "Session not found")
    if session.status != "completed":
        raise HTTPException(409, "Only completed analyses can be shared")
    content, _ = render_analysis_overview(session, _by_agent(db, session_id))
    if len(content) > 8 * 1024 * 1024:
        raise HTTPException(413, "This analysis snapshot exceeds the 8 MB sharing limit")
    return session, content


@router.get("/sessions/{session_id}/preview")
def preview_session(
    session_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)
):
    _, content = session_snapshot(session_id, actor, db)
    return Response(
        content, media_type="application/pdf", headers={"Cache-Control": "private, no-store"}
    )


@router.post("/sessions/{session_id}", status_code=201)
def share_session(
    session_id: str,
    body: PublishSession,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
):
    session, content = session_snapshot(session_id, actor, db)
    post = HubPost(
        user_id=actor.user_id,
        title=session.name[:200],
        summary=session.goal[:1000] or "Bibliometric analysis shared from a past session.",
        workflow="Open the PDF to read this saved analysis snapshot.",
        filename="bibliometric-analysis.pdf",
        file_type="application/pdf",
        file_content=content,
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    return public_post(post, actor)


@router.get("/{post_id}/file")
def analysis_file(post_id: str, db: Session = Depends(get_db)):
    post = db.get(HubPost, post_id)
    if post is None or post.file_content is None:
        raise HTTPException(404, "Analysis file not found")
    filename = quote(post.filename or "analysis", safe="")
    return Response(
        post.file_content,
        media_type=post.file_type,
        headers={
            "Content-Disposition": f"inline; filename*=UTF-8''{filename}",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; base-uri 'none'; form-action 'none'",
        },
    )
