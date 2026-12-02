"""DAG regressions against a dedicated disposable PostgreSQL database only."""

# ruff: noqa: F401,F811
import os
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.reporting import jobs, provider
from app.reporting.models import ReportProject
from tests.test_report_autonomy import agent
from tests.test_report_dag import (
    advance_to_writing,
    graph_agent,
    prepare_graph,
    test_bounded_targeted_correction_is_acyclic_and_preserves_other_section,
    test_budget_failure_does_not_discard_running_paid_sibling,
    test_late_results_edits_resume_and_partial_success,
    test_overlapping_writers_and_progressive_results,
    test_parallel_source_map_failure_keeps_successful_evidence,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("REPORT_DAG_TEST_DATABASE_URL"), reason="Isolated DAG PostgreSQL DSN not supplied"
)


@pytest.fixture
def db_session_factory():
    engine = create_engine(os.environ["REPORT_DAG_TEST_DATABASE_URL"])
    if engine.url.database != "report_dag_validation_20261202":
        pytest.fail("DAG tests require their exact disposable database")
    Base.metadata.create_all(engine)
    yield sessionmaker(engine)
    Base.metadata.drop_all(engine)
    engine.dispose()


def test_dag_atomic_budget_reservation_multiple_workers(client, db_session_factory, graph_agent):
    p, run = prepare_graph(client, db_session_factory)
    advance_to_writing(db_session_factory, run)
    with ThreadPoolExecutor(2) as executor:
        claims = list(executor.map(lambda _: jobs.claim(db_session_factory), range(2)))
    assert all(claims) and claims[0][0] != claims[1][0]
    assert jobs.claim(db_session_factory) is None
    with db_session_factory() as db:
        row = db.get(ReportProject, p["id"])
        row.budget_micros = row.spent_micros + 100
        db.commit()

    def reserve(claim):
        try:
            jobs.reserve_provider_call(db_session_factory, *claim, 80, {})
            return "reserved"
        except provider.ProviderFailure:
            return "budget_wait"

    with ThreadPoolExecutor(2) as executor:
        results = list(executor.map(reserve, claims))
    assert sorted(results) == ["budget_wait", "reserved"]
    with db_session_factory() as db:
        row = db.get(ReportProject, p["id"])
        assert row.reserved_micros == 80
        assert row.spent_micros + row.reserved_micros <= row.budget_micros
