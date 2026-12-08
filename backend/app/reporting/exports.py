"""Deterministic escaped rendering of an immutable report revision."""

import io
import json
import re
from html import escape
from pathlib import Path

from citeproc import (
    Citation,
    CitationItem,
    CitationStylesBibliography,
    CitationStylesStyle,
    formatter,
)
from citeproc.source.json import CiteProcJSON
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from pypdf import PdfReader
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import (
    Image,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus.tableofcontents import TableOfContents

from app.reporting.schemas import CHAPTERS

TEMPLATES = Path(__file__).parent / "templates"
RENDERER_VERSION = "proposal-export-v10"


def methodology_text(method):
    from app.reporting.dag_schemas import Methodology

    method = Methodology.model_validate(method).model_dump()
    return [
        (label, "; ".join(method[key]) if isinstance(method[key], list) else method[key])
        for key, label in (
            ("recommended_method", "Recommendation"),
            ("rationale", "Why it fits"),
            ("alternatives", "Alternatives"),
            ("steps", "Proposed steps"),
            ("data_collection", "Data collection"),
            ("analysis", "Analysis"),
            ("evaluation", "Evaluation"),
            ("limitations", "Assumptions and limits"),
        )
    ]


def with_images(db, project_id, state):
    """Resolve only owned assets into the private, transient renderer input."""
    import base64
    from copy import deepcopy

    from app.reporting.models import ReportFile
    from app.reporting.storage import storage

    result = deepcopy(state)
    for diagram in result.get("diagrams", []):
        diagram.pop("image_base64", None)
        if not diagram.get("image_file_id"):
            continue
        file = db.get(ReportFile, diagram["image_file_id"])
        if not file or file.project_id != project_id or file.kind != "infographic":
            raise ValueError("Infographic asset is outside this report")
        diagram["image_base64"] = base64.b64encode(storage.read(file.storage_key)).decode()
    return result


def references(state, rich=False):
    apa = state.get("citation_style") == "apa-7"
    cited = {
        c["paper_id"]
        for key, s in state.get("sections", {}).items()
        if key in {item["id"] for item in state["outline"]}
        for p in s["content"]["paragraphs"]
        for c in p["citations"]
    }
    papers = [p for p in state.get("approved_evidence", {}).get("papers", []) if p["id"] in cited]
    records = []
    for p in papers:
        m = p["metadata"]
        author = m.get("author") or m.get("authors") or "Unknown author"
        if isinstance(author, list):
            author = " and ".join(
                str(a.get("name", a)) if isinstance(a, dict) else str(a) for a in author
            )
        record = {
            "id": p["id"],
            "type": (
                "book" if apa and m.get("entry_type", "").lower() == "book" else "article-journal"
            ),
            "title": str(m.get("title") or "Untitled"),
            "author": [
                (
                    author_name(n)
                    if apa
                    else {"family": n.split(",", 1)[0].strip(), "given": n.split(",", 1)[1].strip()}
                    if state.get("mode") == "autonomous" and "," in n
                    else {"literal": n.strip()}
                )
                for n in str(author).split(" and ")
                if n.strip()
            ],
        }
        if str(m.get("year", "")).isdigit():
            record["issued"] = {"date-parts": [[int(m["year"])]]}
        for original, target in [
            ("doi", "DOI"),
            ("journal", "container-title"),
            ("volume", "volume"),
            ("number", "issue"),
            ("pages", "page"),
            ("publisher", "publisher"),
            ("url", "URL"),
        ]:
            if m.get(original):
                record[target] = str(m[original])
        records.append(record)
    if not records:
        return {}, []
    bib = CitationStylesBibliography(
        CitationStylesStyle(
            str(
                TEMPLATES
                / (
                    "apa-7.csl"
                    if apa
                    else "author-date-v2.csl"
                    if state.get("mode") == "autonomous"
                    else "author-date.csl"
                )
            ),
            validate=False,
        ),
        CiteProcJSON(records),
        formatter.html if rich else formatter.plain,
    )
    registered = {}
    for p in papers:
        citation = Citation([CitationItem(p["id"])])
        bib.register(citation)
        registered[p["id"]] = citation
    if apa:
        bib.sort()
    citations = {
        pid: str(bib.cite(citation, lambda x: None)) for pid, citation in registered.items()
    }
    return citations, [str(entry) for entry in bib.bibliography()]


def paragraph_text(paragraph, citations, apa=False):
    refs = list(dict.fromkeys(c["paper_id"] for c in paragraph["citations"]))
    text = paragraph["text"]
    uuid = r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
    text = re.sub(r"\((?:\s*" + uuid + r"(?::[\w.-]+)?\s*[;,]?\s*)+\)", "", text)
    for ref in paragraph["citations"]:
        for identifier in (ref["paper_id"], ref["passage_id"]):
            # Internal source markers belong in provenance; bibliographic labels come from CSL.
            text = text.replace(f"({identifier})", "").replace(f"[{identifier}]", "")
    # In-text reference labels are rendered from permitted metadata, never model prose.
    # Retain literal dates such as (March, 2025).
    months = {
        "january",
        "february",
        "march",
        "april",
        "may",
        "june",
        "july",
        "august",
        "september",
        "october",
        "november",
        "december",
    }
    text = re.sub(
        r"\(([A-Z][A-Za-z .&’'\-]{1,200}),\s*(?:19|20)\d{2}[a-z]?"
        r"(?:,\s*(?:pp?\.\s*\d+(?:[-–]\d+)?|abstract))?\)",
        lambda match: match.group() if match.group(1).casefold() in months else "",
        text,
    )
    text = text.replace(" .", ".").replace(" ,", ",")
    if apa and refs:
        labels = sorted({citations[r].strip("()") for r in refs}, key=str.casefold)
        text = text.strip()
        ending = "." if text.endswith(".") else ""
        return text.removesuffix(ending) + " (" + "; ".join(labels) + ")" + ending
    return text.strip() + (" " + " ".join(citations[r] for r in refs) if refs else "")


def diagram_caption(spec):
    if spec.get("image_file_id"):
        return (
            "AI-generated methodology infographic ("
            + spec.get("image_model", "OpenRouter")
            + "). Proposed research design, not executed or empirically validated. "
            "Review the image labels against the saved methodology recommendation."
        )
    if spec.get("provenance", {}).get("run_id"):
        return (
            "Proposed conceptual design based on the saved research plan. "
            "The design has not been implemented or empirically validated."
        )
    return spec["caption"]


def comparison_rows(state):
    rows = [["Study", "Evidence", "Relevant notes and limitations"]]
    for p in state.get("approved_evidence", {}).get("papers", []):
        notes = p.get("notes", {}).get("notes", [])
        rows.append(
            [
                str(p["metadata"].get("title") or "Untitled"),
                p["evidence_level"].replace("_", " "),
                "\n".join(n["statement"] for n in notes[:4])
                or (
                    "No source-linked literature notes prepared."
                    if state.get("mode") == "autonomous"
                    else "No structured literature notes approved."
                ),
            ]
        )
    return rows


def chapter_items(state):
    titles = state.get("chapter_titles", {})
    present = {sid.split(".")[0] for sid in state.get("sections", {})}
    if not present:
        present = {s["chapter"] for s in state["outline"]}
    return [
        (key, (titles.get(key, value[0]), value[1]))
        for key, value in CHAPTERS.items()
        if key in present
    ]


def author_name(name):
    name = name.strip()
    if name.startswith("{") and name.endswith("}"):
        return {"literal": name[1:-1]}
    if "," in name:
        family, given = name.split(",", 1)
        return {"family": family.strip(), "given": given.strip()}
    parts = name.split()
    return (
        {"family": parts[-1], "given": " ".join(parts[:-1])}
        if len(parts) > 1
        else {"literal": name}
    )


def chapter_heading(chapter, title):
    return "CHAPTER " + {"1": "ONE", "2": "TWO", "3": "THREE"}[chapter] + "\n" + title.upper()


def roman(number):
    result = ""
    for value, glyph in (
        (100, "c"),
        (90, "xc"),
        (50, "l"),
        (40, "xl"),
        (10, "x"),
        (9, "ix"),
        (5, "v"),
        (4, "iv"),
        (1, "i"),
    ):
        while number >= value:
            result += glyph
            number -= value
    return result


def analysis_figure(state):
    trend = state.get("analysis_figure")
    if not trend:
        return None
    from agents.nodes.report_figures import publication_trend_figure

    return publication_trend_figure(
        trend["years"], trend["publications_per_year"], integer_ticks=True
    )


class ContentIndex(TableOfContents):
    def __init__(self, kind):
        super().__init__()
        self.kind = kind

    def notify(self, kind, stuff):
        if kind == self.kind:
            self.addEntry(*stuff)


class ProposalPDF(SimpleDocTemplate):
    reference_layout = False
    body_start = None

    def beforeDocument(self):
        self.body_start = None

    def afterPage(self):
        self.page_number(self.canv, self)

    def afterFlowable(self, flowable):
        if getattr(flowable, "chapter_start", False) and self.body_start is None:
            self.body_start = self.page
        page = (
            self.page - self.body_start + 1
            if self.reference_layout and self.body_start
            else self.page
        )
        if getattr(flowable, "toc_level", None) is not None:
            self.notify(
                "TOCEntry",
                (flowable.toc_level, getattr(flowable, "toc_title", flowable.getPlainText()), page),
            )
        if getattr(flowable, "index_kind", None):
            self.notify(flowable.index_kind, (0, flowable.getPlainText(), page))


def pdf(state):
    # Core PDF fonts lack nonbreaking hyphen glyphs; preserve readable spelling.
    state = json.loads(
        json.dumps(state, ensure_ascii=False).replace("\u2011", "-").replace("\u2010", "-")
    )
    buffer = io.BytesIO()
    template = json.loads((TEMPLATES / f"{state['template_version']}.json").read_text())
    reference_layout = template["version"] == "refined-thesis-v1"
    page_size = letter if template["page_size"] == "LETTER" else A4
    styles = getSampleStyleSheet()
    styles["Heading2"].keepWithNext = True
    styles["BodyText"].fontName = "Times-Roman"
    styles["BodyText"].fontSize = template["font_size"]
    styles["BodyText"].leading = template["font_size"] * template["line_spacing"]
    styles["BodyText"].spaceAfter = 9
    body = styles["BodyText"]
    if reference_layout:
        from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY

        body.alignment = TA_JUSTIFY
        body.firstLineIndent = template["first_line_indent_inches"] * 72
        body.spaceAfter = 6
        styles["Heading1"].fontName = "Times-Bold"
        styles["Heading1"].fontSize = 14
        styles["Heading1"].leading = 24
        styles["Heading1"].alignment = TA_CENTER
        styles["Heading1"].spaceAfter = 30
        styles["Heading2"].fontName = "Times-Bold"
        styles["Heading2"].fontSize = 14
        styles["Heading2"].leading = 18
        styles["Title"].fontName = "Times-Bold"
    body.allowWidows = 0
    body.allowOrphans = 0
    small = ParagraphStyle(
        "small", parent=body, fontSize=9, leading=12, alignment=0, firstLineIndent=0
    )
    cite, refs = references(state)
    if state.get("citation_style") == "apa-7":
        _, refs = references(state, rich=True)
    brief = state["brief"]
    if reference_layout:
        from datetime import datetime

        cover = ParagraphStyle(
            "ReferenceCover", fontName="Times-Roman", fontSize=18, leading=24, alignment=TA_CENTER
        )
        cover_title = ParagraphStyle("ReferenceCoverTitle", parent=cover, fontName="Times-Bold")
        story = [
            Spacer(1, 24),
            Paragraph(escape(brief.get("institution", "")), cover),
            Spacer(1, 48),
            Paragraph(escape(brief["working_title"]), cover_title),
            Spacer(1, 48),
        ]
        if brief.get("author"):
            story.append(Paragraph(escape(brief["author"]), cover))
        story.extend([Spacer(1, 48), Paragraph("Research proposal", cover)])
        if brief.get("programme"):
            story.append(Paragraph(escape(brief["programme"]), cover))
        story.extend(
            [
                Spacer(1, 36),
                Paragraph(datetime.now().strftime("%B %Y").upper(), cover),
                Spacer(1, 18),
                Paragraph("AI-generated draft — academic review required", small),
                PageBreak(),
                Paragraph("TABLE OF CONTENTS", styles["Heading1"]),
            ]
        )
    else:
        story = [Paragraph(escape(brief["working_title"]), styles["Title"]), Spacer(1, 24)]
        for field in ["author", "programme", "institution"]:
            if brief.get(field):
                story.append(Paragraph(escape(brief[field]), styles["Normal"]))
        story.extend(
            [
                Spacer(1, 24),
                Paragraph(
                    "Research Proposal Chapters " + ", ".join(c for c, _ in chapter_items(state)),
                    body,
                ),
                Paragraph(
                    "AI-generated draft — academic review required"
                    if state.get("ai_generated_draft") and not state.get("user_review")
                    else "Research draft",
                    body,
                ),
                PageBreak(),
                Paragraph("Table of contents", styles["Heading1"]),
            ]
        )
    if state.get("coverage_warning"):
        story.insert(2, Paragraph(escape(state["coverage_warning"]), small))
    toc = TableOfContents()
    toc.levelStyles = [
        ParagraphStyle(
            "TOC0",
            fontName="Times-Roman" if reference_layout else "Helvetica",
            fontSize=11,
            leading=16,
            spaceBefore=6,
            rightIndent=36,
        ),
        ParagraphStyle(
            "TOC1",
            fontName="Times-Roman" if reference_layout else "Helvetica",
            fontSize=10,
            leading=14,
            leftIndent=16,
            rightIndent=36,
        ),
    ]
    story.extend([toc, PageBreak()])
    figure = analysis_figure(state)
    present_chapters = {c for c, _ in chapter_items(state)}
    has_tables = not reference_layout or "2" in present_chapters
    has_figures = (bool(figure) and (not reference_layout or "2" in present_chapters)) or any(
        d["section_id"].split(".")[0] in present_chapters for d in state.get("diagrams", [])
    )
    if has_tables:
        table_index = ContentIndex("TableEntry")
        table_index.levelStyles = toc.levelStyles
        story.extend(
            [
                Paragraph(
                    "LIST OF TABLES" if reference_layout else "List of tables", styles["Heading1"]
                ),
                table_index,
            ]
        )
    if has_figures:
        if reference_layout and has_tables:
            story.append(PageBreak())
        figure_index = ContentIndex("FigureEntry")
        figure_index.levelStyles = toc.levelStyles
        story.extend(
            [
                Paragraph(
                    "LIST OF FIGURES" if reference_layout else "List of figures", styles["Heading1"]
                ),
                figure_index,
            ]
        )
    if has_tables or has_figures:
        story.append(PageBreak())
    # Tables and figures appear in the live TOC with exact physical page numbers.
    for chapter, (title, _) in chapter_items(state):
        heading = Paragraph(
            chapter_heading(chapter, escape(title)).replace("\n", "<br/><br/>")
            if reference_layout
            else f"Chapter {chapter} {escape(title)}",
            styles["Heading1"],
        )
        heading.chapter_start = True
        if reference_layout:
            heading.toc_title = chapter_heading(chapter, title).replace("\n", ": ")
        heading.toc_level = 0
        story.append(heading)
        for section in state["outline"]:
            if section["chapter"] != chapter:
                continue
            heading = Paragraph(f"{section['id']} {escape(section['title'])}", styles["Heading2"])
            heading.toc_level = 1
            story.append(heading)
            if state["sections"].get(section["id"], {}).get("needs_review"):
                story.append(
                    Paragraph(
                        (
                            "This section needs review after changes "
                            "to its research context or evidence."
                        ),
                        small,
                    )
                )
            content = state["sections"].get(section["id"], {}).get("content", {})
            for paragraph in content.get("paragraphs", []):
                story.append(
                    Paragraph(
                        escape(
                            paragraph_text(paragraph, cite, state.get("citation_style") == "apa-7")
                        ).replace("\n", "<br/>"),
                        body,
                    )
                )
            for missing in content.get("missing_evidence", []):
                story.append(Paragraph("Evidence limitation: " + escape(missing), small))
        if chapter == "2":
            label = Paragraph("Table 2.1 Literature comparison", styles["Heading2"])
            label.index_kind = "TableEntry"
            story.append(label)
            rows = [
                [Paragraph(escape(cell).replace("\n", "<br/>"), small) for cell in row]
                for row in comparison_rows(state)
            ]
            table = Table(rows, colWidths=[150, 70, 200], repeatRows=1, splitByRow=1)
            table.setStyle(
                TableStyle(
                    [
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eeeeee")),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                    ]
                )
            )
            story.append(table)
            if figure:
                label = Paragraph(
                    "Figure 2.1 Original analysis publication trend", styles["Heading2"]
                )
                label.index_kind = "FigureEntry"
                label.keepWithNext = True
                story.extend(
                    [
                        label,
                        Image(io.BytesIO(figure), width=420, height=210),
                        Paragraph(
                            "Provenance: completed BiblioNova analysis "
                            + escape(state["analysis_id"])
                            + ". This is bibliometric output, not proposed study results.",
                            small,
                        ),
                    ]
                )
        chapter_diagrams = [
            d for d in state.get("diagrams", []) if d["section_id"].split(".")[0] == chapter
        ]
        for index, spec in enumerate(chapter_diagrams, 2 if chapter == "2" and figure else 1):
            from app.reporting.diagrams import render

            label = Paragraph(
                (
                    f"Figure {chapter}.{index} "
                    if reference_layout
                    else f"Figure {chapter}.D{index} "
                )
                + escape(spec["title"]),
                styles["Heading2"],
            )
            label.index_kind = "FigureEntry"
            label.keepWithNext = True
            story.extend(
                [
                    label,
                    Image(
                        io.BytesIO(render(spec)),
                        width=410,
                        height=480,
                        kind="proportional",
                    ),
                    Paragraph(escape(diagram_caption(spec)), small),
                    Paragraph(
                        "Proposed conceptual illustration. "
                        "Provenance: research-plan specification, run "
                        + escape(str(spec.get("provenance", {}).get("run_id", "user"))),
                        small,
                    ),
                ]
            )
        story.append(PageBreak())
    method = state.get("methodology")
    if (
        method
        and not reference_layout
        and not any(sid.startswith("3.") for sid in state["sections"])
    ):
        heading = Paragraph("Recommended methodology (proposed)", styles["Heading1"])
        heading.toc_level = 0
        story.append(heading)
        for label, value in methodology_text(method):
            story.append(Paragraph(escape(label + ": " + value), body))
        story.append(PageBreak())
    heading = Paragraph("REFERENCES" if reference_layout else "References", styles["Heading1"])
    heading.toc_level = 0
    story.append(heading)
    ref_style = ParagraphStyle(
        "References", parent=body, firstLineIndent=-36, leftIndent=36, alignment=0
    )
    story.extend(
        Paragraph(ref if state.get("citation_style") == "apa-7" else escape(ref), ref_style)
        for ref in refs
    )

    def number(canvas, doc):
        canvas.saveState()
        canvas.setFont("Times-Roman", 10)
        if not reference_layout or doc.page > 1:
            label = (
                (str(doc.page - doc.body_start + 1) if doc.body_start else roman(doc.page))
                if reference_layout
                else str(doc.page)
            )
            canvas.drawCentredString(page_size[0] / 2, 36, label)
        canvas.restoreState()

    doc = ProposalPDF(
        buffer,
        pagesize=page_size,
        leftMargin=template["left_margin_inches"] * 72,
        rightMargin=template["right_margin_inches"] * 72,
        topMargin=template["top_margin_inches"] * 72,
        bottomMargin=template["bottom_margin_inches"] * 72,
        title=brief["working_title"],
        author=brief.get("author", ""),
    )
    doc.reference_layout = reference_layout
    doc.page_number = number
    doc.multiBuild(story)
    content = buffer.getvalue()
    return content, {
        "page_count": len(PdfReader(io.BytesIO(content)).pages),
        "toc": "Updated during deterministic multipass rendering",
    }


def field(paragraph, code):
    run = paragraph.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    begin.set(qn("w:dirty"), "true")
    instruction = OxmlElement("w:instrText")
    instruction.set(qn("xml:space"), "preserve")
    instruction.text = " " + code + " "
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    value = OxmlElement("w:t")
    value.text = (
        "1"
        if code == "PAGE" or code.startswith("SEQ ")
        else "Update fields in Word to refresh page references"
    )
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    for e in [begin, instruction, separate, value, end]:
        run._r.append(e)


def set_page_numbering(section, format, start):
    section.different_first_page_header_footer = False
    section.footer.is_linked_to_previous = False
    paragraph = section.footer.paragraphs[0]
    from docx.enum.text import WD_ALIGN_PARAGRAPH

    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.first_line_indent = Inches(0)
    field(paragraph, "PAGE")
    for existing in section._sectPr.findall(qn("w:pgNumType")):
        section._sectPr.remove(existing)
    numbering = OxmlElement("w:pgNumType")
    numbering.set(qn("w:fmt"), format)
    numbering.set(qn("w:start"), str(start))
    section._sectPr.append(numbering)


def add_reference_runs(paragraph, text):
    from html.parser import HTMLParser

    class ReferenceParser(HTMLParser):
        italic = False

        def handle_starttag(self, tag, attrs):
            if tag in ("i", "em"):
                self.italic = True

        def handle_endtag(self, tag):
            if tag in ("i", "em"):
                self.italic = False

        def handle_data(self, data):
            run = paragraph.add_run(data)
            run.italic = self.italic

    ReferenceParser().feed(text)


def docx(state):
    template = json.loads((TEMPLATES / f"{state['template_version']}.json").read_text())
    document = Document()
    section = document.sections[0]
    reference_layout = template["version"] == "refined-thesis-v1"
    section.page_width, section.page_height = (
        (Inches(8.5), Inches(11)) if reference_layout else (Inches(8.27), Inches(11.69))
    )
    section.left_margin, section.right_margin = (
        Inches(template["left_margin_inches"]),
        Inches(template["right_margin_inches"]),
    )
    normal = document.styles["Normal"]
    normal.font.name, normal.font.size = template["font"], Pt(template["font_size"])
    normal.paragraph_format.line_spacing = template["line_spacing"]
    if reference_layout:
        from docx.enum.text import WD_ALIGN_PARAGRAPH

        normal.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        normal.paragraph_format.first_line_indent = Inches(0.5)
        normal.paragraph_format.space_after = Pt(6)
    section.top_margin = Inches(template["top_margin_inches"])
    section.bottom_margin = Inches(template["bottom_margin_inches"])
    # Remove the bundled template's decorative blue title border and themed headings.
    for name, size in [
        ("Normal", template["font_size"]),
        ("Title", 20),
        ("Heading 1", 14 if reference_layout else 16),
        ("Heading 2", 14 if reference_layout else 13),
        ("TOC Heading", 16),
        ("Caption", 10),
    ]:
        style = document.styles[name]
        style.font.name = template["font"]
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor(0, 0, 0)
        style.font.underline = False
        fonts = style.element.find("w:rPr/w:rFonts", style.element.nsmap)
        if fonts is not None:
            for attr in list(fonts.attrib):
                if "Theme" in attr or "theme" in attr:
                    del fonts.attrib[attr]
        for border in style.element.findall(".//w:pBdr", style.element.nsmap):
            border.getparent().remove(border)
    from docx.enum.style import WD_STYLE_TYPE

    for name in ["TOC 1", "TOC 2"]:
        style = (
            document.styles[name]
            if name in document.styles
            else document.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
        )
        style.base_style = normal
        style.font.name = template["font"]
        style.font.size = Pt(11)
        style.paragraph_format.line_spacing = 1
        style.paragraph_format.space_after = Pt(4)
    for item in document.settings.element.findall(
        ".//w:compatSetting", document.settings.element.nsmap
    ):
        if item.get(qn("w:name")) == "compatibilityMode":
            item.set(qn("w:val"), "15")
    document.styles["Caption"].paragraph_format.first_line_indent = Inches(0)
    document.styles["Caption"].paragraph_format.alignment = 0
    update = OxmlElement("w:updateFields")
    update.set(qn("w:val"), "true")
    document.settings.element.append(update)
    if not reference_layout:
        field(section.footer.paragraphs[0], "PAGE")
    else:
        from docx.enum.section import WD_SECTION_START

        section.different_first_page_header_footer = True
        for margin in ("left_margin", "right_margin", "top_margin", "bottom_margin"):
            setattr(section, margin, Inches(template["cover_margin_inches"]))
        for name in ("Title", "Heading 1", "TOC Heading"):
            document.styles[name].paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
            document.styles[name].paragraph_format.first_line_indent = Inches(0)
        document.styles["Heading 2"].paragraph_format.first_line_indent = Inches(0)
    brief = state["brief"]
    if reference_layout:
        from datetime import datetime

        def cover_line(text, size=18, bold=False, after=36):
            paragraph = document.add_paragraph()
            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
            paragraph.paragraph_format.first_line_indent = Inches(0)
            paragraph.paragraph_format.space_after = Pt(after)
            run = paragraph.add_run(text)
            run.font.size = Pt(size)
            run.bold = bold

        cover_line(brief.get("institution", ""))
        cover_line(brief["working_title"], bold=True, after=48)
        if brief.get("author"):
            cover_line(brief["author"], size=16)
        cover_line("Research proposal", size=14, after=6)
        if brief.get("programme"):
            cover_line(brief["programme"], size=14)
        cover_line(datetime.now().strftime("%B %Y").upper(), size=14)
        cover_line("AI-generated draft — academic review required", size=10, after=0)
    else:
        document.add_paragraph(brief["working_title"], "Title")
        for key in ["author", "programme", "institution"]:
            if brief.get(key):
                document.add_paragraph(brief[key])
        document.add_paragraph(
            "Research Proposal Chapters " + ", ".join(c for c, _ in chapter_items(state))
        )
        if state.get("ai_generated_draft") and not state.get("user_review"):
            document.add_paragraph("AI-generated draft — academic review required")
    if state.get("coverage_warning"):
        document.add_paragraph(state["coverage_warning"])
    if reference_layout:
        front = document.add_section(WD_SECTION_START.NEW_PAGE)
        for margin in ("left_margin", "right_margin", "top_margin", "bottom_margin"):
            setattr(front, margin, Inches(template[margin + "_inches"]))
        set_page_numbering(front, "lowerRoman", 2)
    else:
        document.add_page_break()
    document.add_paragraph("Table of contents", "TOC Heading")
    field(document.add_paragraph(), 'TOC \\o "1-2" \\h \\z \\u')
    present_chapters = {c for c, _ in chapter_items(state)}
    if not reference_layout or "2" in present_chapters:
        if reference_layout:
            document.add_page_break()
        document.add_paragraph(
            "LIST OF TABLES" if reference_layout else "List of tables", "TOC Heading"
        )
        field(document.add_paragraph(), 'TOC \\h \\z \\c "Table"')
    figure = analysis_figure(state)
    if (figure and (not reference_layout or "2" in present_chapters)) or any(
        d["section_id"].split(".")[0] in present_chapters for d in state.get("diagrams", [])
    ):
        if reference_layout:
            document.add_page_break()
        document.add_paragraph(
            "LIST OF FIGURES" if reference_layout else "List of figures", "TOC Heading"
        )
        field(document.add_paragraph(), 'TOC \\h \\z \\c "Figure"')
    cite, refs = references(state)
    _, rich_refs = (
        references(state, rich=True) if state.get("citation_style") == "apa-7" else (None, refs)
    )
    for index, (chapter, (title, _)) in enumerate(chapter_items(state)):
        if reference_layout and index == 0:
            body_section = document.add_section(WD_SECTION_START.NEW_PAGE)
            set_page_numbering(body_section, "decimal", 1)
        else:
            document.add_page_break()
        document.add_heading(
            chapter_heading(chapter, title) if reference_layout else f"Chapter {chapter} {title}", 1
        )
        for item in state["outline"]:
            if item["chapter"] != chapter:
                continue
            document.add_heading(f"{item['id']} {item['title']}", 2)
            if state["sections"].get(item["id"], {}).get("needs_review"):
                document.add_paragraph(
                    "This section needs review after changes to its research context or evidence."
                )
            content = state["sections"].get(item["id"], {}).get("content", {})
            for paragraph in content.get("paragraphs", []):
                document.add_paragraph(
                    paragraph_text(paragraph, cite, state.get("citation_style") == "apa-7")
                )
            for missing in content.get("missing_evidence", []):
                document.add_paragraph("Evidence limitation: " + missing)
        if chapter == "2":
            caption = document.add_paragraph("Table ", "Caption")
            if reference_layout:
                caption.add_run(chapter + ".")
            field(caption, "SEQ Table \\* ARABIC" + (" \\s 1" if reference_layout else ""))
            caption.add_run(" Literature comparison")
            rows = comparison_rows(state)
            table = document.add_table(rows=1, cols=3)
            for cell, text in zip(table.rows[0].cells, rows[0], strict=True):
                cell.text = text
            repeat = OxmlElement("w:tblHeader")
            table.rows[0]._tr.get_or_add_trPr().append(repeat)
            for row in rows[1:]:
                for cell, text in zip(table.add_row().cells, row, strict=True):
                    cell.text = text
            for row in table.rows:
                for cell in row.cells:
                    for paragraph in cell.paragraphs:
                        paragraph.paragraph_format.first_line_indent = Inches(0)
                        paragraph.alignment = 0
                        paragraph.paragraph_format.line_spacing = 1
                        for run in paragraph.runs:
                            run.font.size = Pt(10)
            if figure:
                caption = document.add_paragraph("Figure ", "Caption")
                caption.paragraph_format.keep_with_next = True
                if reference_layout:
                    caption.add_run(chapter + ".")
                field(caption, "SEQ Figure \\* ARABIC" + (" \\s 1" if reference_layout else ""))
                caption.add_run(" Original analysis publication trend")
                document.add_picture(io.BytesIO(figure), width=Inches(5.5))
                document.add_paragraph(
                    "Provenance: completed BiblioNova analysis " + state["analysis_id"]
                )
        for spec in state.get("diagrams", []):
            if spec["section_id"].split(".")[0] != chapter:
                continue
            from app.reporting.diagrams import render

            caption = document.add_paragraph("Figure ", "Caption")
            caption.paragraph_format.keep_with_next = True
            if reference_layout:
                caption.add_run(chapter + ".")
            field(caption, "SEQ Figure \\* ARABIC" + (" \\s 1" if reference_layout else ""))
            caption.add_run(" " + spec["title"])
            document.add_picture(io.BytesIO(render(spec)), width=Inches(5.5))
            document.add_paragraph(diagram_caption(spec), "Caption")
            document.add_paragraph(
                "Proposed conceptual illustration. "
                "Provenance: research-plan specification, run "
                + str(spec.get("provenance", {}).get("run_id", "user"))
            )
    document.add_page_break()
    if (
        state.get("methodology")
        and not reference_layout
        and not any(sid.startswith("3.") for sid in state["sections"])
    ):
        document.add_heading("Recommended methodology (proposed)", 1)
        for label, value in methodology_text(state["methodology"]):
            document.add_paragraph(label + ": " + value)
        document.add_page_break()
    document.add_heading("REFERENCES" if reference_layout else "References", 1)
    for ref in rich_refs:
        paragraph = document.add_paragraph()
        paragraph.alignment = 0
        paragraph.paragraph_format.left_indent = Inches(0.5)
        paragraph.paragraph_format.first_line_indent = Inches(-0.5)
        add_reference_runs(paragraph, ref)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue(), {
        "fields": (
            "Update fields on open requested. In Word, select all and update "
            "fields to refresh TOC and caption page numbers."
        )
    }
