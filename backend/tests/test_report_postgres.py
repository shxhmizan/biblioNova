"""Opt-in real PostgreSQL locking test. Use ONLY an isolated migrated database."""

import os
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.auth import Actor, get_actor
from app.db import get_db
from app.main import app
from app.models import AnalysisSession
from app.reporting import jobs, provider
from app.reporting.models import ReportJob, ReportProject
from app.reporting.schemas import Brief

pytestmark = pytest.mark.skipif(
    not os.getenv("REPORT_TEST_DATABASE_URL"), reason="Isolated PostgreSQL DSN not supplied"
)


def test_concurrent_budget_reservations_and_worker_claims(monkeypatch):
    engine = create_engine(os.environ["REPORT_TEST_DATABASE_URL"])
    factory = sessionmaker(engine, expire_on_commit=False)

    def db_override():
        with factory() as db:
            yield db

    app.dependency_overrides[get_db] = db_override
    app.dependency_overrides[get_actor] = lambda: Actor(
        user_id="11111111-1111-4111-8111-111111111111"
    )
    monkeypatch.setattr(
        provider,
        "model_info",
        AsyncMock(return_value={"model": "test", "input_rate": 1e-6, "output_rate": 1e-6}),
    )
    monkeypatch.setattr(jobs.settings, "openrouter_api_key", "never-sent-test-key")
    with factory() as db:
        analysis = AnalysisSession(
            name="Isolated concurrency test",
            filename="fixture.bib",
            goal="Test",
            status="completed",
            raw_bib="",
            user_id="11111111-1111-4111-8111-111111111111",
        )
        db.add(analysis)
        db.flush()
        p = ReportProject(
            analysis_id=analysis.id,
            owner="user:" + analysis.user_id,
            budget_micros=100000,
            state={
                "brief": Brief(direction="retrieval").model_dump(),
                "approvals": {"evidence": {}, "outline": {}},
                "outline": [{"id": "1.1"}, {"id": "1.2"}],
                "sections": {},
            },
        )
        db.add(p)
        db.commit()
        pid = p.id
    try:

        def submit(n):
            with TestClient(app) as client:
                return client.post(
                    f"/report-projects/{pid}/jobs",
                    json={
                        "revision": 1,
                        "kind": "section",
                        "section_id": f"1.{n}",
                        "consent": True,
                        "idempotency_key": f"concurrent-key-{n}",
                    },
                ).status_code

        with ThreadPoolExecutor(2) as executor:
            statuses = list(executor.map(submit, [1, 2]))
        assert sorted(statuses) == [202, 409]
        with factory() as db:
            p = db.get(ReportProject, pid)
            assert p.reserved_micros == 77000
        with ThreadPoolExecutor(2) as executor:
            claimed = list(executor.map(lambda _: jobs.claim(factory), [1, 2]))
        assert len([c for c in claimed if c]) == 1
        # PostgreSQL enforces VARCHAR length; SQLite does not catch this regression.
        active = next(c for c in claimed if c)
        jobs.checkpoint(factory, *active, "Status " + "界" * 276)
        with factory() as db:
            label = db.get(ReportJob, active[0]).progress
            assert len(label) == 200 and label.startswith("Status ")
        # Process crash fencing and conservative billing survives a new worker.
        for c in claimed:
            if c:
                jobs.complete(
                    *c,
                    error=provider.ProviderFailure("Timeout; billing is uncertain"),
                    factory=factory,
                )
        with factory() as db:
            p = db.get(ReportProject, pid)
            assert p.spent_micros == 77000 and p.reserved_micros == 0
    finally:
        app.dependency_overrides.clear()
        with factory() as db:
            db.query(ReportJob).filter_by(project_id=pid).delete()
            p = db.get(ReportProject, pid)
            aid = p.analysis_id
            db.delete(p)
            db.flush()
            db.delete(db.get(AnalysisSession, aid))
            db.commit()
        engine.dispose()
