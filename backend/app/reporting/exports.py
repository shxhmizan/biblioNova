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
from reportlab.lib.pagesizes import A4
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
RENDERER_VERSION = "proposal-export-v4"


def references(state):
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
            "type": "article-journal",
            "title": str(m.get("title") or "Untitled"),
            "author": [
                (
                    {"family": n.split(",", 1)[0].strip(), "given": n.split(",", 1)[1].strip()}
                    if state.get("mode") == "autonomous" and "," in n
                    else {"literal": n.strip()}
                )
                for n in str(author).split(" and ")
                if n.strip()
            ],
        }
        if str(m.get("year", "")).isdigit():
            record["issued"] = {"date-parts": [[int(m["year"])]]}
        for original, target in [("doi", "DOI"), ("journal", "container-title")]:
            if m.get(original):
                record[target] = str(m[original])
        records.append(record)
    if not records:
        return {}, []
    bib = CitationStylesBibliography(
        CitationStylesStyle(
            str(
                TEMPLATES
                / ("author-date-v2.csl" if state.get("mode") == "autonomous" else "author-date.csl")
            ),
            validate=False,
        ),
        CiteProcJSON(records),
        formatter.plain,
    )
    citations = {}
    for p in papers:
        citation = Citation([CitationItem(p["id"])])
        bib.register(citation)
        citations[p["id"]] = str(bib.cite(citation, lambda x: None))
    return citations, [str(entry) for entry in bib.bibliography()]


def paragraph_text(paragraph, citations):
    refs = list(dict.fromkeys(c["paper_id"] for c in paragraph["citations"]))
    text = paragraph["text"]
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
    return text.strip() + (" " + " ".join(citations[r] for r in refs) if refs else "")


def diagram_caption(spec):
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
    chapters = dict(CHAPTERS)
    if any(k.startswith("3.") for k in state.get("sections", {})):
        chapters["3"] = ("Methodology", [])  # Historical content remains exportable.
    return [(key, (titles.get(key, value[0]), value[1])) for key, value in chapters.items()]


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
    def afterFlowable(self, flowable):
        if getattr(flowable, "toc_level", None) is not None:
            self.notify("TOCEntry", (flowable.toc_level, flowable.getPlainText(), self.page))
        if getattr(flowable, "index_kind", None):
            self.notify(flowable.index_kind, (0, flowable.getPlainText(), self.page))


def pdf(state):
    buffer = io.BytesIO()
    template = json.loads((TEMPLATES / f"{state['template_version']}.json").read_text())
    styles = getSampleStyleSheet()
    styles["BodyText"].fontName = "Times-Roman"
    styles["BodyText"].fontSize = template["font_size"]
    styles["BodyText"].leading = template["font_size"] * template["line_spacing"]
    styles["BodyText"].spaceAfter = 9
    body = styles["BodyText"]
    body.allowWidows = 0
    body.allowOrphans = 0
    small = ParagraphStyle("small", parent=body, fontSize=9, leading=12)
    cite, refs = references(state)
    brief = state["brief"]
    story = [Paragraph(escape(brief["working_title"]), styles["Title"]), Spacer(1, 24)]
    for field in ["author", "programme", "institution"]:
        if brief.get(field):
            story.append(Paragraph(escape(brief[field]), styles["Normal"]))
    story.extend(
        [
            Spacer(1, 24),
            Paragraph(
                "Research Proposal Chapters " + ", ".join(c for c, _ in chapter_items(state)), body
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
        ParagraphStyle("TOC0", fontSize=11, leading=16, spaceBefore=6, rightIndent=36),
        ParagraphStyle("TOC1", fontSize=10, leading=14, leftIndent=16, rightIndent=36),
    ]
    story.extend([toc, PageBreak()])
    figure = analysis_figure(state)
    table_index = ContentIndex("TableEntry")
    table_index.levelStyles = toc.levelStyles
    story.extend([Paragraph("List of tables", styles["Heading1"]), table_index])
    if figure or state.get("diagrams"):
        figure_index = ContentIndex("FigureEntry")
        figure_index.levelStyles = toc.levelStyles
        story.extend([Paragraph("List of figures", styles["Heading1"]), figure_index])
    story.append(PageBreak())
    # Tables and figures appear in the live TOC with exact physical page numbers.
    for chapter, (title, _) in chapter_items(state):
        heading = Paragraph(f"Chapter {chapter} {escape(title)}", styles["Heading1"])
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
                    Paragraph(escape(paragraph_text(paragraph, cite)).replace("\n", "<br/>"), body)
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
        for index, spec in enumerate(state.get("diagrams", []), 1):
            if spec["section_id"].split(".")[0] != chapter:
                continue
            from app.reporting.diagrams import render

            label = Paragraph(
                f"Figure {chapter}.D{index} " + escape(spec["title"]), styles["Heading2"]
            )
            label.index_kind = "FigureEntry"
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
    heading = Paragraph("References", styles["Heading1"])
    heading.toc_level = 0
    story.append(heading)
    story.extend(Paragraph(escape(ref), body) for ref in refs)

    def number(canvas, doc):
        canvas.saveState()
        canvas.setFont("Times-Roman", 10)
        canvas.drawCentredString(A4[0] / 2, 36, str(doc.page))
        canvas.restoreState()

    doc = ProposalPDF(
        buffer,
        pagesize=A4,
        leftMargin=template["left_margin_inches"] * 72,
        rightMargin=template["right_margin_inches"] * 72,
        topMargin=template["top_margin_inches"] * 72,
        bottomMargin=template["bottom_margin_inches"] * 72,
        title=brief["working_title"],
        author=brief.get("author", ""),
    )
    doc.multiBuild(story, onFirstPage=number, onLaterPages=number)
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


def docx(state):
    template = json.loads((TEMPLATES / f"{state['template_version']}.json").read_text())
    document = Document()
    section = document.sections[0]
    section.page_width, section.page_height = Inches(8.27), Inches(11.69)
    section.left_margin, section.right_margin = (
        Inches(template["left_margin_inches"]),
        Inches(template["right_margin_inches"]),
    )
    normal = document.styles["Normal"]
    normal.font.name, normal.font.size = template["font"], Pt(template["font_size"])
    normal.paragraph_format.line_spacing = template["line_spacing"]
    section.top_margin = Inches(template["top_margin_inches"])
    section.bottom_margin = Inches(template["bottom_margin_inches"])
    # Remove the bundled template's decorative blue title border and themed headings.
    for name, size in [
        ("Normal", template["font_size"]),
        ("Title", 20),
        ("Heading 1", 16),
        ("Heading 2", 13),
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
    update = OxmlElement("w:updateFields")
    update.set(qn("w:val"), "true")
    document.settings.element.append(update)
    field(section.footer.paragraphs[0], "PAGE")
    brief = state["brief"]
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
    document.add_page_break()
    document.add_paragraph("Table of contents", "TOC Heading")
    field(document.add_paragraph(), 'TOC \\o "1-2" \\h \\z \\u')
    document.add_paragraph("List of tables", "TOC Heading")
    field(document.add_paragraph(), 'TOC \\h \\z \\c "Table"')
    figure = analysis_figure(state)
    if figure or state.get("diagrams"):
        document.add_paragraph("List of figures", "TOC Heading")
        field(document.add_paragraph(), 'TOC \\h \\z \\c "Figure"')
    cite, refs = references(state)
    for chapter, (title, _) in chapter_items(state):
        document.add_page_break()
        document.add_heading(f"Chapter {chapter} {title}", 1)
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
                document.add_paragraph(paragraph_text(paragraph, cite))
            for missing in content.get("missing_evidence", []):
                document.add_paragraph("Evidence limitation: " + missing)
        if chapter == "2":
            caption = document.add_paragraph("Table ", "Caption")
            field(caption, "SEQ Table \\* ARABIC")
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
            if figure:
                caption = document.add_paragraph("Figure ", "Caption")
                field(caption, "SEQ Figure \\* ARABIC")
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
            field(caption, "SEQ Figure \\* ARABIC")
            caption.add_run(" " + spec["title"])
            document.add_picture(io.BytesIO(render(spec)), width=Inches(5.5))
            document.add_paragraph(diagram_caption(spec), "Caption")
            document.add_paragraph(
                "Proposed conceptual illustration. "
                "Provenance: research-plan specification, run "
                + str(spec.get("provenance", {}).get("run_id", "user"))
            )
    document.add_page_break()
    document.add_heading("References", 1)
    for ref in refs:
        document.add_paragraph(ref)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue(), {
        "fields": (
            "Update fields on open requested. In Word, select all and update "
            "fields to refresh TOC and caption page numbers."
        )
    }
