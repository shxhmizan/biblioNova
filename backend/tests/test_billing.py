import hashlib
import hmac
import json
import time
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException

from app.auth import Actor, get_actor
from app.billing import effective_plan, next_reset, reserve, voucher_hash, week_key
from app.config import settings
from app.main import app
from app.models import BillingAccount, BillingEvent, BillingUsage, PlanVoucher
from app.routers import billing

USER = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"


def seed(factory, code="BN-RES-TEST-CODE-12345", plan="researcher"):
    with factory() as db:
        db.add(
            PlanVoucher(
                code_hash=voucher_hash(code),
                plan=plan,
                days=30,
                redeem_before=datetime.now(UTC) + timedelta(days=10),
            )
        )
        db.commit()
    return code


def test_default_plan_and_checkout_disabled(client, monkeypatch):
    monkeypatch.setattr(settings, "stripe_secret_key", "")
    data = client.get("/billing/status").json()
    assert data["plan"] == "explorer"
    assert data["limits"]["analyses"] == 3
    assert data["used"] == {"analyses": 0, "reports": 0}
    assert client.post("/billing/checkout", json={"plan": "lab"}).status_code == 503
    assert client.post("/billing/checkout", json={"plan": "fake"}).status_code == 422


def test_voucher_immediately_grants_plan_once(client, db_session_factory):
    code = seed(db_session_factory)
    data = client.post("/billing/redeem", json={"code": f" {code.lower()} "}).json()
    assert data["plan"] == "researcher"
    assert data["source"] == "voucher"
    assert data["limits"]["papers"] == 1000
    end = datetime.fromisoformat(data["expires_at"])
    assert timedelta(days=29) < end - datetime.now(UTC) <= timedelta(days=30)
    assert client.post("/billing/redeem", json={"code": code}).status_code == 400
    app.dependency_overrides[get_actor] = lambda: Actor(user_id=OTHER)
    assert client.post("/billing/redeem", json={"code": code}).status_code == 400
    assert client.get("/billing/status").json()["plan"] == "explorer"


def test_no_stacking_and_lab_upgrade(client, db_session_factory):
    first = seed(db_session_factory)
    second = seed(db_session_factory, code="BN-RES-OTHER-TEST-CODE")
    lab = seed(db_session_factory, code="BN-LAB-OTHER-TEST-CODE", plan="lab")
    assert client.post("/billing/redeem", json={"code": first}).status_code == 200
    assert client.post("/billing/redeem", json={"code": second}).status_code == 409
    assert client.post("/billing/redeem", json={"code": lab}).json()["plan"] == "lab"
    assert client.post("/billing/redeem", json={"code": second}).status_code == 409
    with db_session_factory() as db:
        assert db.get(PlanVoucher, voucher_hash(second)).claimed_by is None


def test_expired_voucher_and_guest_cannot_redeem(client, db_session_factory):
    code = seed(db_session_factory)
    with db_session_factory() as db:
        db.get(PlanVoucher, voucher_hash(code)).redeem_before = datetime.now(UTC) - timedelta(
            days=1
        )
        db.commit()
    assert client.post("/billing/redeem", json={"code": code}).status_code == 400
    app.dependency_overrides[get_actor] = lambda: Actor(guest_hash="a" * 64)
    assert client.post("/billing/redeem", json={"code": code}).status_code == 401
    assert client.post("/billing/checkout", json={"plan": "lab"}).status_code == 401


def test_redemption_rate_limit_persists_failed_guesses(client):
    for _ in range(20):
        assert client.post("/billing/redeem", json={"code": "invalid-code"}).status_code == 400
    assert client.post("/billing/redeem", json={"code": "invalid-code"}).status_code == 429


def test_quota_reservation_rollback_and_reset(db_session_factory):
    actor = Actor(user_id=USER)
    with db_session_factory() as db:
        for _ in range(3):
            reserve(db, actor, "analyses", paper_count=100)
            db.commit()
        with pytest.raises(HTTPException) as exc:
            reserve(db, actor, "analyses")
        assert exc.value.status_code == 429
        db.rollback()
        with pytest.raises(HTTPException) as exc:
            reserve(db, actor, "analyses", paper_count=101)
        assert exc.value.status_code == 403
        db.rollback()
        usage = db.get(BillingUsage, (f"user:{USER}", week_key()))
        usage.week = "2000W01"
        db.commit()
        reserve(db, actor, "analyses")
        db.commit()
        with pytest.raises(HTTPException) as exc:
            reserve(db, actor, "reports")
        assert exc.value.status_code == 403
        db.rollback()
        account = db.get(BillingAccount, f"user:{USER}")
        account.voucher_plan = "researcher"
        account.voucher_until = datetime.now(UTC) + timedelta(days=30)
        db.commit()
        reserve(db, actor, "reports")
        db.rollback()
        reserve(db, actor, "reports")
        db.commit()


def test_access_expiry_and_paid_plan_precedence():
    now = datetime.now(UTC)
    account = BillingAccount(
        owner=f"user:{USER}",
        voucher_plan="lab",
        voucher_until=now - timedelta(seconds=1),
        subscription_plan="researcher",
        subscription_status="active",
        subscription_until=now + timedelta(days=1),
    )
    assert effective_plan(account)[0:2] == ("researcher", "stripe")
    account.voucher_until = now + timedelta(days=1)
    assert effective_plan(account)[0:2] == ("lab", "voucher")
    account.subscription_status = "past_due"
    account.voucher_until = now
    assert effective_plan(account)[0] == "explorer"


def signed(payload, timestamp=None):
    timestamp = timestamp if timestamp is not None else int(time.time())
    digest = hmac.new(
        b"whsec_test", str(timestamp).encode() + b"." + payload, hashlib.sha256
    ).hexdigest()
    return f"t={timestamp},v1={digest}"


def test_signature_tamper_expiry_and_multiple_signatures(monkeypatch):
    monkeypatch.setattr(settings, "stripe_webhook_secret", "whsec_test")
    payload = b'{"id":"evt_test"}'
    assert billing.verify_event(payload, signed(payload) + ",v1=other")["id"] == "evt_test"
    for signature in (None, "bad", signed(payload, 1), signed(b"other")):
        with pytest.raises(HTTPException):
            billing.verify_event(payload, signature)


def test_webhook_current_state_deduplicated_and_cancellation(
    client, db_session_factory, monkeypatch
):
    monkeypatch.setattr(settings, "stripe_webhook_secret", "whsec_test")
    monkeypatch.setattr(settings, "stripe_researcher_price_id", "price_researcher")
    with db_session_factory() as db:
        db.add(BillingAccount(owner=f"user:{USER}", customer_id="cus_test"))
        db.commit()
    calls = []
    subscription = {
        "id": "sub_test",
        "status": "active",
        "created": 100,
        "cancel_at_period_end": True,
        "items": {
            "data": [
                {
                    "price": {"id": "price_researcher"},
                    "current_period_end": int(time.time()) + 86400,
                }
            ]
        },
    }

    async def fake(*args, **kwargs):
        calls.append(args)
        return {"data": [subscription]}

    monkeypatch.setattr(billing, "stripe_request", fake)

    def send(event_id):
        payload = json.dumps(
            {
                "id": event_id,
                "type": "customer.subscription.updated",
                "data": {"object": {"customer": "cus_test", "status": "canceled"}},
            }
        ).encode()
        return client.post(
            "/billing/webhook", content=payload, headers={"stripe-signature": signed(payload)}
        )

    assert send("evt_test").status_code == 200
    data = client.get("/billing/status").json()
    assert data["plan"] == "researcher"
    assert data["cancel_at_period_end"] is True
    assert send("evt_test").status_code == 200
    assert len(calls) == 1
    subscription["status"] = "canceled"
    assert send("evt_canceled").status_code == 200
    assert client.get("/billing/status").json()["plan"] == "explorer"
    with db_session_factory() as db:
        assert db.get(BillingEvent, "evt_canceled")


def test_checkout_uses_server_price_and_identity(client, monkeypatch):
    for key, value in {
        "stripe_secret_key": "sk_test_x",
        "stripe_webhook_secret": "whsec_test",
        "stripe_lab_price_id": "price_lab",
        "billing_app_url": "http://localhost:3000",
    }.items():
        monkeypatch.setattr(settings, key, value)
    calls = []

    async def fake(method, path, data=None, idempotency_key=None):
        calls.append((path, data, idempotency_key))
        if path == "customers":
            return {"id": "cus_test"}
        if method == "GET":
            return {"data": []}
        return {"url": "https://checkout.stripe.com/test"}

    monkeypatch.setattr(billing, "stripe_request", fake)
    assert client.post("/billing/checkout", json={"plan": "lab", "price": 1}).status_code == 200
    assert calls[-1][1]["line_items[0][price]"] == "price_lab"
    assert calls[-1][1]["client_reference_id"] == USER
    assert client.get("/billing/status").json()["plan"] == "explorer"


def test_analysis_routes_enforce_limits_before_starting_jobs(
    client, db_session_factory, monkeypatch
):
    from app.models import AnalysisSession
    from app.services import analysis_runner

    calls = []
    monkeypatch.setattr(
        analysis_runner, "run_analysis", lambda session_id: calls.append(session_id)
    )

    def analysis(size):
        with db_session_factory() as db:
            row = AnalysisSession(
                user_id=USER,
                name="Quota test",
                filename="test.bib",
                goal="Test",
                raw_bib="",
                parsed_records=[{}] * size,
                corpus_stats={},
                status="uploaded",
            )
            db.add(row)
            db.commit()
            return row.id

    assert client.post(f"/sessions/{analysis(101)}/analyze").status_code == 403
    for _ in range(3):
        assert client.post(f"/sessions/{analysis(1)}/analyze").status_code == 200
    assert client.post(f"/sessions/{analysis(1)}/analyze").status_code == 429
    assert len(calls) == 3
    with db_session_factory() as db:
        assert db.get(AnalysisSession, calls[0]).analysis_features == ["bibliometric_analyst"]
    assert client.get("/billing/status").json()["used"]["analyses"] == 3


def test_checkout_reuses_open_session_and_rejects_unreported_subscription(client, monkeypatch):
    for key, value in {
        "stripe_secret_key": "sk_test_x",
        "stripe_webhook_secret": "whsec_test",
        "stripe_lab_price_id": "price_lab",
    }.items():
        monkeypatch.setattr(settings, key, value)
    existing = []
    calls = []

    async def fake(method, path, data=None, idempotency_key=None):
        calls.append(path)
        if path == "customers":
            return {"id": "cus_test"}
        if path.startswith("subscriptions?"):
            return {"data": existing}
        if path.startswith("checkout/sessions?"):
            return {
                "data": [
                    {
                        "id": "cs_open",
                        "mode": "subscription",
                        "metadata": {"plan": "lab"},
                        "url": "https://checkout.stripe.com/open",
                    }
                ]
            }
        raise AssertionError("A second checkout must not be created")

    monkeypatch.setattr(billing, "stripe_request", fake)
    assert client.post("/billing/checkout", json={"plan": "lab"}).json()["url"].endswith("/open")
    existing.append({"status": "active"})
    assert client.post("/billing/checkout", json={"plan": "lab"}).status_code == 409
    assert "checkout/sessions" not in calls


def test_weekly_keys_and_reset_handle_iso_year_boundaries():
    assert week_key(datetime(2027, 1, 1, tzinfo=UTC)) == "2026W53"
    assert week_key(datetime(2027, 1, 4, tzinfo=UTC)) == "2027W01"
    assert next_reset(datetime(2026, 12, 13, 23, 59, tzinfo=UTC)) == datetime(
        2026, 12, 14, tzinfo=UTC
    )


def test_free_features_block_reports_chat_and_export(client, db_session_factory):
    from app.models import AnalysisSession

    with db_session_factory() as db:
        row = AnalysisSession(
            user_id=USER,
            name="Feature test",
            filename="test.bib",
            goal="Test",
            raw_bib="",
            parsed_records=[{"id": "p1"}],
            corpus_stats={},
            status="completed",
        )
        db.add(row)
        db.commit()
        sid = row.id
    assert client.post("/report-projects", json={"analysis_id": sid}).status_code == 403
    for path in ("draft", "rewrite", "export"):
        assert client.post(f"/sessions/{sid}/report/{path}", json={}).status_code == 403
    assert client.get(f"/sessions/{sid}/overview.pdf").status_code == 403
    assert client.post(f"/sessions/{sid}/chat", json={"question": "Explain"}).status_code == 403
    assert client.get("/billing/status").json()["limits"]["features"] == ["bibliometric_analyst"]
    code = seed(db_session_factory)
    assert client.post("/billing/redeem", json={"code": code}).status_code == 200
    project = client.post("/report-projects", json={"analysis_id": sid})
    assert project.status_code == 201, project.text
    pid = project.json()["id"]
    with db_session_factory() as db:
        db.get(BillingAccount, f"user:{USER}").voucher_until = datetime.now(UTC) - timedelta(days=1)
        db.commit()
    assert client.get(f"/report-projects/{pid}").status_code == 200
    for path in (
        "jobs",
        "jobs/saved-job/retry",
        "conversation",
        "runs/saved-run/resume",
        "questions/saved-question/answer",
        "template",
    ):
        assert client.post(f"/report-projects/{pid}/{path}", json={}).status_code == 403


async def test_free_pipeline_runs_real_bibliometrics_and_never_calls_locked_agents(monkeypatch):
    from pathlib import Path

    import agents.graph as graph_module
    import agents.nodes.coordinator as coordinator
    from app.services.mcp_tools import parse_and_extract

    async def forbidden(*args, **kwargs):
        raise AssertionError("A locked agent or the paid coordinator must not run")

    for name in (
        "science_mapping_node",
        "text_mining_node",
        "insights_reporting_node",
        "research_advisor_node",
    ):
        monkeypatch.setattr(graph_module, name, forbidden)
    monkeypatch.setattr(coordinator, "_llm_decide_routing", forbidden)

    async def summary(goal, result):
        return "Fixture summary of real MCP bibliometric results."

    events = []

    async def event_sink(kind, agent, payload):
        events.append((kind, agent, payload))

    parsed = await parse_and_extract(
        (Path(__file__).parents[2] / "data/samples/sample.bib").read_text()
    )
    graph = graph_module.build_graph(
        allowed_agents=["bibliometric_analyst"],
        bibliometric_summarize_fn=summary,
        event_sink=event_sink,
    )
    result = await graph.ainvoke(
        {
            "session_id": "free-check",
            "goal": "Find gaps and clusters",
            "corpus_stats": parsed["corpus_stats"],
            "records": parsed["records"],
            "results": {},
            "summaries": {},
        }
    )
    assert set(result["results"]) == {"bibliometric_analyst"}
    assert (
        result["results"]["bibliometric_analyst"]["publication_trend"]["total_publications"] == 46
    )
    assert {
        agent for kind, agent, data in events if kind == "agent_skipped" and data.get("plan_locked")
    } == {"science_mapping", "text_mining", "insights_reporting", "research_advisor"}
