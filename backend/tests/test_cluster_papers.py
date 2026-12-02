from copy import deepcopy

from app.models import AnalysisResult, AnalysisSession


def test_cluster_members_join_by_id_without_changing_saved_results(client, db_session_factory):
    original = {"clusters": [{"cluster_id": 0, "size": 4,
                             "record_ids": ["second", "first", "source", "missing"]}]}
    with db_session_factory() as db:
        session = AnalysisSession(name="Cluster test", filename="test.bib", goal="Test", raw_bib="", status="completed", user_id="11111111-1111-4111-8111-111111111111")
        db.add(session)
        db.flush()
        sid = session.id
        session.parsed_records = [
            {"id": "first", "title": "Same title", "doi": "10.1234/first"},
            {"id": "second", "title": "Same title", "doi": "10.1234/second"},
            {"id": "source", "title": "Source paper", "url": "https://example.org/paper"},
        ]
        db.add(AnalysisResult(session_id=sid, agent_name="text_mining", result_json=deepcopy(original)))
        db.add(AnalysisResult(session_id=sid, agent_name="bibliometric", result_json={"unchanged": True}))
        db.commit()

    response = client.get(f"/sessions/{sid}/results")
    assert response.status_code == 200
    results = {r["agent_name"]: r["result_json"] for r in response.json()}
    papers = results["text_mining"]["clusters"][0]["papers"]
    assert [p["id"] for p in papers] == original["clusters"][0]["record_ids"]
    assert [p["doi"] for p in papers[:2]] == ["10.1234/second", "10.1234/first"]
    assert papers[2]["url"] == "https://example.org/paper"
    assert papers[3] == {"id": "missing", "title": "", "doi": "", "url": ""}
    assert results["bibliometric"] == {"unchanged": True}
    with db_session_factory() as db:
        assert db.query(AnalysisResult).filter_by(session_id=sid, agent_name="text_mining").one().result_json == original
