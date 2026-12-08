"""Explicit opt-in autonomous evaluation, only against a disposable local database.

Never imported by the app or normal test suite. The source session is clearly a
fixture, not a claim that a bibliometric analysis was executed.
"""

import argparse
import asyncio
import json
import os
from pathlib import Path
from uuid import uuid4

from sqlalchemy import create_engine, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.auth import Actor
from app.config import settings
from app.models import AnalysisSession
from app.reporting import autonomy, domain, jobs, provider
from app.reporting.autonomy_schemas import StartRun
from app.reporting.models import ReportJob, ReportProject, ReportRun
from app.reporting.schemas import CreateProject
from mcp_servers.bibtex_parser.parsing import parse_bibtex


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-paid", action="store_true")
    parser.add_argument("--max-cost-usd", type=float, default=0.02)
    parser.add_argument("--bibtex", required=True)
    args = parser.parse_args()
    if not args.allow_paid or not 0 < args.max_cost_usd <= 0.02:
        parser.error("Explicit --allow-paid and a report budget in (0, 0.02] are required")
    settings.report_spending_limit_enabled = True
    url = make_url(os.environ.get("REPORT_TEST_DATABASE_URL", "sqlite://"))
    if url.host not in ("localhost", "127.0.0.1") or url.database != "report_validation":
        parser.error(
            "REPORT_TEST_DATABASE_URL must name a migrated disposable local "
            "report_validation database"
        )
    path = Path(args.bibtex)
    if path.stat().st_size > 2000000:
        parser.error("BibTeX sample is too large (2 MB limit)")
    parsed = parse_bibtex(path.read_text())
    if not parsed["records"]:
        parser.error("No valid source records")
    factory = sessionmaker(create_engine(url))
    actor = Actor(user_id=str(uuid4()))
    roles = {
        "coordinator": settings.report_coordinator_model,
        "writer": settings.report_writer_model,
        "literature": settings.report_literature_model,
        "review": settings.report_review_model,
    }
    catalog = {}
    for model in set(roles.values()):
        catalog[model] = await provider.model_info(model)
    infos = {role: catalog[model] for role, model in roles.items()}
    if max(provider.estimate(v) for v in infos.values()) * 2 > args.max_cost_usd * 1e6:
        parser.error(
            "Conservative action reservation exceeds this cap; reduce "
            "REPORT_MAX_OUTPUT_TOKENS or input limit"
        )
    with factory() as db:
        if db.scalar(
            select(ReportJob)
            .where(ReportJob.status.in_(["queued", "running", "retry_wait"]))
            .limit(1)
        ):
            parser.error("Isolated database must have no pending jobs before the evaluation")
        analysis = AnalysisSession(
            name="Opt-in autonomous writing validation fixture (not analyzed)",
            filename="permitted-sample.bib",
            goal="Validate autonomous research-writing execution",
            status="completed",
            raw_bib=path.read_text(),
            user_id=actor.user_id,
            parsed_records=parsed["records"],
            corpus_stats={"valid_count": parsed["valid_count"]},
        )
        db.add(analysis)
        db.flush()
        project = domain.create_project(
            db, actor, CreateProject(analysis_id=analysis.id, direction="Reliable agentic AI")
        )
        project.budget_micros = int(args.max_cost_usd * 1e6)
        run = autonomy.start(
            db,
            project,
            StartRun(
                revision=1,
                request_key="opt-in-" + uuid4().hex,
                text=(
                    "Write a compact future-study proposal about reliable agentic AI "
                    "using only this corpus. Select relevant sources and retrieve their "
                    "evidence. Use exactly one substantial section per chapter, roughly "
                    "150–220 words each. Include a proposed methodology diagram. "
                    "Disclose abstract-only limitations. Validate each section and "
                    "prepare DOCX."
                ),
                consent=True,
            ),
            infos,
        )
        db.commit()
        pid = project.id
        rid = run.id
    for _ in range(80):
        claimed = jobs.claim(factory)
        if not claimed:
            break
        with factory() as db:
            if db.get(ReportJob, claimed[0]).project_id != pid:
                raise RuntimeError(
                    "Another process introduced unrelated work; stop this isolated evaluation"
                )
        await jobs.run_claim(claimed, factory)
        with factory() as db:
            if db.get(ReportRun, rid).status != "running":
                break
    with factory() as db:
        p = db.get(ReportProject, pid)
        r = db.get(ReportRun, rid)
        records = db.scalars(select(ReportJob).where(ReportJob.project_id == pid)).all()
        summary = {
            "project_id": pid,
            "status": r.status,
            "model_roles": roles,
            "sections": len(p.state["sections"]),
            "export_file_id": r.context.get("file_id"),
            "charged_usd": p.spent_micros / 1e6,
            "reserved_usd": p.reserved_micros / 1e6,
            "budget_usd": p.budget_micros / 1e6,
            "jobs": [
                {"id": j.id, "kind": j.kind, "status": j.status, "error": j.error, "usage": j.usage}
                for j in records
            ],
        }
        print(json.dumps(summary, indent=2))
        if r.status != "completed" or not r.context.get("file_id"):
            raise SystemExit(
                "Evaluation did not complete; saved work and billing details remain "
                "in the isolated database"
            )


if __name__ == "__main__":
    asyncio.run(main())
