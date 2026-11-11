import app.routers.goals as goals_router
from app.services.goal_suggestions import GoalSuggestion, GoalSuggestions, summarize_corpus

BIB = '''@article{health2024, title={Healthcare agents}, author={A, B}, year={2024}, journal={AI}, keywords={agents; healthcare}}
@article{health2025, title={Evaluating healthcare agents}, author={C, D}, year={2025}, journal={AI}, abstract={Evaluation in healthcare}}'''


def test_suggestions_parse_without_creating_session(client, monkeypatch):
    captured = {}

    async def fake_generate(summary):
        captured.update(summary)
        return GoalSuggestions(suggestions=[GoalSuggestion(
            title=f"Direction {i}", goal=f"Investigate healthcare agents direction {i}",
            reason="Healthcare appears in the supplied titles.", supporting_record_ids=["health2024"]
        ) for i in range(3)])

    monkeypatch.setattr(goals_router, "generate_suggestions", fake_generate)
    response = client.post("/goals/suggest", json={"raw_bib": BIB})
    assert response.status_code == 200, response.text
    data = response.json()
    assert len(data["suggestions"]) == 3
    assert data["record_count"] == 2
    assert data["abstracts_available"] == 1
    assert captured["year_min"] == 2024
    assert captured["year_max"] == 2025
    assert client.get("/sessions").json() == []


def test_invalid_corpus_does_not_call_ai(client, monkeypatch):
    async def unexpected(_):
        raise AssertionError("AI should not be called")
    monkeypatch.setattr(goals_router, "generate_suggestions", unexpected)
    assert client.post("/goals/suggest", json={"raw_bib": "not bibtex"}).status_code == 400
    assert client.post("/goals/suggest", json={"raw_bib": ""}).status_code == 422


def test_ai_failure_allows_manual_goal(client, monkeypatch):
    async def fail(_):
        raise RuntimeError("provider secret must not be exposed")
    monkeypatch.setattr(goals_router, "generate_suggestions", fail)
    response = client.post("/goals/suggest", json={"raw_bib": BIB})
    assert response.status_code == 502
    assert "write your own" in response.json()["detail"]
    assert "secret" not in response.text


def test_summary_limits_prompt_and_spans_corpus():
    records = [{"id": str(i), "title": "T" * 1000, "abstract": "A" * 5000, "keywords": "ai; agents", "year": 2020 + i % 5} for i in range(100)]
    summary = summarize_corpus(records)
    assert len(summary["sampled_records"]) == 20
    assert summary["sampled_records"][0]["id"] == "0"
    assert summary["sampled_records"][-1]["id"] == "99"
    assert all(len(r["abstract"]) <= 1200 and len(r["title"]) <= 400 for r in summary["sampled_records"])
    assert summary["abstracts_available"] == 100
