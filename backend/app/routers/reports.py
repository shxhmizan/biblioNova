from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session
from langchain_openai import ChatOpenAI
from pydantic import BaseModel
from app.db import get_db
from app.models import Report
from app.schemas import ReportDraftResponse, ReportDraftUpdateRequest, ReportExportResponse, ReportRewriteRequest, ReportRewriteResponse
from app.services.reports import SECTION_ORDER, _by_agent, prepare_draft, render_pdf
from app.models import AnalysisSession
from app.config import settings

router = APIRouter(prefix="/sessions/{session_id}/report", tags=["reports"])

def _out(r: Report) -> dict:
    return {"id": r.id, "session_id": r.session_id, "title": r.title or "Research report", "author": r.author or "", "content": r.content or {}, "included_sections": r.included_sections or [], "available_sections": SECTION_ORDER, "revision": r.revision, "created_at": r.created_at, "updated_at": r.updated_at}

@router.post("/draft", response_model=ReportDraftResponse)
def prepare(session_id: str, db: Session = Depends(get_db)):
    try:
        report = prepare_draft(db, session_id); db.commit(); db.refresh(report); return _out(report)
    except ValueError as exc: raise HTTPException(409, str(exc)) from exc

@router.get("/draft", response_model=ReportDraftResponse)
def get_draft(session_id: str, db: Session = Depends(get_db)):
    report = db.query(Report).filter_by(session_id=session_id).first()
    if not report or not report.content: raise HTTPException(404, "Report draft not prepared")
    return _out(report)

@router.put("/draft", response_model=ReportDraftResponse)
def save_draft(session_id: str, body: ReportDraftUpdateRequest, db: Session = Depends(get_db)):
    report = db.query(Report).filter_by(session_id=session_id).first()
    if not report or not report.content: raise HTTPException(404, "Report draft not prepared")
    if report.revision != body.revision: raise HTTPException(409, {"message": "This draft changed in another tab. Reload before saving.", "current_revision": report.revision})
    unknown = (set(body.included_sections) | set(body.content)) - set(SECTION_ORDER)
    if unknown: raise HTTPException(422, f"Unknown report sections: {sorted(unknown)}")
    report.title, report.author, report.content, report.included_sections = body.title, body.author, body.content, body.included_sections
    report.revision += 1; db.commit(); db.refresh(report); return _out(report)

class _Rewrite(BaseModel):
    suggestion: str
    supporting_record_ids: list[str] = []

@router.post("/rewrite", response_model=ReportRewriteResponse)
async def rewrite(session_id: str, body: ReportRewriteRequest, db: Session = Depends(get_db)):
    report = db.query(Report).filter_by(session_id=session_id).first(); session = db.get(AnalysisSession, session_id)
    if not report or not session or body.section not in (report.content or {}): raise HTTPException(404, "Draft section not found")
    if not settings.openrouter_api_key: raise HTTPException(503, "Writing assistance is unavailable; manual editing remains available.")
    record_ids = {str(r.get("id") or r.get("key")) for r in session.parsed_records or []}
    prompt = f"Rewrite only this selected draft section. Preserve supported facts, add no claims or references. Return suggestion and supporting_record_ids JSON. Goal: {session.goal}. Section: {body.text}. Stored evidence: {_by_agent(db, session_id)}"
    try:
        output = await ChatOpenAI(model=settings.openrouter_model, api_key=settings.openrouter_api_key, base_url=settings.openrouter_base_url, temperature=.2).with_structured_output(_Rewrite, method="json_schema").ainvoke(prompt)
    except Exception as exc: raise HTTPException(502, "Writing assistance failed; your draft was not changed.") from exc
    if set(output.supporting_record_ids) - record_ids: raise HTTPException(422, "Suggestion cited unknown supporting records")
    return {"section": body.section, "suggestion": output.suggestion}

@router.post("/export", response_model=ReportExportResponse)
def export(session_id: str, revision: int, db: Session = Depends(get_db)):
    report = db.query(Report).filter_by(session_id=session_id).first()
    if not report or not report.content: raise HTTPException(404, "Report draft not prepared")
    if report.revision != revision: raise HTTPException(409, {"message": "Save or reload the current revision before exporting.", "current_revision": report.revision})
    if report.pdf_revision != report.revision:
        try: report.pdf_bytes, report.page_count = render_pdf(report); report.pdf_revision = report.revision; db.commit()
        except Exception as exc: db.rollback(); raise HTTPException(500, "PDF rendering failed; the saved draft is still available.") from exc
    return {"revision": report.pdf_revision, "page_count": report.page_count, "url": f"/sessions/{session_id}/report/pdf?revision={report.pdf_revision}"}

@router.get("/pdf")
def download(session_id: str, revision: int, db: Session = Depends(get_db)):
    report = db.query(Report).filter_by(session_id=session_id).first()
    if not report or report.pdf_revision != revision or not report.pdf_bytes: raise HTTPException(404, "PDF for this revision was not generated")
    return Response(report.pdf_bytes, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{session_id}-report-r{revision}.pdf"'})
