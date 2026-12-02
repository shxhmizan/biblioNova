from app.models import AnalysisSession

BIB = '@article{one, title={A study of agents}, author={Researcher, A}, year={2025}, journal={AI}}'


def test_upload_is_saved_as_named_draft_without_a_goal(client, db_session_factory):
    response = client.post("/sessions", files={"file": ("research-topic.bib", BIB, "text/plain")})
    assert response.status_code == 201, response.text
    sid = response.json()["id"]
    assert response.json()["name"] == "research-topic"
    assert response.json()["status"] == "uploaded"
    with db_session_factory() as db:
        session = db.get(AnalysisSession, sid)
        assert session.goal == "" and session.raw_bib == BIB
        assert session.user_id == "11111111-1111-4111-8111-111111111111"
    assert [s["id"] for s in client.get("/sessions").json()] == [sid]
    draft = client.get(f"/sessions/{sid}/draft")
    assert draft.status_code == 200 and draft.json()["raw_bib"] == BIB
    assert client.get(f"/sessions/{sid}/events").json() == []
    assert client.post(f"/sessions/{sid}/analyze").status_code == 400
    assert client.get(f"/sessions/{sid}").json()["status"] == "uploaded"


def test_reopened_draft_starts_the_same_saved_session(client, monkeypatch):
    import app.services.analysis_runner as runner
    calls = []

    async def fake_run(session_id):
        calls.append(session_id)

    monkeypatch.setattr(runner, "run_analysis", fake_run)
    created = client.post("/sessions", files={"file": ("topic.bib", BIB, "text/plain")})
    sid = created.json()["id"]
    draft = client.get(f"/sessions/{sid}/draft").json()
    edited = client.patch(f"/sessions/{sid}/draft", json=payload(draft, goal="Map publication trends"))
    assert edited.status_code == 200
    assert client.post(f"/sessions/{sid}/analyze").status_code == 200
    assert calls == [sid]
    sessions = client.get("/sessions").json()
    assert len(sessions) == 1 and sessions[0]["status"] == "running"
    assert client.get(f"/sessions/{sid}/draft").status_code == 409


def test_invalid_upload_does_not_create_an_empty_draft(client):
    response = client.post("/sessions", files={"file": ("empty.bib", "not bibtex", "text/plain")})
    assert response.status_code == 400
    assert client.get("/sessions").json() == []


def seed(factory, status="uploaded", raw=BIB):
    with factory() as db:
        session = AnalysisSession(user_id="11111111-1111-4111-8111-111111111111", name="Original", filename="original.bib", goal="Original goal", status=status,
                                  raw_bib=raw, corpus_stats={}, parsed_records=[])
        db.add(session); db.commit(); db.refresh(session)
        return session.id


def payload(draft, **changes):
    result = {key: draft[key] for key in ("name", "filename", "goal", "raw_bib", "updated_at")}
    result.update(changes)
    return result


def test_edit_draft_updates_same_session_and_reparses(client, db_session_factory):
    sid = seed(db_session_factory, "awaiting_selection")
    draft = client.get(f"/sessions/{sid}/draft").json()
    response = client.patch(f"/sessions/{sid}/draft", json=payload(draft, name="Revised", goal="New goal", filename="revised.bib"))
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved["id"] == sid and saved["status"] == "uploaded"
    assert saved["name"] == "Revised" and saved["goal"] == "New goal"
    assert saved["corpus_stats"]["valid_count"] == 1
    with db_session_factory() as db:
        stored = db.get(AnalysisSession, sid)
        assert stored.parsed_records[0]["id"] == "one"
        assert stored.raw_bib == BIB
    assert len(client.get("/sessions").json()) == 1
    # Saving never starts the agent pipeline.
    assert client.get(f"/sessions/{sid}/events").json() == []


def test_stale_draft_cannot_overwrite_newer_edits(client, db_session_factory):
    sid = seed(db_session_factory)
    draft = client.get(f"/sessions/{sid}/draft").json()
    first = client.patch(f"/sessions/{sid}/draft", json=payload(draft, name="First editor"))
    assert first.status_code == 200
    second = client.patch(f"/sessions/{sid}/draft", json=payload(draft, name="Stale editor"))
    assert second.status_code == 409
    assert client.get(f"/sessions/{sid}/draft").json()["name"] == "First editor"


def test_invalid_dataset_preserves_saved_draft(client, db_session_factory):
    sid = seed(db_session_factory)
    draft = client.get(f"/sessions/{sid}/draft").json()
    for invalid in ("not bibtex", ""):
        response = client.patch(f"/sessions/{sid}/draft", json=payload(draft, name="Bad edit", raw_bib=invalid))
        assert response.status_code == 400
    assert client.get(f"/sessions/{sid}/draft").json() == draft


def test_non_drafts_and_missing_sessions_cannot_be_edited(client, db_session_factory):
    for status in ("completed", "running", "searching", "failed", "needs_clarification"):
        sid = seed(db_session_factory, status)
        assert client.get(f"/sessions/{sid}/draft").status_code == 409
        response = client.patch(f"/sessions/{sid}/draft", json={"name": "Edit", "goal": "", "filename": "test.bib", "raw_bib": BIB, "updated_at": "2026-01-01T00:00:00"})
        assert response.status_code == 409
    assert client.get("/sessions/missing/draft").status_code == 404


def test_legacy_empty_search_can_save_goal_without_inventing_papers(client, db_session_factory):
    sid = seed(db_session_factory, "awaiting_selection", raw="")
    draft = client.get(f"/sessions/{sid}/draft").json()
    saved = client.patch(f"/sessions/{sid}/draft", json=payload(draft, goal="Review local papers"))
    assert saved.status_code == 200
    assert saved.json()["status"] == "awaiting_selection"
    assert saved.json()["raw_bib"] == ""


def test_search_persists_corpus_for_later_draft_editing(client, monkeypatch):
    import app.routers.acquisition as acquisition
    from tests.test_agentic_search_roundtrip import _fake_run_search
    monkeypatch.setattr(acquisition, "run_search", _fake_run_search)
    result = client.post("/sessions/search", json={"query": "agentic ai"}).json()
    draft = client.get(f"/sessions/{result['id']}/draft").json()
    assert draft["raw_bib"] == "\n\n".join(c["bibtex_entry"] for c in result["candidates"])
    assert draft["status"] == "awaiting_selection"
