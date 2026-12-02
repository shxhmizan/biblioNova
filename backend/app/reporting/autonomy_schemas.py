"""Untrusted model proposals are validated again against server-side capabilities."""

import re
from typing import Literal

from pydantic import Field, model_validator

from app.reporting.schemas import Brief, OutlineItem, Strict


class StartRun(Strict):
    revision: int = Field(ge=1)
    text: str = Field(min_length=1, max_length=6000)
    request_key: str = Field(min_length=8, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")
    consent: bool = False
    external_search: bool = False
    focus_section: str | None = Field(None, pattern=r"^[1-2]\.[1-9][0-9]?$", max_length=5)


class AnswerQuestion(Strict):
    revision: int = Field(ge=1)
    answer: str = Field("", max_length=6000)
    choose_for_me: bool = False


class Action(Strict):
    action: Literal[
        "inspect_analysis",
        "search_corpus",
        "get_paper_content",
        "get_paper_metadata",
        "search_evidence",
        "get_source_passage",
        "search_external_papers",
        "select_papers",
        "plan_brief",
        "prepare_notes",
        "plan_outline",
        "draft_section",
        "revise_section",
        "plan_figure",
        "validate",
        "clarify",
        "answer",
        "export",
        "finish",
        "change_direction",
    ]
    summary: str = Field(max_length=300)
    query: str = Field("", max_length=300)
    paper_ids: list[str] = Field(default_factory=list, max_length=12)
    passage_id: str = Field("", max_length=80)
    section_id: str = Field("", pattern=r"^(?:[1-2]\.[1-9][0-9]?)?$", max_length=5)
    question: str = Field("", max_length=1000)
    optional: bool = False
    suggestions: list[str] = Field(default_factory=list, max_length=3)


class ResearchPlan(Strict):
    brief: Brief
    assumptions: list[str] = Field(max_length=12)

    @model_validator(mode="after")
    def substantive(self):
        required = (
            "working_title",
            "problem",
            "contribution",
            "objectives",
            "scope",
            "exclusions",
            "approach",
            "data_sources",
            "access_assumptions",
            "baselines",
            "metrics",
            "constraints",
        )
        if any(not getattr(self.brief, key).strip() for key in required):
            raise ValueError(
                "Research planning must resolve required fields or disclose their limits"
            )
        return self


class OutlinePlan(Strict):
    sections: list[OutlineItem] = Field(min_length=2, max_length=24)
    chapter_titles: list[str] = Field(min_length=2, max_length=2)
    rationale: str = Field(max_length=1000)

    @model_validator(mode="after")
    def unique(self):
        if len({s.id for s in self.sections}) != len(self.sections):
            raise ValueError("Section IDs must be unique")
        if {s.chapter for s in self.sections} != {"1", "2"}:
            raise ValueError(
                "New reports support Chapter 1 Introduction and Chapter 2 Literature Review only"
            )
        if any(not s.id.startswith(s.chapter + ".") for s in self.sections):
            raise ValueError("Section numbering must match its chapter")
        if self.chapter_titles != ["Introduction", "Literature Review"]:
            raise ValueError("Chapter titles must be Introduction and Literature Review")
        validate_dependencies([s.model_dump() for s in self.sections])
        return self


def section_dependencies(item, outline):
    dependencies = set(item.get("depends_on", []))
    summary = re.search(r"conclusion|summary", item["title"], re.I)
    synthesis = re.search(r"synthesis|comparison", item["title"], re.I)
    if summary or synthesis:
        excluded = r"conclusion|summary" if summary else r"conclusion|summary|synthesis|comparison"
        dependencies.update(
            s["id"]
            for s in outline
            if s["chapter"] == item["chapter"]
            and s["id"] != item["id"]
            and not re.search(excluded, s["title"], re.I)
        )
    return dependencies


def validate_dependencies(sections):
    graph = {s["id"]: section_dependencies(s, sections) for s in sections}
    visited = set()

    def visit(key, path):
        if key in path or key not in graph:
            raise ValueError("Outline dependencies must exist and contain no cycles")
        if key in visited:
            return
        for dependency in graph[key]:
            visit(dependency, path | {key})
        visited.add(key)

    for key in graph:
        visit(key, set())


class Diagram(Strict):
    title: str = Field(max_length=150)
    kind: Literal["proposed_methodology", "proposed_architecture"]
    nodes: list[str] = Field(min_length=2, max_length=8)
    caption: str = Field(max_length=700)
    section_id: str = Field(pattern=r"^[1-2]\.[1-9][0-9]?$", max_length=5)


class ReviewDecision(Strict):
    findings: list[str] = Field(max_length=12)
    revise_sections: list[str] = Field(max_length=2)
