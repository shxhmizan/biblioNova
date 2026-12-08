"""Real queue/rendering with synthetic provider responses for chapter isolation."""

# ruff: noqa: F811
import io
from copy import deepcopy
from zipfile import ZipFile

import pytest
from docx import Document
from pypdf import PdfReader

from app.reporting import domain, exports, provider
from app.reporting.dag_schemas import DraftPlan
from app.reporting.models import ReportProject, ReportRun
from app.reporting.schemas import SectionContent
from tests.test_report_autonomy import agent, drain, start  # noqa: F401
from tests.test_report_dag import graph_agent  # noqa: F401
from tests.test_report_fast_pipeline import fast_agent, png  # noqa: F401
from tests.test_report_generation import get, project


pytestmark = pytest.mark.usefixtures("researcher_access")

@pytest.fixture
def chapters_agent(fast_agent, monkeypatch):
    original = provider.generate

    async def generate(info, schema, context, request_id, **kwargs):
        out, usage = await original(info, schema, context, request_id, **kwargs)
        if schema is DraftPlan:
            selected = context["selected_chapters"]
            spec = deepcopy(out["outline"]["introduction"][0])
            out["outline"] = {"rationale": "Professional three-chapter proposal."}
            for chapter, field, title in (
                ("1", "introduction", "Problem and contribution"),
                ("2", "literature_review", "Critical evidence synthesis"),
                ("3", "methodology", "Research design and methodological rationale"),
            ):
                out["outline"][field] = (
                    [spec | {"id": chapter + ".1", "chapter": chapter, "title": title}]
                    if chapter in selected
                    else []
                )
            out = DraftPlan.model_validate(out).model_dump()
        if schema is SectionContent and context.get("section", {}).get("chapter") == "3":
            p = context["passages"][0]
            out = {
                "paragraphs": [
                    {
                        "kind": "proposed_work",
                        "text": (
                            "The proposed study will use a comparative mixed-method evaluation"
                            " to examine "
                            "retrieval quality and the usability of source-linked research "
                            "outputs. The supplied "
                            "literature provides context for retrieval evaluation, while the "
                            "selection of this "
                            "design remains a proposed research decision rather than a "
                            "reported source finding. "
                            "Data collection will begin with a permitted document corpus and "
                            "independently "
                            "prepared queries. A baseline retrieval procedure will be compared"
                            " with the proposed "
                            "approach using the same held-out queries and relevance criteria. "
                            "Qualitative feedback "
                            "will be coded to identify recurring usability concerns. Analysis "
                            "will document "
                            "disagreements, missing evidence and limits to generalization. "
                            "Dataset access, licensing "
                            "and the practicality of collecting feedback must be confirmed "
                            "before implementation. "
                            "No participants have been recruited and no experimental results "
                            "are claimed. "
                            "These procedures will support a transparent assessment of the "
                            "research objectives."
                        ),
                        "citations": [
                            {
                                "paper_id": p["paper_id"],
                                "passage_id": p["id"],
                                "quote": p["text"][:30],
                            }
                        ],
                    }
                ],
                "missing_evidence": [
                    "Only abstract evidence was supplied; methods remain proposed."
                ],
            }
        return out, usage

    monkeypatch.setattr(provider, "generate", generate)
    return fast_agent


def test_generate_chapters_sequentially_preserves_writing_and_cites_methodology(
    client,
    db_session_factory,
    chapters_agent,
):
    _, image = chapters_agent
    p = project(client, db_session_factory)
    outline = [
        {
            "id": c + ".1",
            "chapter": c,
            "title": title,
            "guidance": "",
            "purpose": "Develop this chapter from uploaded source passages.",
            "evidence_requirements": ["Source-linked factual claims"],
        }
        for c, title in [
            ("1", "Problem and contribution"),
            ("2", "Critical evidence synthesis"),
            ("3", "Research design and methodological rationale"),
        ]
    ]
    response = client.put(
        "/report-projects/" + p["id"], json={"revision": p["revision"], "outline": outline}
    )
    assert response.status_code == 200, response.text
    p = response.json()
    before = {}
    for chapter in ("1", "2", "3"):
        if chapter == "3":
            with db_session_factory() as db:
                row = db.get(ReportProject, p["id"])
                state = deepcopy(row.state)
                state.pop("methodology", None)
                state["brief"]["objectives"] = "Preserve the previously agreed research objectives."
                domain.save_revision(db, row, state)
                db.commit()
            p = get(client, p["id"])
        run = start(
            client,
            p,
            f"Generate Chapter {chapter} from uploaded sources with APA citations.",
            key="chapter-step-" + chapter,
            chapters=[chapter],
        )
        drain(db_session_factory, 50)
        p = get(client, p["id"])
        with db_session_factory() as db:
            row = db.get(ReportRun, run["id"])
            assert row.status == "completed", [
                (t["id"], t["status"], t.get("error"))
                for t in row.context.get("graph", {}).get("tasks", {}).values()
            ]
            assert all(sid.startswith(chapter + ".") for sid in row.context["targets"])
        for sid, content in before.items():
            assert p["state"]["sections"][sid]["content"] == content
        assert chapter + ".1" in p["state"]["sections"]
        before = {sid: deepcopy(v["content"]) for sid, v in p["state"]["sections"].items()}
    assert p["state"]["sections"]["3.1"]["content"]["paragraphs"][0]["citations"]
    assert (
        p["state"]["brief"]["objectives"] == "Preserve the previously agreed research objectives."
    )
    assert p["state"]["diagrams"][0]["section_id"] == "3.1"
    image.assert_awaited_once()
    with db_session_factory() as db:
        state = exports.with_images(db, p["id"], p["state"])
    pdf, _ = exports.pdf(state)
    reader = PdfReader(io.BytesIO(pdf))
    assert tuple(float(x) for x in reader.pages[0].mediabox[2:]) == (612, 792)
    text = "\n".join(page.extract_text() for page in reader.pages)
    chapter_one_page = next(page for page in reader.pages if "CHAPTER ONE\n" in page.extract_text())
    assert chapter_one_page.extract_text().strip().endswith("1")
    assert "CHAPTER THREE" in text and "Research design and methodological rationale" in text
    assert "Recommended methodology (proposed)" not in text
    assert "https://doi.org/" in text and "(Ali & Tan, 2024)" in text
    word, _ = exports.docx(state)
    doc = Document(io.BytesIO(word))
    assert any("CHAPTER THREE" in par.text for par in doc.paragraphs)
    assert round(doc.sections[-1].left_margin.inches, 3) == 1.575
    from docx.oxml.ns import qn

    numbering = doc.sections[-1]._sectPr.findall(qn("w:pgNumType"))
    assert len(numbering) == 1 and numbering[0].get(qn("w:fmt")) == "decimal"
    assert numbering[0].get(qn("w:start")) == "1"
    with ZipFile(io.BytesIO(word)) as archive:
        assert png() in [archive.read(n) for n in archive.namelist() if n.startswith("word/media/")]
        xml = archive.read("word/document.xml").decode()
        assert "lowerRoman" in xml and "decimal" in xml


def test_apa_author_initials_doi_italics_and_citation_position():
    state = {
        "citation_style": "apa-7",
        "mode": "autonomous",
        "outline": [{"id": "3.1"}],
        "sections": {"3.1": {"content": {"paragraphs": [{"citations": [{"paper_id": "a"}]}]}}},
        "approved_evidence": {
            "papers": [
                {
                    "id": "a",
                    "metadata": {
                        "author": "John Smith and Jane Doe and Ali Tan",
                        "year": 2024,
                        "title": "Research methods",
                        "journal": "Journal of Research",
                        "volume": "12",
                        "number": "2",
                        "pages": "15-30",
                        "doi": "10.1234/test",
                    },
                }
            ]
        },
    }
    labels, refs = exports.references(state)
    assert labels["a"] == "(Smith et al., 2024)"
    assert "Smith, J., Doe, J., & Tan, A. (2024)." in refs[0]
    assert "https://doi.org/10.1234/test" in refs[0]
    _, rich = exports.references(state, rich=True)
    assert "<i>Journal of Research</i>" in rich[0] and "<i>12</i>" in rich[0]
    paragraph = {
        "text": "Methods will be compared.",
        "citations": [{"paper_id": "a", "passage_id": "p"}],
    }
    assert (
        exports.paragraph_text(paragraph, labels, apa=True)
        == "Methods will be compared (Smith et al., 2024)."
    )
    state["approved_evidence"]["papers"].append(
        {"id": "b", "metadata": {"author": "Jane Adams", "year": 2023, "title": "Earlier methods"}}
    )
    state["sections"]["3.1"]["content"]["paragraphs"][0]["citations"].append({"paper_id": "b"})
    _, sorted_refs = exports.references(state)
    assert sorted_refs[0].startswith("Adams, J.") and sorted_refs[1].startswith("Smith, J.")
