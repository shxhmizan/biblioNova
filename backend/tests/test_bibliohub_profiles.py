import io

from PIL import Image
from pypdf import PdfReader

from app.auth import Actor, get_actor
from app.main import app
from app.models import AnalysisSession

USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"


def acting_as(user=None):
    app.dependency_overrides[get_actor] = lambda: Actor(user_id=user)


def photo_bytes():
    output = io.BytesIO()
    Image.new("RGB", (700, 600), "red").save(output, format="JPEG")
    return output.getvalue()


def seed(factory, owner=USER_A, status="completed"):
    with factory() as db:
        session = AnalysisSession(
            user_id=owner,
            name="Saved research analysis",
            filename="source.bib",
            goal="Explore keyword relationships",
            status=status,
            raw_bib="PRIVATE_RAW_SECRET",
            corpus_stats={"valid_count": 5},
            executive_summary="Stored research findings",
            parsed_records=[],
        )
        db.add(session)
        db.commit()
        return session.id


def share(client, session_id):
    return client.post(f"/bibliohub/sessions/{session_id}", json={"consent": True})


def test_profile_photo_is_private_normalized_and_removable(client):
    assert client.get("/account/photo").status_code == 404
    assert client.put("/account/photo", content=photo_bytes()).status_code == 204
    response = client.get("/account/photo")
    assert response.headers["cache-control"] == "private, no-store"
    with Image.open(io.BytesIO(response.content)) as image:
        assert image.format == "PNG" and max(image.size) == 512
    acting_as(USER_B)
    assert client.get("/account/photo").status_code == 404
    assert client.delete("/account/photo").status_code == 204
    acting_as(USER_A)
    assert client.get("/account/photo").status_code == 200
    assert client.delete("/account/photo").status_code == 204
    assert client.get("/account/photo").status_code == 404


def test_profile_photo_rejects_guest_invalid_and_oversize(client):
    assert client.put("/account/photo", content=b"<svg>hello</svg>").status_code == 422
    assert client.put("/account/photo", content=b"x" * (2 * 1024 * 1024 + 1)).status_code == 413
    acting_as()
    assert client.put("/account/photo", content=photo_bytes()).status_code == 401
    assert client.delete("/account/photo").status_code == 401
    assert client.get("/account/photo").status_code == 401


def test_sharing_previews_and_publishes_an_independent_snapshot(client, db_session_factory):
    session_id = seed(db_session_factory)
    assert client.get("/bibliohub").json()["items"] == []
    preview = client.get(f"/bibliohub/sessions/{session_id}/preview")
    assert preview.status_code == 200
    assert preview.headers["cache-control"] == "private, no-store"
    text = "".join(page.extract_text() for page in PdfReader(io.BytesIO(preview.content)).pages)
    assert "Stored research findings" in text
    assert "PRIVATE_RAW_SECRET" not in text
    response = share(client, session_id)
    assert response.status_code == 201
    post = response.json()
    assert post["title"] == "Saved research analysis"
    assert "user_id" not in post and "session_id" not in post
    with db_session_factory() as db:
        original = db.get(AnalysisSession, session_id)
        assert original.raw_bib == "PRIVATE_RAW_SECRET" and original.status == "completed"
        original.name = "Changed private title"
        db.commit()
    acting_as()
    public = client.get("/bibliohub").json()["items"]
    assert public[0]["title"] == "Saved research analysis"
    assert public[0]["is_owner"] is False
    assert client.get(f"/bibliohub/{post['id']}/file").status_code == 200
    acting_as(USER_B)
    assert client.delete(f"/bibliohub/{post['id']}").status_code == 404
    acting_as(USER_A)
    assert client.delete(f"/bibliohub/{post['id']}").status_code == 204
    assert client.get(f"/bibliohub/{post['id']}/file").status_code == 404
    assert client.get("/bibliohub").json()["items"] == []


def test_sharing_checks_owner_completion_and_explicit_consent(client, db_session_factory):
    private_id = seed(db_session_factory, owner=USER_B)
    draft_id = seed(db_session_factory, status="uploaded")
    own_id = seed(db_session_factory)
    for session_id in (private_id, "missing"):
        assert share(client, session_id).status_code == 404
        assert client.get(f"/bibliohub/sessions/{session_id}/preview").status_code == 404
    assert share(client, draft_id).status_code == 409
    assert client.post(f"/bibliohub/sessions/{own_id}", json={"consent": False}).status_code == 422
    assert client.post(f"/bibliohub/sessions/{own_id}", json={}).status_code == 422
    acting_as()
    assert share(client, own_id).status_code == 401
    assert client.get(f"/bibliohub/sessions/{own_id}/preview").status_code == 401


def test_shared_analysis_feed_is_paginated(client, db_session_factory):
    session_id = seed(db_session_factory)
    for _ in range(3):
        assert share(client, session_id).status_code == 201
    first = client.get("/bibliohub?limit=2").json()
    assert len(first["items"]) == 2 and first["has_more"] is True
    second = client.get("/bibliohub?limit=2&offset=2").json()
    assert len(second["items"]) == 1 and second["has_more"] is False
    assert client.get("/bibliohub?limit=100").status_code == 422
    assert (
        client.post(f"/bibliohub/sessions/{session_id}", content=b"x" * 256001).status_code == 413
    )
