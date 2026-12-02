"""Ordinary bounded upload admission; document content never grants tool authority."""

from fastapi import HTTPException
from sqlalchemy import func, select

from app.config import settings
from app.reporting.models import ReportJob


async def read_pdf(file):
    if file.content_type != "application/pdf":
        raise HTTPException(415, "Upload a PDF")
    content = await file.read(settings.report_max_upload_bytes + 1)
    if len(content) > settings.report_max_upload_bytes:
        raise HTTPException(413, "PDF size limit exceeded")
    if not content.startswith(b"%PDF-"):
        raise HTTPException(415, "Invalid PDF signature")
    return content


def check_queue(db, owner):
    for key, limit in ((owner, 12), (None, 200)):
        stmt = (
            select(func.count())
            .select_from(ReportJob)
            .where(ReportJob.status.in_(["queued", "running", "retry_wait"]))
        )
        if key:
            stmt = stmt.where(ReportJob.owner == key)
        if db.scalar(stmt) >= limit:
            raise HTTPException(429, "Report queue is full; try later")
