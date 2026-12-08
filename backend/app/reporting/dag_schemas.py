"""Untrusted planning/synthesis contracts; execution topology is compiled by the host."""

from typing import Literal

from pydantic import Field, model_validator

from app.reporting.autonomy_schemas import OutlinePlan, ResearchPlan, ReviewDecision
from app.reporting.schemas import CHAPTERS, Citation, OutlineItem, Paragraph, Strict

VERSION = "report-dag.v1"


class PlannedSection(OutlineItem):
    purpose: str = Field("", max_length=1500)
    evidence_requirements: list[str] = Field(default_factory=list, max_length=8)
    source_ids: list[str] = Field(default_factory=list, max_length=12)
    essential_source_ids: list[str] = Field(default_factory=list, max_length=12)


class Term(Strict):
    term: str = Field(min_length=1, max_length=100)
    definition: str = Field(min_length=1, max_length=500)


class GraphResearchPlan(ResearchPlan):
    terminology: list[Term] = Field(default_factory=list, max_length=24)
    source_selection_criteria: str = Field(
        "Relevance to the research question and available evidence", max_length=2000
    )
    unresolved_questions: list[str] = Field(default_factory=list, max_length=8)

    @model_validator(mode="after")
    def bounded(self):
        if any(len(q) > 1000 for q in self.unresolved_questions):
            raise ValueError("Unresolved questions exceed their bounds")
        return self


class GraphOutlinePlan(OutlinePlan):
    sections: list[PlannedSection] = Field(min_length=1, max_length=24)

    @model_validator(mode="after")
    def unique(self):
        if any(not s.purpose.strip() or not s.evidence_requirements for s in self.sections):
            raise ValueError("Each planned section needs a purpose and evidence requirements")
        ids = {s.id for s in self.sections}
        if len(ids) != len(self.sections):
            raise ValueError("Section IDs must be unique")
        if self.chapter_titles != [
            CHAPTERS[c][0] for c in sorted({s.chapter for s in self.sections})
        ] or any(not s.id.startswith(s.chapter + ".") for s in self.sections):
            raise ValueError("Invalid chapter titles or numbering")
        visited = set()
        nodes = {s.id: s for s in self.sections}

        def visit(key, path):
            if key not in nodes or key in path:
                raise ValueError("Unknown section dependency or cycle")
            if key in visited:
                return
            for parent in nodes[key].depends_on:
                visit(parent, path | {key})
            visited.add(key)

        for key in nodes:
            visit(key, set())
        return self


class Methodology(Strict):
    recommended_method: str = Field(min_length=1, max_length=300)
    rationale: str = Field(min_length=1, max_length=1500)
    alternatives: list[str] = Field(min_length=1, max_length=3)
    steps: list[str] = Field(min_length=2, max_length=8)
    data_collection: str = Field(min_length=1, max_length=1000)
    analysis: str = Field(min_length=1, max_length=1000)
    evaluation: str = Field(min_length=1, max_length=1000)
    limitations: list[str] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def bounded_labels(self):
        if any(not s.strip() or len(s) > 180 for s in self.steps):
            raise ValueError("Methodology steps must be short, nonempty infographic labels")
        if any(len(s) > 1000 for s in self.alternatives + self.limitations):
            raise ValueError("Methodology alternatives and limitations exceed their bounds")
        return self


class IntroductionSection(PlannedSection):
    chapter: Literal["1"] = "1"
    id: str = Field(pattern=r"^1\.[1-9][0-9]?$")


class LiteratureReviewSection(PlannedSection):
    chapter: Literal["2"] = "2"
    id: str = Field(pattern=r"^2\.[1-9][0-9]?$")


class MethodologySection(PlannedSection):
    chapter: Literal["3"] = "3"
    id: str = Field(pattern=r"^3\.[1-9][0-9]?$")


class DraftOutline(Strict):
    introduction: list[IntroductionSection] = Field(default_factory=list, max_length=12)
    literature_review: list[LiteratureReviewSection] = Field(default_factory=list, max_length=12)
    methodology: list[MethodologySection] = Field(default_factory=list, max_length=12)
    rationale: str = Field(max_length=1000)

    def as_outline(self):
        sections = self.introduction + self.literature_review + self.methodology
        return GraphOutlinePlan(
            sections=[s.model_dump() for s in sections],
            chapter_titles=[CHAPTERS[c][0] for c in sorted({s.chapter for s in sections})],
            rationale=self.rationale,
        )

    @model_validator(mode="after")
    def valid_outline(self):
        self.as_outline()
        return self


class DraftPlan(Strict):
    research: GraphResearchPlan
    outline: DraftOutline
    methodology: Methodology


class ParagraphFinding(Strict):
    section_id: str = Field(pattern=r"^[123]\.[1-9][0-9]?$")
    paragraph_index: int = Field(ge=0, le=29)
    reason: str = Field(min_length=1, max_length=1000)


class DraftReview(ReviewDecision):
    paragraph_findings: list[ParagraphFinding] = Field(default_factory=list, max_length=24)


class ParagraphEdit(Strict):
    paragraph_index: int = Field(ge=0, le=29)
    paragraph: Paragraph


class ParagraphEdits(Strict):
    edits: list[ParagraphEdit] = Field(min_length=1, max_length=30)


class Support(Citation):
    quote: str = Field(min_length=1, max_length=240)


class Finding(Strict):
    kind: Literal[
        "observation",
        "agreement",
        "contradiction",
        "method_difference",
        "context_difference",
        "supported_limitation",
        "candidate_gap",
    ]
    statement: str = Field(min_length=1, max_length=800)
    qualification: str = Field("", max_length=500)
    citations: list[Support] = Field(min_length=1, max_length=3)

    @model_validator(mode="after")
    def traceable(self):
        if (
            self.kind in ("agreement", "contradiction", "method_difference", "context_difference")
            and len({c.paper_id for c in self.citations}) < 2
        ):
            raise ValueError("Comparative findings require at least two sources")
        if self.kind == "candidate_gap" and not self.qualification.strip():
            raise ValueError("Candidate gaps must state their evidence limits")
        return self


class EvidenceMatrix(Strict):
    findings: list[Finding] = Field(max_length=6)
    missing_information: list[str] = Field(default_factory=list, max_length=12)


class InterventionDecision(Strict):
    decision: Literal["clarify", "continue_limited", "retry_task", "stop"]
    reason: str = Field(min_length=1, max_length=1000)
    question: str = Field("", max_length=1000)
    exclude_sources: list[str] = Field(default_factory=list, max_length=12)
    task_ids: list[str] = Field(default_factory=list, max_length=2)


class Task(Strict):
    id: str = Field(pattern=r"^[a-z][a-z0-9_.:-]{0,79}$")
    kind: Literal[
        "map_source",
        "synthesize",
        "write_section",
        "review_section",
        "consistency",
        "export",
        "finish",
        "intervene",
        "existing_section",
        "figure",
    ]
    section_id: str = Field("", pattern=r"^(?:[123]\.[1-9][0-9]?)?$")
    source_ids: list[str] = Field(default_factory=list, max_length=12)
    depends_on: list[str] = Field(default_factory=list, max_length=200)
    optional_inputs: list[str] = Field(default_factory=list, max_length=12)
    input_hash: str = Field(min_length=64, max_length=64)


class ExecutionPlan(Strict):
    version: Literal["report-dag.v1"] = VERSION
    revision: int = Field(ge=1)
    tasks: list[Task] = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def valid(self):
        graph = {t.id: t for t in self.tasks}
        if len(graph) != len(self.tasks):
            raise ValueError("Task IDs must be unique")
        visited = set()

        def visit(key, path):
            if key not in graph or key in path:
                raise ValueError("Invalid dependency reference or cycle")
            if key in visited:
                return
            for parent in graph[key].depends_on + graph[key].optional_inputs:
                visit(parent, path | {key})
            visited.add(key)

        for key in graph:
            visit(key, set())
        return self
