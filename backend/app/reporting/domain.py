"""Programmed approval checkpoints, provenance, revisioning and evidence validation."""

import hashlib
import json
import re
from copy import deepcopy
from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import select

from app.auth import Actor
from app.models import AnalysisResult, AnalysisSession
from app.reporting.models import ReportPaper, ReportPassage, ReportProject, ReportRevision
from app.reporting.schemas import Brief, SectionContent, default_outline

APPROVALS = ["direction", "papers", "evidence", "brief", "outline", "review"]


def owner_key(actor: Actor) -> str:
    if actor.user_id:
        return "user:" + actor.user_id
    if actor.guest_hash:
        return "guest:" + actor.guest_hash
    raise HTTPException(401, "Sign in or start a guest workspace")


def owner_keys(actor):
    keys = [owner_key(actor)]
    if actor.user_id and actor.guest_hash:
        keys.append("guest:" + actor.guest_hash)
    return keys


def owned_analysis(db, actor: Actor, analysis_id: str):
    row = db.get(AnalysisSession, analysis_id)
    if row and (
        (actor.user_id and row.user_id == actor.user_id)
        or (not row.user_id and actor.guest_hash and row.guest_token_hash == actor.guest_hash)
    ):
        return row
    raise HTTPException(404, "Analysis not found")


def project_for(db, actor: Actor, project_id: str, lock=False):
    stmt = select(ReportProject).where(
        ReportProject.id == project_id, ReportProject.owner.in_(owner_keys(actor))
    )
    if lock:
        stmt = stmt.with_for_update()
    row = db.scalar(stmt)
    if row is None:
        raise HTTPException(404, "Report project not found")
    return row


def check_revision(project, revision):
    if project.revision != revision:
        raise HTTPException(
            409,
            {
                "message": "Draft changed. Reload before saving.",
                "current_revision": project.revision,
            },
        )


def save_revision(db, project, state):
    project.state = deepcopy(state)
    project.revision += 1
    project.updated_at = datetime.now(UTC)
    db.add(
        ReportRevision(project_id=project.id, revision=project.revision, snapshot=deepcopy(state))
    )
    db.flush()


def invalidate(state, from_stage):
    for stage in APPROVALS[APPROVALS.index(from_stage) :]:
        state["approvals"].pop(stage, None)
    state.pop("user_review", None)
    state.pop("technical_validation", None)
    for section in state.get("sections", {}).values():
        section["needs_review"] = True
    state["stage"] = from_stage


def identity(metadata):
    doi = str(metadata.get("doi") or "").strip().lower()
    doi = re.sub(r"^https?://(?:dx\.)?doi\.org/|^doi:\s*", "", doi).rstrip(" .")
    if doi:
        value = "doi:" + doi
    elif metadata.get("source_id"):
        value = str(metadata.get("source", "provider")) + ":" + str(metadata["source_id"])
    else:
        # Require author AND year before cautiously matching title-only records.
        title = re.sub(r"\W+", " ", str(metadata.get("title", "")).casefold()).strip()
        author = str(metadata.get("author") or metadata.get("authors") or "")
        value = f"metadata:{title}|{author.casefold()}|{metadata.get('year') or ''}"
        if not title or not author or not metadata.get("year"):
            value += "|" + str(metadata.get("id", ""))
    return hashlib.sha256(value.encode()).hexdigest()


def add_paper(db, project, metadata, provenance):
    key = identity(metadata)
    existing = db.scalar(
        select(ReportPaper).where(ReportPaper.project_id == project.id, ReportPaper.identity == key)
    )
    if existing:
        return existing
    if (
        len(
            db.scalars(
                select(ReportPaper.id).where(ReportPaper.project_id == project.id).limit(100)
            ).all()
        )
        >= 100
    ):
        raise ValueError(
            "Paper collection limit reached; create another proposal for a different collection"
        )
    paper = ReportPaper(
        project_id=project.id, identity=key, metadata_json=metadata, provenance=provenance, notes={}
    )
    db.add(paper)
    db.flush()
    abstract = str(metadata.get("abstract") or "").strip()[:30000]
    if abstract:
        digest = hashlib.sha256(abstract.encode()).hexdigest()
        db.add(
            ReportPassage(
                id=f"{paper.id}:abstract",
                project_id=project.id,
                paper_id=paper.id,
                document_hash=digest,
                page_index=None,
                section="Abstract",
                text=abstract,
            )
        )
        paper.evidence_level = "abstract_only"
    return paper


def create_project(db, actor, body):
    analysis = owned_analysis(db, actor, body.analysis_id)
    if analysis.status != "completed":
        raise HTTPException(409, "Complete an analysis before creating a report")
    from app.config import settings

    direction = body.direction
    recommendation = None
    if body.recommendation_index is not None:
        result = db.scalar(
            select(AnalysisResult).where(
                AnalysisResult.session_id == analysis.id,
                AnalysisResult.agent_name == "research_advisor",
            )
        )
        recs = (result.result_json if result else {}).get("recommendations", [])
        if body.recommendation_index >= len(recs):
            raise HTTPException(422, "Recommendation not found")
        recommendation = recs[body.recommendation_index]
        direction = recommendation.get("topic", "")
    brief = Brief(
        direction=direction,
        working_title=direction,
        approach=(recommendation or {}).get("suggested_methodology", ""),
    ).model_dump()
    project = ReportProject(
        analysis_id=analysis.id,
        owner=owner_key(actor),
        budget_micros=int(settings.report_max_cost_usd * 1000000),
        state={
            "type": "research_proposal",
            "stage": "direction",
            "brief": brief,
            "analysis_name": analysis.name,
            "recommendation": recommendation,
            "approvals": {},
            "outline": default_outline(),
            "sections": {},
            "recommendations": [],
            "findings": [],
            "template_version": "refined-thesis-v1",
            "citation_style": "apa-7",
        },
    )
    db.add(project)
    db.flush()
    db.add(ReportRevision(project_id=project.id, revision=1, snapshot=deepcopy(project.state)))
    # Corpus lives on the analysis; the project copies only selected or recommended records.
    return project


def paper_out(p):
    return {
        "id": p.id,
        "metadata": p.metadata_json,
        "provenance": p.provenance,
        "decision": p.decision,
        "reason": p.reason,
        "evidence_level": p.evidence_level,
        "extraction_status": p.extraction_status,
        "extraction_error": p.extraction_error,
        "document_id": p.document_id,
        "notes": p.notes,
    }


def snapshot_evidence(db, project):
    papers = db.scalars(
        select(ReportPaper).where(
            ReportPaper.project_id == project.id, ReportPaper.decision == "include"
        )
    ).all()
    ids = [p.id for p in papers]
    passages = (
        db.scalars(
            select(ReportPassage)
            .where(ReportPassage.project_id == project.id, ReportPassage.paper_id.in_(ids))
            .order_by(ReportPassage.id)
        ).all()
        if ids
        else []
    )
    active_hashes = {}
    from app.reporting.models import ReportFile

    for paper in papers:
        if paper.document_id:
            file = db.get(ReportFile, paper.document_id)
            if file:
                active_hashes[paper.id] = file.content_hash
    passages = [
        p
        for p in passages
        if p.page_index is None or p.document_hash == active_hashes.get(p.paper_id)
    ]
    return {
        "papers": [paper_out(p) for p in papers],
        "passages": [
            {
                "id": p.id,
                "paper_id": p.paper_id,
                "page_index": p.page_index,
                "section": p.section,
                "text": p.text,
                "document_hash": p.document_hash,
            }
            for p in passages
        ],
    }


def approve(db, project, stage):
    state = deepcopy(project.state)
    index = APPROVALS.index(stage)
    if index and APPROVALS[index - 1] not in state["approvals"]:
        raise HTTPException(409, f"Approve {APPROVALS[index - 1]} first")
    if stage == "direction" and not state["brief"]["direction"].strip():
        raise HTTPException(422, "Choose a research direction")
    if stage in ("papers", "evidence"):
        evidence = snapshot_evidence(db, project)
        if not evidence["papers"]:
            raise HTTPException(422, "Include at least one paper")
        if stage == "evidence" and any(
            p["extraction_status"] == "queued" for p in evidence["papers"]
        ):
            raise HTTPException(409, "Wait for extraction to finish")
        # Revisions retain immutable IDs and metadata, not repeated full-document text.
        state["approved_evidence"] = evidence | {
            "passages": [
                {k: v for k, v in passage.items() if k != "text"}
                for passage in evidence["passages"]
            ]
        }
    if stage == "brief":
        required = [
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
        ]
        missing = [k for k in required if not state["brief"][k].strip()]
        if missing:
            raise HTTPException(
                422,
                "Specify these decisions (or explain why not applicable): " + ", ".join(missing),
            )
    if stage == "review":
        if {s["id"] for s in state["outline"]} - set(state["sections"]):
            raise HTTPException(409, "Write or accept every outlined section first")
        if any(state["sections"][s["id"]].get("needs_review") for s in state["outline"]):
            raise HTTPException(409, "Review and save sections affected by upstream changes")
        findings = validate_project(state, resolve_evidence(db, project, state))
        if any(f["severity"] == "error" for f in findings):
            raise HTTPException(422, "Resolve citation errors before approving export")
        state["findings"] = findings
    state["approvals"][stage] = {"revision": project.revision, "at": datetime.now(UTC).isoformat()}
    state["stage"] = APPROVALS[index + 1] if index + 1 < len(APPROVALS) else "export"
    if stage == "outline":
        state["stage"] = "drafting"
    save_revision(db, project, state)


def validate_content(content, evidence, brief=None, analysis_numbers=None):
    findings = []
    papers = {p["id"]: p for p in evidence.get("papers", [])}
    passages = {p["id"]: p for p in evidence.get("passages", [])}
    for i, paragraph in enumerate(SectionContent.model_validate(content).paragraphs):

        def add(severity, code, message, paragraph_index=i):
            findings.append(
                {
                    "severity": severity,
                    "code": code,
                    "paragraph": paragraph_index,
                    "message": message,
                }
            )

        support = []
        for ref in paragraph.citations:
            passage = passages.get(ref.passage_id)
            if ref.paper_id not in papers or not passage or passage["paper_id"] != ref.paper_id:
                add(
                    "error",
                    "invalid_citation",
                    "Citation must reference an approved source and passage.",
                )
                continue
            if not ref.quote.strip() or ref.quote not in passage["text"]:
                add(
                    "error",
                    "invalid_quote",
                    "Supporting quote does not occur verbatim in the passage.",
                )
            support.append(passage["text"])
        if paragraph.kind in ("author_statement", "interpretation") and not paragraph.citations:
            add(
                "warning",
                "unsupported_claim",
                "No supporting passage: review or disclose missing evidence.",
            )
        if paragraph.kind == "analysis_result":
            add(
                "warning",
                "analysis_claim",
                "Check this claim against the stored analysis; a paper citation is insufficient.",
            )
        numeric_text = paragraph.text
        for ref in paragraph.citations:
            numeric_text = numeric_text.replace(ref.paper_id, "").replace(ref.passage_id, "")
        numbers = re.findall(r"\b\d+(?:\.\d+)?%?", numeric_text)
        allowed = " ".join(support)
        if paragraph.kind in ("user_decision", "proposed_work"):
            allowed += " " + json.dumps(brief or {})
        if paragraph.kind == "analysis_result":
            allowed = " ".join(analysis_numbers or [])
        supported_numbers = set(re.findall(r"\b\d+(?:\.\d+)?%?", allowed))
        if numbers and any(n not in supported_numbers for n in numbers):
            add(
                "warning",
                "numerical_claim",
                "A number is absent from the cited evidence or approved brief; verify it.",
            )
        if re.search(
            r"\b(we (conducted|recruited|achieved|evaluated)|participants were|"
            r"ethics approval was|results demonstrated)\b",
            paragraph.text,
            re.I,
        ):
            add("warning", "completed_work", "Proposal may describe unperformed work as completed.")
        if paragraph.kind == "user_decision" and not brief:
            add("warning", "decision", "Compare this decision with the approved research brief.")
    return findings


def validate_project(state, evidence=None):
    findings = []
    active_ids = {s["id"] for s in state["outline"]}
    for section, value in state.get("sections", {}).items():
        if section not in active_ids:
            continue
        if value.get("needs_review"):
            findings.append(
                {
                    "section": section,
                    "severity": "warning",
                    "code": "upstream_change",
                    "message": (
                        "This section needs review after a change "
                        "to its research context or evidence."
                    ),
                }
            )
        findings.extend(
            {"section": section, **f}
            for f in validate_content(
                value["content"],
                evidence or state.get("approved_evidence", {}),
                state["brief"],
                state.get("analysis_numbers", []),
            )
        )
    findings.append(
        {
            "severity": "notice",
            "code": "advisory",
            "message": (
                "Valid IDs and matching quotes do not prove claim support. Review "
                "synthesis, objectives, scope and methods manually; LLM review is advisory."
            ),
        }
    )
    return findings


def resolve_evidence(db, project, state=None):
    manifest = (state or project.state).get("approved_evidence", {"papers": [], "passages": []})
    ids = [p["id"] for p in manifest["passages"]]
    rows = (
        db.scalars(
            select(ReportPassage).where(
                ReportPassage.project_id == project.id, ReportPassage.id.in_(ids)
            )
        ).all()
        if ids
        else []
    )
    return manifest | {
        "passages": [
            {
                "id": p.id,
                "paper_id": p.paper_id,
                "text": p.text,
                "page_index": p.page_index,
                "section": p.section,
                "document_hash": p.document_hash,
            }
            for p in rows
        ]
    }


def corpus_digest(records):
    return hashlib.sha256(json.dumps(records or [], sort_keys=True).encode()).hexdigest()


def check_corpus_version(project, analysis):
    original = project.state.get("analysis_corpus_hash")
    if original and original != corpus_digest(analysis.parsed_records):
        raise HTTPException(
            409,
            (
                "The source corpus changed. Existing approved literature is preserved; "
                "create a new proposal to select from the changed corpus."
            ),
        )


def numeric_evidence(value):
    values = set()

    def walk(item):
        if isinstance(item, dict):
            for v in item.values():
                walk(v)
        elif isinstance(item, list):
            for v in item:
                walk(v)
        elif isinstance(item, (int, float)) and not isinstance(item, bool):
            values.add(str(item))

    walk(value)
    return sorted(values)[:5000]
