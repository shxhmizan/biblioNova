"""Run the same failure/overlap scenarios against a disposable PostgreSQL database."""

import os

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from tests.test_report_autonomy import agent  # noqa: F401
from tests.test_report_parallel import (  # noqa: F401
    test_parallel_fencing_and_independent_results,
    test_parallel_overlap_and_progressive_save,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("REPORT_TEST_DATABASE_URL"), reason="Isolated PostgreSQL DSN not supplied"
)


@pytest.fixture
def db_session_factory():
    engine = create_engine(os.environ["REPORT_TEST_DATABASE_URL"])
    if engine.url.database != "report_parallel_validation_20261201":
        pytest.fail("This destructive fixture requires its dedicated disposable database")
    Base.metadata.create_all(engine)
    yield sessionmaker(engine)
    Base.metadata.drop_all(engine)
    engine.dispose()


def test_multiple_worker_claims_and_atomic_section_budget(client, db_session_factory, agent):  # noqa: F811
    from concurrent.futures import ThreadPoolExecutor

    from app.reporting import jobs, provider
    from app.reporting.models import ReportProject
    from tests.test_report_parallel import prepare_pair

    p, _ = prepare_pair(client, db_session_factory)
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
