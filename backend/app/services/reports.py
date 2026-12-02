"""Draft preparation and reviewed PDF rendering; this never invokes the analysis graph."""
import io
from html import escape

from pypdf import PdfReader
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
from sqlalchemy.orm import Session

from app.models import AnalysisResult, AnalysisSession, Report

SECTION_ORDER = ["overview", "methods", "findings", "mapping", "gaps", "recommendations", "limitations", "references"]


def _by_agent(db: Session, session_id: str) -> dict[str, dict]:
    return {r.agent_name: r.result_json for r in db.query(AnalysisResult).filter_by(session_id=session_id)}


def build_draft(session: AnalysisSession, results: dict[str, dict]) -> tuple[dict[str, str], list[str]]:
    stats = session.corpus_stats or {}; bibliometric = results.get("bibliometric_analyst")
    mapping = results.get("science_mapping"); text = results.get("text_mining")
    insights = results.get("insights_reporting", {}); advisor = results.get("research_advisor", {})
    methods = ["BibTeX parsing and corpus statistics"]
    if bibliometric: methods.append("bibliometric trend, citation, and collaboration analysis")
    if mapping: methods.append("science mapping")
    if text: methods.append("semantic clustering over available record text")
    years = f"{stats.get('year_min')} to {stats.get('year_max')}" if stats.get("year_min") else "not available"
    mapping_text = "Science mapping was not performed for this analysis."
    if mapping:
        co = mapping.get("co_occurrence_analysis", {})
        mapping_text = f"Science mapping was executed. Keyword co-occurrence produced {len(co.get('nodes', []))} nodes and {co.get('clusters', 0)} clusters."
    if text: mapping_text += f" Semantic clustering was executed and produced {text.get('n_clusters', len(text.get('clusters', [])))} clusters."
    gaps = insights.get("gaps", [])
    gaps_text = "No candidate research gaps were stored." if not gaps else "\n".join(f"{i}. {g.get('title', 'Candidate gap')}: {g.get('evidence', '')} (candidate supported by the analyzed corpus; not full-text or exhaustive-field evidence)." for i, g in enumerate(gaps, 1))
    recs = advisor.get("recommendations", [])
    rec_text = "No future-study recommendations were stored." if not recs else "\n".join(f"{i}. {r.get('topic', '')}: {r.get('rationale', '')}. Proposed future-study method: {r.get('suggested_methodology', '')}." for i, r in enumerate(recs, 1))
    refs = []
    for record in session.parsed_records or []:
        if record.get("title"): refs.append(f"{record.get('author') or record.get('authors') or 'Unknown author'} ({record.get('year', 'n.d.')}). {record['title']}.")
    return {
        "overview": f"Research objective: {session.goal}",
        "methods": f"Dataset source: {session.filename}. Year coverage: {years}. Parsing: {stats.get('valid_count', 0)} valid records; {stats.get('skipped_count', 0)} skipped. Methods executed: {', '.join(methods)}. Methods proposed below are future-study suggestions, not executed by BiblioNova.",
        "findings": insights.get("executive_summary") or session.executive_summary or "No narrative synthesis was stored for this completed analysis.",
        "mapping": mapping_text, "gaps": gaps_text, "recommendations": rec_text,
        "limitations": "This report is bounded by uploaded metadata and analyses that ran. It does not establish full-text findings, causal claims, or exhaustive coverage of a research field.",
        "references": "\n".join(refs) or "No usable reference metadata was available in the uploaded records.",
    }, SECTION_ORDER


def prepare_draft(db: Session, session_id: str) -> Report:
    report = db.query(Report).filter_by(session_id=session_id).first()
    if report and report.content: return report
    session = db.get(AnalysisSession, session_id)
    if not session or session.status != "completed": raise ValueError("A completed analysis is required before preparing a report")
    content, included = build_draft(session, _by_agent(db, session_id))
    if not report:
        report = Report(session_id=session_id); db.add(report)
    report.title = session.name + " research report"; report.author = ""; report.content = content; report.included_sections = included; report.revision = 1
    return report


def render_pdf(report: Report) -> tuple[bytes, int]:
    styles = getSampleStyleSheet(); buffer = io.BytesIO()
    story = [Paragraph(escape(report.title or "Research report"), styles["Title"])]
    if report.author: story.append(Paragraph(escape(report.author), styles["BodyText"]))
    story.append(Spacer(1, .18 * inch))
    for key in report.included_sections or []:
        text = (report.content or {}).get(key, "")
        if text:
            story.append(Paragraph(escape(key.replace("_", " ").title()), styles["Heading1"]))
            for item in text.split("\n"):
                story.append(Paragraph(escape(item) or " ", styles["BodyText"])); story.append(Spacer(1, .06 * inch))
    SimpleDocTemplate(buffer, pagesize=LETTER, rightMargin=.7*inch, leftMargin=.7*inch, title=report.title or "Research report").build(story)
    pdf = buffer.getvalue(); return pdf, len(PdfReader(io.BytesIO(pdf)).pages)


def render_analysis_overview(session: AnalysisSession, results: dict[str, dict]) -> tuple[bytes, int]:
    """Render saved findings using a transient report; never create or modify a draft."""
    content, _ = build_draft(session, results)
    stats = session.corpus_stats or {}
    content["corpus"] = (
        f"{stats.get('valid_count', 0)} publications | "
        f"{stats.get('unique_authors', 0)} unique authors | "
        f"Years: {stats.get('year_min') or 'n/a'} to {stats.get('year_max') or 'n/a'}"
    )
    citation = results.get("bibliometric_analyst", {}).get("citation_analysis")
    if citation:
        content["corpus"] += f"\n{citation.get('total_citations', 0)} citations | Average citations per paper: {citation.get('average_citations_per_paper', 0):.1f}"
    clusters = results.get("text_mining", {}).get("clusters", [])
    content["themes"] = "\n".join(f"{c.get('label', 'Unnamed cluster')}: {c.get('size', 0)} papers" for c in clusters) or "No semantic clusters were stored."
    report = Report(
        title=f"{session.name} - Analysis overview", author="",
        content=content,
        included_sections=["overview", "corpus", "findings", "mapping", "themes", "gaps", "recommendations", "limitations"],
    )
    return render_pdf(report)
