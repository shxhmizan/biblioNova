from app.models import AnalysisResult, AnalysisSession
import pytest

pytestmark = pytest.mark.usefixtures("researcher_access")

def _session(factory):
    db = factory(); s = AnalysisSession(user_id="11111111-1111-4111-8111-111111111111", name="Demo", filename="demo.bib", goal="Map a topic", status="completed", raw_bib="", corpus_stats={"valid_count": 2, "skipped_count": 1, "year_min": 2020, "year_max": 2024}, parsed_records=[{"id":"r1","title":"Paper one","author":"A","year":"2020"}]); db.add(s); db.commit(); db.refresh(s)
    sid = s.id; db.add(AnalysisResult(session_id=sid, agent_name="insights_reporting", result_json={"executive_summary":"Stored finding.", "gaps":[]})); db.commit(); db.close(); return sid

def test_draft_reopens_edits_and_conflicts(client, db_session_factory):
    sid = _session(db_session_factory)
    first = client.post(f"/sessions/{sid}/report/draft").json(); assert first["content"]["mapping"] == "Science mapping was not performed for this analysis."
    saved = client.put(f"/sessions/{sid}/report/draft", json={**{k:first[k] for k in ["title","author","content","included_sections","revision"]}, "title":"Reviewed"}); assert saved.status_code == 200
    assert client.post(f"/sessions/{sid}/report/draft").json()["title"] == "Reviewed"
    assert client.put(f"/sessions/{sid}/report/draft", json={**{k:first[k] for k in ["title","author","content","included_sections","revision"]}}).status_code == 409

def test_export_uses_saved_revision_and_caches(client, db_session_factory):
    sid = _session(db_session_factory); draft = client.post(f"/sessions/{sid}/report/draft").json()
    exported = client.post(f"/sessions/{sid}/report/export?revision={draft['revision']}"); assert exported.status_code == 200
    assert client.get(exported.json()["url"]).content.startswith(b"%PDF")
    assert client.post(f"/sessions/{sid}/report/export?revision={draft['revision']}").json()["revision"] == draft["revision"]
