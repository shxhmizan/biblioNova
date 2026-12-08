from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Brief(Strict):
    working_title: str = Field("", max_length=500)
    direction: str = Field("", max_length=4000)
    problem: str = Field("", max_length=6000)
    contribution: str = Field("", max_length=4000)
    research_questions: str = Field("", max_length=4000)
    objectives: str = Field("", max_length=4000)
    scope: str = Field("", max_length=4000)
    exclusions: str = Field("", max_length=4000)
    approach: str = Field("", max_length=6000)
    data_sources: str = Field("", max_length=4000)
    access_assumptions: str = Field("", max_length=4000)
    baselines: str = Field("", max_length=4000)
    metrics: str = Field("", max_length=4000)
    constraints: str = Field("", max_length=4000)
    language: str = Field("English", max_length=80)
    author: str = Field("", max_length=255)
    programme: str = Field("", max_length=255)
    institution: str = Field("Universiti Teknologi MARA", max_length=255)
    template: Literal["uitm-style-v1", "refined-thesis-v1"] = "uitm-style-v1"


CHAPTERS = {
    "1": (
        "Introduction",
        ["Background", "Problem statement", "Objectives", "Scope", "Significance", "Conclusion"],
    ),
    "2": (
        "Literature Review",
        [
            "Concepts and research themes",
            "Synthesis and comparison",
            "Related studies",
            "Limitations and candidate gap",
            "Proposed approach",
            "Conclusion",
        ],
    ),
    "3": (
        "Methodology",
        [
            "Research design and methodological rationale",
            "Research phases and procedures",
            "Data collection and preparation",
            "Evaluation and validation",
            "Conclusion",
        ],
    ),
}


def default_outline():
    return [
        {"id": f"{c}.{i}", "chapter": c, "title": t, "guidance": ""}
        for c, (_, titles) in CHAPTERS.items()
        for i, t in enumerate(titles, 1)
    ]


class OutlineItem(Strict):
    id: str = Field(pattern=r"^[1-3]\.[1-9][0-9]?$", max_length=5)
    chapter: Literal["1", "2", "3"]
    title: str = Field(min_length=1, max_length=200)
    guidance: str = Field("", max_length=2000)
    depends_on: list[str] = Field(default_factory=list, max_length=24)


class EditableOutlineItem(OutlineItem):
    purpose: str = Field("", max_length=1500)
    evidence_requirements: list[str] = Field(default_factory=list, max_length=8)
    source_ids: list[str] = Field(default_factory=list, max_length=12)
    essential_source_ids: list[str] = Field(default_factory=list, max_length=12)


class Citation(Strict):
    paper_id: str = Field(max_length=36)
    passage_id: str = Field(max_length=80)
    quote: str = Field(max_length=1000)


class Paragraph(Strict):
    text: str = Field(min_length=1, max_length=8000)
    kind: Literal[
        "author_statement", "interpretation", "user_decision", "proposed_work", "analysis_result"
    ]
    citations: list[Citation] = Field(default_factory=list, max_length=15)


class SectionContent(Strict):
    paragraphs: list[Paragraph] = Field(min_length=1, max_length=30)
    missing_evidence: list[str] = Field(default_factory=list, max_length=30)


class LiteratureNote(Strict):
    category: Literal["objectives", "methods", "datasets", "findings", "limitations", "future_work"]
    statement: str = Field(max_length=3000)
    kind: Literal["author_statement", "interpretation"]
    citation: Citation


class LiteratureOutput(Strict):
    notes: list[LiteratureNote] = Field(max_length=40)
    uncertainties: list[str] = Field(max_length=30)


class Recommendation(Strict):
    paper_id: str = Field(max_length=36)
    relevance: str = Field(max_length=2000)
    role: str = Field(max_length=500)
    section: str = Field(max_length=200)
    uncertainty: str = Field(max_length=1000)


class RecommendationOutput(Strict):
    recommendations: list[Recommendation] = Field(max_length=30)


class ReviewOutput(Strict):
    findings: list[str] = Field(max_length=40)


class CreateProject(Strict):
    analysis_id: str = Field(max_length=36)
    recommendation_index: int | None = Field(None, ge=0)
    direction: str = Field("", max_length=4000)


class EditProject(Strict):
    revision: int = Field(ge=1)
    brief: Brief | None = None
    outline: list[EditableOutlineItem] | None = Field(None, min_length=1, max_length=40)


class Approval(Strict):
    revision: int = Field(ge=1)
    stage: Literal["direction", "papers", "evidence", "brief", "outline", "review"]


class PaperDecision(Strict):
    revision: int = Field(ge=1)
    decision: Literal["include", "exclude", "undecided"]
    reason: str = Field("", max_length=2000)


class SectionEdit(Strict):
    revision: int = Field(ge=1)
    content: SectionContent


class SuggestionDecision(Strict):
    revision: int = Field(ge=1)
    job_id: str = Field(max_length=36)
    accept: bool


class Enqueue(Strict):
    revision: int = Field(ge=1)
    kind: Literal["recommend", "external_search", "notes", "section", "review", "export"]
    section_id: str | None = Field(None, max_length=5)
    paper_id: str | None = Field(None, max_length=36)
    query: str = Field("", max_length=300)
    format: Literal["pdf", "docx"] = "pdf"
    export_revision: int | None = Field(None, ge=1)
    consent: bool = False
    idempotency_key: str = Field(min_length=8, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")
