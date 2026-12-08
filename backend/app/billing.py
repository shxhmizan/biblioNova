"""Server-owned plan limits. Usage is reserved in the caller's transaction."""

import hashlib
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.models import BillingAccount, BillingUsage

PLANS = {
    "explorer": {"name": "Explorer", "price_myr": 0, "analyses": 3, "reports": 0, "papers": 100},
    "researcher": {
        "name": "Researcher",
        "price_myr": 29,
        "analyses": 30,
        "reports": 10,
        "papers": 1000,
    },
    "lab": {"name": "Lab", "price_myr": 99, "analyses": 100, "reports": 30, "papers": 5000},
}
FEATURES = {
    "explorer": ["bibliometric_analyst"],
    "researcher": [
        "bibliometric_analyst",
        "science_mapping",
        "text_mining",
        "insights_reporting",
        "research_advisor",
        "reports",
        "chat",
    ],
}
FEATURES["lab"] = FEATURES["researcher"][:]
for _plan_id, _plan in PLANS.items():
    _plan["features"] = FEATURES[_plan_id]

RANK = {key: i for i, key in enumerate(PLANS)}


def utc(value):
    return value.replace(tzinfo=UTC) if value and value.tzinfo is None else value


def owner_key(actor):
    if actor.user_id:
        return f"user:{actor.user_id}"
    if actor.guest_hash:
        return f"guest:{actor.guest_hash}"
    raise HTTPException(401, "Sign in or start a guest workspace to continue")


def ensure_row(db, model, key, **values):
    row = db.get(model, key)
    if row is None:
        try:
            with db.begin_nested():
                row = model(**values)
                db.add(row)
                db.flush()
        except IntegrityError:
            row = db.get(model, key)
    return row


def account_for(db, actor):
    owner = owner_key(actor)
    ensure_row(db, BillingAccount, owner, owner=owner)
    # Serialize checkout/redemption/state changes for this account on PostgreSQL.
    return db.scalar(select(BillingAccount).where(BillingAccount.owner == owner).with_for_update())


def effective_plan(account, now=None):
    now = now or datetime.now(UTC)
    candidates = [("explorer", "free", None)]
    if (
        account.subscription_plan in RANK
        and account.subscription_status in {"active", "trialing"}
        and account.subscription_until
        and utc(account.subscription_until) > now
    ):
        candidates.append((account.subscription_plan, "stripe", utc(account.subscription_until)))
    if account.voucher_plan in RANK and account.voucher_until and utc(account.voucher_until) > now:
        candidates.append((account.voucher_plan, "voucher", utc(account.voucher_until)))
    return max(candidates, key=lambda item: RANK[item[0]])


def week_key(now=None):
    now = (now or datetime.now(UTC)).astimezone(UTC)
    year, week, _ = now.isocalendar()
    return f"{year}W{week:02}"


def next_reset(now=None):
    now = (now or datetime.now(UTC)).astimezone(UTC)
    return (now + timedelta(days=7 - now.weekday())).replace(
        hour=0, minute=0, second=0, microsecond=0
    )


def usage_for(db, owner):
    week = week_key()
    return ensure_row(db, BillingUsage, (owner, week), owner=owner, week=week)


def features_for(db, actor):
    account = db.get(BillingAccount, owner_key(actor))
    plan = effective_plan(account)[0] if account else "explorer"
    return FEATURES[plan][:]


def require_feature(db, actor, feature):
    if feature not in features_for(db, actor):
        raise HTTPException(
            403,
            "This feature requires Researcher or Lab. "
            "Get a plan or redeem a voucher in Plan & settings.",
        )


def reserve(db, actor, kind, paper_count=None):
    account = account_for(db, actor)
    plan = PLANS[effective_plan(account)[0]]
    if paper_count is not None and paper_count > plan["papers"]:
        raise HTTPException(
            403,
            f"{plan['name']} allows up to {plan['papers']:,} papers per analysis. "
            "Reduce your corpus or change your plan in Settings.",
        )
    if kind == "reports":
        require_feature(db, actor, "reports")
    usage = usage_for(db, account.owner)
    limit = (
        plan[kind]
        if kind in {"analyses", "reports"}
        else {
            "redemption_attempts": 20,
            "checkouts": 10,
        }[kind]
    )
    column = getattr(BillingUsage, kind)
    changed = db.execute(
        update(BillingUsage)
        .where(
            BillingUsage.owner == account.owner,
            BillingUsage.week == usage.week,
            column < limit,
        )
        .values({kind: column + 1})
    )
    if not changed.rowcount:
        raise HTTPException(
            429,
            f"Weekly {kind.replace('_', ' ')} limit reached ({limit}). "
            "Allowances reset every Monday at 00:00 UTC. "
            "Manage your plan in Settings.",
        )


def voucher_hash(code):
    return hashlib.sha256(code.strip().upper().encode()).hexdigest()
