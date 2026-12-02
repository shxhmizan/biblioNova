"""Reconnectable display previews. Losing a reader never cancels a durable worker."""

import asyncio
import json
import time
from datetime import UTC, datetime

from sqlalchemy import select

from app.reporting import domain
from app.reporting.models import ReportJob, ReportProject


def previews(factory, project_id, actor):
    with factory() as db:
        # Authorization and revision fencing are checked on every snapshot.
        rows = db.execute(
            select(ReportJob.id, ReportJob.payload["stream_preview"])
            .join(ReportProject, ReportProject.id == ReportJob.project_id)
            .where(
                ReportProject.id == project_id,
                ReportProject.owner.in_(domain.owner_keys(actor)),
                ReportJob.base_revision == ReportProject.revision,
                ReportJob.payload["stream_preview_lease"].as_string() == ReportJob.lease_token,
                ReportJob.status == "running",
                ReportJob.cancel_requested == 0,
                ReportJob.lease_until > datetime.now(UTC),
            )
        ).all()
        return [{"job_id": jid, **preview} for jid, preview in rows if isinstance(preview, dict)]


async def events(factory, project_id, actor, disconnected):
    previous, started = None, time.monotonic()
    while time.monotonic() - started < 60:
        if await disconnected():
            return
        items = await asyncio.to_thread(previews, factory, project_id, actor)
        value = json.dumps({"items": items}, ensure_ascii=False)
        if value != previous:
            yield f"data: {value}\n\n"
            previous = value
        else:
            yield ": keepalive\n\n"
        await asyncio.sleep(1)
