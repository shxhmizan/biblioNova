"""Private preview/lease/disconnect checks on disposable PostgreSQL."""
import os

import pytest

from tests.test_report_autonomy import agent  # noqa: F401
from tests.test_report_parallel_postgres import db_session_factory  # noqa: F401
from tests.test_report_streaming import (  # noqa: F401
    test_disconnect_does_not_cancel_durable_work,
    test_preview_is_private_ephemeral_and_fenced,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("REPORT_TEST_DATABASE_URL"), reason="Isolated PostgreSQL DSN not supplied"
)
