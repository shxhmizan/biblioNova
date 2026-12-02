"""Verify Supabase identity and protect both account and guest analysis runs."""

import hashlib
import re
import secrets
from dataclasses import dataclass
from uuid import UUID

import httpx
from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import AnalysisSession


@dataclass(frozen=True)
class Actor:
    user_id: str | None = None
    guest_hash: str | None = None

    def session_owner(self) -> dict:
        if self.user_id:
            return {"user_id": self.user_id}
        if self.guest_hash:
            return {"guest_token_hash": self.guest_hash}
        raise HTTPException(401, "Start a guest workspace or sign in to continue")


async def get_actor(
    authorization: str | None = Header(default=None),
    x_guest_token: str | None = Header(default=None),
) -> Actor:
    guest_hash = None
    if x_guest_token:
        if not re.fullmatch(r"[a-f0-9]{64}", x_guest_token):
            raise HTTPException(400, "Invalid guest workspace token")
        guest_hash = hashlib.sha256(x_guest_token.encode()).hexdigest()
    if not authorization:
        return Actor(guest_hash=guest_hash)
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(401, "Sign in again to continue")
    if not settings.supabase_url or not settings.supabase_publishable_key:
        raise HTTPException(503, "Sign-in is not configured on the server")
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
                headers={
                    "apikey": settings.supabase_publishable_key,
                    "Authorization": f"Bearer {token}",
                },
            )
    except httpx.RequestError as exc:
        raise HTTPException(503, "Unable to verify sign-in. Please try again.") from exc
    if response.status_code in {401, 403}:
        raise HTTPException(401, "Your sign-in expired. Please sign in again.")
    if response.status_code != 200:
        raise HTTPException(503, "Unable to verify sign-in. Please try again.")
    try:
        user_id = str(UUID(response.json()["id"]))
    except (ValueError, KeyError, TypeError) as exc:
        raise HTTPException(401, "Unable to verify this account") from exc
    return Actor(user_id=user_id, guest_hash=guest_hash)


def require_session_access(
    request: Request,
    actor: Actor = Depends(get_actor),
    db: Session = Depends(get_db),
) -> None:
    session_id = request.path_params.get("session_id")
    if session_id is None:
        return
    session = db.get(AnalysisSession, session_id)
    if session is not None:
        if session.user_id and session.user_id == actor.user_id:
            return
        if (
            session.user_id is None
            and session.guest_token_hash
            and actor.guest_hash
            and secrets.compare_digest(session.guest_token_hash, actor.guest_hash)
        ):
            return
    # Missing and inaccessible IDs have the same response, including legacy unowned rows.
    raise HTTPException(404, "Session not found")
