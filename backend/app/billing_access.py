"""Feature gates for generation entry points; saved work stays readable."""

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.auth import Actor, get_actor
from app.billing import require_feature
from app.db import get_db


def report_generation_access(
    request: Request, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)
):
    if request.url.path.rstrip("/") == "/report-projects":
        return  # Creation validates analysis ownership before reserving paid project usage.
    if request.method == "POST" and not request.url.path.endswith(("/stop", "/cancel")):
        project_id = request.path_params.get("project_id")
        if project_id:
            from app.reporting.domain import project_for

            project_for(db, actor, project_id)
        require_feature(db, actor, "reports")


def chat_access(request: Request, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if request.method == "POST":
        require_feature(db, actor, "chat")


def report_export_access(actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require_feature(db, actor, "reports")
