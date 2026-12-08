"""Exercise the real billing HTTP client against an in-process Stripe simulator.

Every outbound request is intercepted. No Stripe account, card, live key, network
connection or persistent application database is used.
"""

import base64
import hashlib
import hmac
import json
import time
from urllib.parse import parse_qs

import httpx
import pytest

from app.config import settings
from app.routers import billing

USER = "11111111-1111-4111-8111-111111111111"
TEST_SECRET = "sk_test_simulated_no_network"
TEST_WEBHOOK = "whsec_simulated_no_network"


@pytest.fixture()
def stripe_simulator(monkeypatch):
    for name, value in {
        "stripe_secret_key": TEST_SECRET,
        "stripe_webhook_secret": TEST_WEBHOOK,
        "stripe_researcher_price_id": "price_simulated_researcher",
        "stripe_lab_price_id": "price_simulated_lab",
        "billing_app_url": "http://localhost:3000",
    }.items():
        monkeypatch.setattr(settings, name, value)
    state = {"subscriptions": [], "requests": [], "fail": False}

    def handle(request):
        assert request.url.host == "api.stripe.com", "Unexpected outbound destination"
        expected = base64.b64encode(f"{TEST_SECRET}:".encode()).decode()
        assert request.headers["authorization"] == f"Basic {expected}"
        assert request.headers["stripe-version"] == "2025-06-30.basil"
        state["requests"].append(request)
        if state["fail"]:
            return httpx.Response(503, json={"error": {"message": "Simulated outage"}})
        path = request.url.path
        if request.method == "POST" and path == "/v1/customers":
            assert parse_qs(request.content.decode())["metadata[user_id]"] == [USER]
            assert request.headers["idempotency-key"] == f"biblionova-customer-{USER}"
            return httpx.Response(200, json={"id": "cus_simulated"})
        if request.method == "GET" and path == "/v1/subscriptions":
            assert request.url.params["customer"] == "cus_simulated"
            return httpx.Response(200, json={"data": state["subscriptions"], "has_more": False})
        if request.method == "GET" and path == "/v1/checkout/sessions":
            return httpx.Response(200, json={"data": [], "has_more": False})
        if request.method == "POST" and path == "/v1/checkout/sessions":
            state["checkout"] = parse_qs(request.content.decode())
            assert request.headers["idempotency-key"].startswith(f"biblionova-checkout-{USER}-")
            return httpx.Response(200, json={"url": "https://checkout.stripe.com/simulated"})
        if request.method == "POST" and path == "/v1/billing_portal/sessions":
            body = parse_qs(request.content.decode())
            assert body["customer"] == ["cus_simulated"]
            assert body["return_url"] == ["http://localhost:3000/settings"]
            return httpx.Response(200, json={"url": "https://billing.stripe.com/simulated"})
        raise AssertionError(f"Unexpected Stripe request: {request.method} {path}")

    real_client = httpx.AsyncClient
    transport = httpx.MockTransport(handle)
    monkeypatch.setattr(
        billing.httpx, "AsyncClient", lambda **kwargs: real_client(**kwargs, transport=transport)
    )
    return state


def send_event(client, event_id, kind):
    payload = json.dumps(
        {"id": event_id, "type": kind, "data": {"object": {"customer": "cus_simulated"}}}
    ).encode()
    timestamp = str(int(time.time()))
    digest = hmac.new(
        TEST_WEBHOOK.encode(), timestamp.encode() + b"." + payload, hashlib.sha256
    ).hexdigest()
    return client.post(
        "/billing/webhook",
        content=payload,
        headers={"stripe-signature": f"t={timestamp},v1={digest}"},
    )


@pytest.mark.parametrize("plan", ["researcher", "lab"])
def test_subscription_lifecycle_without_payment(client, stripe_simulator, plan):
    state = stripe_simulator
    assert client.get("/billing/plans").json()["test_mode"] is True
    assert client.get("/billing/status").json()["plan"] == "explorer"
    checkout = client.post("/billing/checkout", json={"plan": plan, "price": "attacker_price"})
    assert checkout.status_code == 200
    assert checkout.json()["url"] == "https://checkout.stripe.com/simulated"
    body = state["checkout"]
    assert body["mode"] == ["subscription"]
    assert body["line_items[0][price]"] == [f"price_simulated_{plan}"]
    assert body["client_reference_id"] == [USER]
    assert body["subscription_data[metadata][user_id]"] == [USER]
    assert body["success_url"] == ["http://localhost:3000/settings?checkout=success"]
    assert body["cancel_url"] == ["http://localhost:3000/settings?checkout=cancelled"]
    # A redirect/created Checkout session alone must not grant paid access.
    assert client.get("/billing/status").json()["plan"] == "explorer"
    portal = client.post("/billing/portal")
    assert portal.status_code == 200
    assert portal.json()["url"] == "https://billing.stripe.com/simulated"

    subscription = {
        "id": "sub_simulated",
        "status": "active",
        "created": int(time.time()),
        "cancel_at_period_end": False,
        "items": {
            "data": [
                {
                    "price": {"id": f"price_simulated_{plan}"},
                    "current_period_end": int(time.time()) + 86400,
                }
            ]
        },
    }
    state["subscriptions"] = [subscription]
    assert send_event(client, "evt_activate", "checkout.session.completed").status_code == 200
    active = client.get("/billing/status").json()
    assert active["plan"] == plan and active["source"] == "stripe"
    assert active["has_subscription"] is True
    count = len(state["requests"])
    assert send_event(client, "evt_activate", "checkout.session.completed").status_code == 200
    assert len(state["requests"]) == count, "Duplicate events must not repeat reconciliation"
    assert client.post("/billing/checkout", json={"plan": plan}).status_code == 409

    subscription["items"]["data"][0]["current_period_end"] += 30 * 86400
    assert send_event(client, "evt_renewal", "invoice.paid").status_code == 200
    renewed = client.get("/billing/status").json()
    assert renewed["subscription_expires_at"] > active["subscription_expires_at"]

    subscription["status"] = "past_due"
    assert send_event(client, "evt_failed", "invoice.payment_failed").status_code == 200
    assert client.get("/billing/status").json()["plan"] == "explorer"

    subscription["status"] = "active"
    subscription["cancel_at_period_end"] = True
    assert (
        send_event(client, "evt_scheduled_cancel", "customer.subscription.updated").status_code
        == 200
    )
    scheduled = client.get("/billing/status").json()
    assert scheduled["plan"] == plan and scheduled["cancel_at_period_end"] is True
    subscription["status"] = "canceled"
    assert send_event(client, "evt_cancel", "customer.subscription.deleted").status_code == 200
    assert client.get("/billing/status").json()["plan"] == "explorer"


def test_provider_outage_and_forged_event_do_not_grant_access(client, stripe_simulator):
    state = stripe_simulator
    state["fail"] = True
    assert client.post("/billing/checkout", json={"plan": "lab"}).status_code == 502
    assert client.get("/billing/status").json()["plan"] == "explorer"
    count = len(state["requests"])
    assert (
        client.post(
            "/billing/webhook", content=b'{"id":"forged"}', headers={"stripe-signature": "invalid"}
        ).status_code
        == 400
    )
    assert len(state["requests"]) == count
    assert client.get("/billing/status").json()["plan"] == "explorer"
