"""Account billing, card-free voucher grants, and Stripe-hosted payment pages."""

import hashlib
import hmac
import json
import time
from datetime import UTC, datetime, timedelta
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.auth import Actor, get_actor
from app.billing import (
    PLANS,
    RANK,
    account_for,
    effective_plan,
    next_reset,
    reserve,
    usage_for,
    utc,
    voucher_hash,
)
from app.config import settings
from app.db import get_db
from app.models import BillingAccount, BillingEvent, PlanVoucher

router = APIRouter(prefix="/billing", tags=["billing"])


def member(actor: Actor = Depends(get_actor)) -> Actor:
    if not actor.user_id:
        raise HTTPException(401, "Sign in to redeem a voucher or manage billing")
    return actor


def price_id(plan):
    return getattr(settings, f"stripe_{plan}_price_id", "")


def configured(plan=None):
    return bool(
        settings.stripe_secret_key
        and settings.stripe_webhook_secret
        and (price_id(plan) if plan else True)
    )


async def stripe_request(method, path, data=None, idempotency_key=None):
    if not settings.stripe_secret_key:
        raise HTTPException(503, "Stripe checkout is not configured yet. You can redeem a voucher.")
    headers = {"Stripe-Version": "2025-06-30.basil"}
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.request(
                method,
                f"https://api.stripe.com/v1/{path}",
                auth=(settings.stripe_secret_key, ""),
                headers=headers,
                data=data,
            )
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "Billing provider unavailable. Please try again.") from exc


@router.get("/plans")
def plans():
    return {
        "plans": PLANS,
        "checkout_available": {plan: configured(plan) for plan in ("researcher", "lab")},
        "test_mode": not settings.stripe_secret_key.startswith("sk_live_"),
    }


@router.get("/status")
def status(actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    account = account_for(db, actor)
    plan, source, until = effective_plan(account)
    usage = usage_for(db, account.owner)
    result = {
        "plan": plan,
        "source": source,
        "expires_at": until,
        "limits": PLANS[plan],
        "week": usage.week,
        "resets_at": next_reset(),
        "used": {"analyses": usage.analyses, "reports": usage.reports},
        "subscription_status": account.subscription_status,
        "subscription_expires_at": account.subscription_until,
        "cancel_at_period_end": account.cancel_at_period_end,
        "has_subscription": bool(account.subscription_id),
        "voucher_plan": account.voucher_plan,
        "voucher_expires_at": account.voucher_until,
    }
    db.commit()
    return result


class Redeem(BaseModel):
    code: str = Field(min_length=8, max_length=100)


@router.post("/redeem")
def redeem(body: Redeem, actor: Actor = Depends(member), db: Session = Depends(get_db)):
    # Failed guesses count too. Persist the attempt independently of redemption.
    reserve(db, actor, "redemption_attempts")
    db.commit()
    account = account_for(db, actor)
    now = datetime.now(UTC)
    voucher = db.get(PlanVoucher, voucher_hash(body.code))
    if voucher is None or voucher.claimed_by or utc(voucher.redeem_before) <= now:
        raise HTTPException(400, "This voucher is invalid, expired or already redeemed")
    current, _, _ = effective_plan(account, now)
    if voucher.plan not in {"researcher", "lab"} or RANK[current] >= RANK[voucher.plan]:
        raise HTTPException(
            409, "You already have this plan or a higher plan. Voucher was not used."
        )
    changed = db.execute(
        update(PlanVoucher)
        .where(
            PlanVoucher.code_hash == voucher.code_hash,
            PlanVoucher.claimed_by.is_(None),
            PlanVoucher.redeem_before > now,
        )
        .values(claimed_by=account.owner, claimed_at=now)
        .execution_options(synchronize_session=False)
    )
    if not changed.rowcount:
        raise HTTPException(409, "This voucher was just redeemed. Try another code.")
    account.voucher_plan = voucher.plan
    account.voucher_until = max(
        utc(account.voucher_until) or now, now + timedelta(days=voucher.days)
    )
    db.commit()
    return status(actor, db)


class Checkout(BaseModel):
    plan: Literal["researcher", "lab"]


@router.post("/checkout")
async def checkout(body: Checkout, actor: Actor = Depends(member), db: Session = Depends(get_db)):
    if not configured(body.plan):
        raise HTTPException(503, "Paid checkout is not open yet. Redeem a voucher for access.")
    reserve(db, actor, "checkouts")
    account = account_for(db, actor)
    if account.subscription_id and account.subscription_status not in {
        "canceled",
        "incomplete_expired",
    }:
        raise HTTPException(409, "Manage your existing subscription using Manage billing")
    if effective_plan(account)[1] == "voucher":
        raise HTTPException(
            409, "Your voucher is active. Subscribe after it expires to avoid overlap."
        )
    if not account.customer_id:
        customer = await stripe_request(
            "POST",
            "customers",
            {"metadata[user_id]": actor.user_id},
            f"biblionova-customer-{actor.user_id}",
        )
        account.customer_id = customer["id"]
    db.commit()
    account = account_for(db, actor)
    if effective_plan(account)[1] == "voucher":
        raise HTTPException(409, "Your voucher is active. Subscribe after it expires.")
    subscriptions = await stripe_request(
        "GET", f"subscriptions?customer={account.customer_id}&status=all&limit=100"
    )
    if subscriptions.get("has_more") or any(
        sub["status"] not in {"canceled", "incomplete_expired"} for sub in subscriptions["data"]
    ):
        raise HTTPException(409, "An existing subscription needs attention. Use Manage billing.")
    pending = await stripe_request(
        "GET", f"checkout/sessions?customer={account.customer_id}&status=open&limit=100"
    )
    if pending.get("has_more"):
        raise HTTPException(409, "Too many open checkouts. Please contact support.")
    for opened in pending["data"]:
        if opened.get("mode") != "subscription":
            continue
        if opened.get("metadata", {}).get("plan") == body.plan:
            db.commit()
            return {"url": opened["url"]}
        await stripe_request("POST", f"checkout/sessions/{opened['id']}/expire")
    # Hold the account lock until creation completes to serialize checkout requests.
    session = await stripe_request(
        "POST",
        "checkout/sessions",
        {
            "mode": "subscription",
            "customer": account.customer_id,
            "client_reference_id": actor.user_id,
            "metadata[plan]": body.plan,
            "line_items[0][price]": price_id(body.plan),
            "line_items[0][quantity]": "1",
            "subscription_data[metadata][user_id]": actor.user_id,
            "success_url": f"{settings.billing_app_url.rstrip('/')}/settings?checkout=success",
            "cancel_url": f"{settings.billing_app_url.rstrip('/')}/settings?checkout=cancelled",
        },
        f"biblionova-checkout-{actor.user_id}-{body.plan}-{int(time.time()) // 1800}",
    )
    db.commit()
    return {"url": session["url"]}


@router.post("/portal")
async def portal(actor: Actor = Depends(member), db: Session = Depends(get_db)):
    account = account_for(db, actor)
    customer = account.customer_id
    db.commit()
    if not customer:
        raise HTTPException(400, "No Stripe billing account yet. Vouchers do not require billing.")
    result = await stripe_request(
        "POST",
        "billing_portal/sessions",
        {"customer": customer, "return_url": f"{settings.billing_app_url.rstrip('/')}/settings"},
    )
    return {"url": result["url"]}


def verify_event(payload, signature):
    if not settings.stripe_webhook_secret:
        raise HTTPException(503, "Webhook is not configured")
    try:
        parts = [part.strip().split("=", 1) for part in (signature or "").split(",")]
        timestamp = next(value for key, value in parts if key == "t")
        if abs(time.time() - int(timestamp)) > 300:
            raise ValueError("Expired signature")
        digest = hmac.new(
            settings.stripe_webhook_secret.encode(),
            timestamp.encode() + b"." + payload,
            hashlib.sha256,
        ).hexdigest()
        if not any(key == "v1" and hmac.compare_digest(value, digest) for key, value in parts):
            raise ValueError("Invalid signature")
        event = json.loads(payload)
        if not isinstance(event, dict) or not isinstance(event.get("id"), str):
            raise ValueError("Invalid event")
        return event
    except (ValueError, StopIteration, TypeError) as exc:
        raise HTTPException(400, "Invalid Stripe webhook signature or payload") from exc


@router.post("/webhook")
async def webhook(
    request: Request,
    stripe_signature: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    event = verify_event(await request.body(), stripe_signature)
    if db.get(BillingEvent, event["id"]):
        return {"received": True}
    kind = event.get("type", "")
    if not (
        kind.startswith("customer.subscription.")
        or kind
        in {
            "checkout.session.completed",
            "invoice.paid",
            "invoice.payment_failed",
        }
    ):
        return {"received": True}
    obj = event.get("data", {}).get("object", {})
    customer = obj.get("customer")
    account = (
        db.scalar(
            select(BillingAccount).where(BillingAccount.customer_id == customer).with_for_update()
        )
        if customer
        else None
    )
    if account is None:
        return {"received": True}
    # Recheck after acquiring the lock; Stripe can deliver the same event concurrently.
    if db.get(BillingEvent, event["id"]):
        return {"received": True}
    # Fetch current state under the account lock, rather than applying out-of-order payloads.
    subscriptions = await stripe_request(
        "GET", f"subscriptions?customer={customer}&status=all&limit=100"
    )
    if subscriptions.get("has_more"):
        raise HTTPException(503, "Subscription history requires reconciliation")
    mapped = []
    for sub in subscriptions["data"]:
        items = sub.get("items", {}).get("data", [])
        for item in items:
            plan = next(
                (
                    p
                    for p in ("researcher", "lab")
                    if price_id(p) and price_id(p) == item.get("price", {}).get("id")
                ),
                None,
            )
            if plan:
                mapped.append((sub, item, plan))
    if mapped:
        sub, item, plan = max(
            mapped,
            key=lambda entry: (
                entry[0]["status"] in {"active", "trialing"},
                entry[0].get("created", 0),
            ),
        )
        account.subscription_id = sub["id"]
        account.subscription_plan = plan
        account.subscription_status = sub["status"]
        end = item.get("current_period_end") or sub.get("current_period_end")
        account.subscription_until = datetime.fromtimestamp(end, UTC) if end else None
        account.cancel_at_period_end = bool(sub.get("cancel_at_period_end"))
    else:
        account.subscription_plan = None
        account.subscription_status = "canceled"
        account.subscription_until = None
    db.add(BillingEvent(id=event["id"]))
    db.commit()
    return {"received": True}
