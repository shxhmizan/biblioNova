import hashlib
from datetime import UTC, datetime

import httpx
import pytest

from app.auth import Actor, get_actor
from app.main import app
from app.models import AnalysisSession, Report

USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"
GUEST_TOKEN = "a" * 64
GUEST_HASH = hashlib.sha256(GUEST_TOKEN.encode()).hexdigest()


def seed(factory, **owner):
    with factory() as db:
        session = AnalysisSession(
            name="Private corpus",
            filename="private.bib",
            goal="Private goal",
            status="completed",
            raw_bib="",
            corpus_stats={},
            parsed_records=[],
            created_at=datetime.now(UTC),
            **owner,
        )
        db.add(session)
        db.commit()
        return session.id


def acting_as(actor):
    app.dependency_overrides[get_actor] = lambda: actor


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("GET", "", None),
        ("DELETE", "", None),
        ("PATCH", "", {"name": "Stolen"}),
        ("GET", "/draft", None),
        ("GET", "/events", None),
        ("GET", "/results", None),
        ("PATCH", "/draft", {}),
        ("PUT", "/report/draft", {}),
        ("POST", "/analyze", None),
        ("GET", "/chat", None),
        ("POST", "/chat", {"question": "Private?"}),
        ("POST", "/save", None),
        ("POST", "/report/draft", None),
        ("GET", "/report/draft", None),
        ("GET", "/report", None),
        ("GET", "/report/pdf?revision=1", None),
        ("POST", "/report/export?revision=1", None),
        ("POST", "/report/rewrite", {"section": "overview", "text": "Secret"}),
        ("POST", "/preview-search", {"goal": "Preview", "selected": []}),
        ("POST", "/confirm-search", {"goal": "Preview", "selected": []}),
    ],
)
def test_other_account_cannot_access_any_session_route(
    client, db_session_factory, method, path, body
):
    sid = seed(db_session_factory, user_id=USER_A)
    acting_as(Actor(user_id=USER_B))
    response = client.request(method, f"/sessions/{sid}{path}", json=body)
    assert response.status_code == 404, response.text


def test_history_only_contains_current_accounts_sessions(client, db_session_factory):
    mine = seed(db_session_factory, user_id=USER_A)
    seed(db_session_factory, user_id=USER_B)
    seed(db_session_factory, guest_token_hash=GUEST_HASH)
    seed(db_session_factory)  # Legacy rows are never assigned to an arbitrary account.
    assert [s["id"] for s in client.get("/sessions").json()] == [mine]
    acting_as(Actor(guest_hash=GUEST_HASH))
    assert client.get("/sessions").json() == []


def test_guest_access_and_claim_require_both_proofs(client, db_session_factory):
    sid = seed(db_session_factory, guest_token_hash=GUEST_HASH)
    acting_as(Actor(guest_hash=GUEST_HASH))
    assert client.get(f"/sessions/{sid}").json()["is_saved"] is False
    assert client.post(f"/sessions/{sid}/save").status_code == 401
    acting_as(Actor(user_id=USER_A))
    assert client.post(f"/sessions/{sid}/save").status_code == 404
    acting_as(Actor(user_id=USER_A, guest_hash=GUEST_HASH))
    saved = client.post(f"/sessions/{sid}/save")
    assert saved.status_code == 200
    assert saved.json()["is_saved"] is True
    assert client.post(f"/sessions/{sid}/save").status_code == 200
    with db_session_factory() as db:
        assert db.get(AnalysisSession, sid).guest_token_hash is None
    acting_as(Actor(guest_hash=GUEST_HASH))
    assert client.get(f"/sessions/{sid}").status_code == 404
    acting_as(Actor(user_id=USER_B, guest_hash=GUEST_HASH))
    assert client.post(f"/sessions/{sid}/save").status_code == 404


async def test_guest_tokens_are_validated_and_hashed():
    actor = await get_actor(authorization=None, x_guest_token=GUEST_TOKEN)
    assert actor.guest_hash == GUEST_HASH
    assert actor.guest_hash != GUEST_TOKEN
    with pytest.raises(Exception) as exc:
        await get_actor(authorization=None, x_guest_token="guess")
    assert exc.value.status_code == 400


def test_guest_can_download_own_report_but_not_with_a_different_browser(client, db_session_factory):
    sid = seed(db_session_factory, guest_token_hash=GUEST_HASH)
    with db_session_factory() as db:
        db.add(
            Report(
                session_id=sid,
                revision=1,
                pdf_revision=1,
                pdf_bytes=b"%PDF-private-fixture",
                page_count=1,
            )
        )
        db.commit()
    acting_as(Actor(guest_hash=GUEST_HASH))
    response = client.get(f"/sessions/{sid}/report/pdf?revision=1")
    assert response.status_code == 200
    assert response.content == b"%PDF-private-fixture"
    acting_as(Actor())
    assert client.get(f"/sessions/{sid}/report/pdf?revision=1").status_code == 404


@pytest.mark.parametrize("status,expected", [(401, 401), (403, 401), (500, 503)])
async def test_invalid_bearer_never_falls_back_to_guest(monkeypatch, status, expected):
    from app import auth

    monkeypatch.setattr(auth.settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr(auth.settings, "supabase_publishable_key", "public-key")

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, url, headers):
            assert headers["Authorization"] == "Bearer forged"
            return httpx.Response(status, json={"id": USER_A})

    monkeypatch.setattr(auth.httpx, "AsyncClient", FakeClient)
    with pytest.raises(Exception) as exc:
        await get_actor(authorization="Bearer forged", x_guest_token=GUEST_TOKEN)
    assert exc.value.status_code == expected


async def test_user_identity_comes_from_supabase_not_request(monkeypatch):
    from app import auth

    monkeypatch.setattr(auth.settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr(auth.settings, "supabase_publishable_key", "public-key")

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, url, headers):
            return httpx.Response(200, json={"id": USER_A})

    monkeypatch.setattr(auth.httpx, "AsyncClient", FakeClient)
    actor = await get_actor(authorization="Bearer valid", x_guest_token=None)
    assert actor.user_id == USER_A
