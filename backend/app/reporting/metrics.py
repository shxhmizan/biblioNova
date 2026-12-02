"""Operational timings only: no research text, private instructions or credentials."""

from datetime import UTC, datetime

from sqlalchemy import select

from app.reporting.models import ReportJob


def seconds(start, end):
    def utc(value):
        value = datetime.fromisoformat(value) if isinstance(value, str) else value
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value

    return max(0, round((utc(end) - utc(start)).total_seconds(), 3))


def for_run(db, run):
    rows = db.scalars(select(ReportJob).where(ReportJob.project_id == run.project_id)).all()
    rows = [
        j for j in rows if (j.payload.get("run_id") or j.payload.get("autonomous_run_id")) == run.id
    ]
    phase = {"evidence": 0, "synthesis": 0, "writing": 0, "review": 0, "export": 0}
    coordinator = reported = estimated = tokens = retries = queue = 0
    tasks = []
    for job in rows:
        usage = job.usage or {}
        calls = usage.get("calls", [])
        queue += usage.get("queue_seconds") or job.payload.get("queue_seconds") or 0
        retries += max(0, job.attempts - 1)
        for call in calls:
            role = call.get("role")
            duration = call.get("duration_seconds", 0)
            coordinator += role in ("Action", "InterventionDecision")
            key = {
                "EvidenceMatrix": "synthesis",
                "LiteratureOutput": "evidence",
                "SectionContent": "writing",
                "ReviewDecision": "review",
            }.get(role)
            if key:
                phase[key] += duration
            if call.get("cost_usd") is not None:
                reported += call["cost_usd"]
            tokens += (call.get("prompt_tokens") or 0) + (call.get("completion_tokens") or 0)
        if usage.get("estimated_cost"):
            estimated += max(
                0, usage.get("cost_micros", 0) / 1e6 - sum(c.get("cost_usd") or 0 for c in calls)
            )
        phase["evidence"] += usage.get("evidence_seconds", 0)
        if job.kind == "export":
            phase["export"] += usage.get("latency_seconds", 0)
        tasks.append(
            {
                "job_id": job.id,
                "task": job.payload.get("dag_task"),
                "status": job.status,
                "attempts": job.attempts,
                "action": usage.get("action"),
                "section": usage.get("section"),
                "queue_seconds": usage.get("queue_seconds"),
                "duration_seconds": usage.get("latency_seconds"),
                "reservation_micros": usage.get("reservation_micros"),
                "charged_micros": usage.get("charged_micros", usage.get("cost_micros", 0)),
                "calls": calls,
            }
        )
    end = datetime.now(UTC) if run.status == "running" else run.updated_at
    return {
        "workflow_version": run.context.get("workflow_version", "legacy.v1"),
        "time_to_first_section_seconds": seconds(run.created_at, run.context["first_section_at"])
        if run.context.get("first_section_at")
        else None,
        "elapsed_seconds": seconds(run.created_at, end),
        "completed": run.status == "completed",
        "queue_worker_seconds": round(queue, 3),
        "phase_worker_seconds": {k: round(v, 3) for k, v in phase.items()},
        "coordinator_calls": coordinator,
        "coordinator_seconds": round(
            sum(
                c.get("duration_seconds", 0)
                for j in rows
                for c in (j.usage or {}).get("calls", [])
                if c.get("role") in ("Action", "InterventionDecision")
            ),
            3,
        ),
        "retries": retries,
        "token_usage": tokens,
        "calls_missing_token_usage": sum(
            c.get("prompt_tokens") is None or c.get("completion_tokens") is None
            for j in rows
            for c in (j.usage or {}).get("calls", [])
        ),
        "uncertain_charge_micros": sum(
            (j.usage or {}).get("charged_micros", 0)
            for j in rows
            if (j.usage or {}).get("billing_uncertain")
        ),
        "reported_cost_usd": reported,
        "estimated_unreported_cost_usd": estimated,
        "peak_dispatched_tasks": run.context.get("graph", {}).get("peak_dispatched", 0),
        "peak_running_tasks": run.context.get("graph", {}).get("peak_running", 0),
        "resumed_runs": run.context.get("graph", {}).get("resumes", 0),
        "failed_jobs": sum(j.status in ("failed", "billing_uncertain", "stale") for j in rows),
        "tasks": tasks,
    }
