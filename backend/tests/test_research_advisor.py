import pytest

from agents.nodes.research_advisor import research_advisor_node
from agents.schemas import Recommendation, RecommendationSet

GAPS = [
    {
        "id": "gap-1",
        "title": "Gap One",
        "evidence": "e1",
        "confidence": "high",
        "supporting_record_ids": [],
    },
    {
        "id": "gap-2",
        "title": "Gap Two",
        "evidence": "e2",
        "confidence": "medium",
        "supporting_record_ids": [],
    },
]


def _base_state():
    return {
        "goal": "Find gaps.",
        "corpus_stats": {"valid_count": 2, "year_min": 2020, "year_max": 2021, "skipped_count": 0},
        "records": [],
        "results": {"insights_reporting": {"gaps": GAPS, "executive_summary": "Summary."}},
        "summaries": {"insights_reporting": "Summary."},
    }


async def test_research_advisor_maps_recommendations_1_to_1_by_position():
    async def fake_recommend(goal, gaps):
        return RecommendationSet(
            recommendations=[
                Recommendation(topic="Topic A", rationale="r1", suggested_methodology="m1"),
                Recommendation(topic="Topic B", rationale="r2", suggested_methodology="m2"),
            ]
        )

    result = await research_advisor_node(_base_state(), recommend_fn=fake_recommend)

    recs = result["results"]["research_advisor"]["recommendations"]
    assert recs[0]["addresses_gap_id"] == "gap-1"
    assert recs[1]["addresses_gap_id"] == "gap-2"
    assert "report_pdf" not in result


async def test_research_advisor_discards_extra_recommendations_without_failing_analysis():
    async def fake_recommend(goal, gaps):
        return RecommendationSet(
            recommendations=[
                Recommendation(topic="One", rationale="r", suggested_methodology="m"),
                Recommendation(topic="Two", rationale="r", suggested_methodology="m"),
                Recommendation(topic="Duplicate", rationale="r", suggested_methodology="m"),
            ]
        )

    result = await research_advisor_node(_base_state(), recommend_fn=fake_recommend)
    recs = result["results"]["research_advisor"]["recommendations"]
    assert [r["topic"] for r in recs] == ["One", "Two"]
    assert [r["addresses_gap_id"] for r in recs] == ["gap-1", "gap-2"]


def test_recommendation_requires_exactly_three_points_when_provided():
    from pydantic import ValidationError
    fields = dict(topic="Topic", rationale="Evidence-based rationale", suggested_methodology="Method")
    for count in (0, 1, 2, 4):
        with pytest.raises(ValidationError):
            Recommendation(**fields, necessity_points=[f"Reason {i}" for i in range(count)])
    rec = Recommendation(**fields, necessity_points=["Evidence deficit", "Knowledge to gain", "Potential usefulness"])
    assert len(rec.model_dump()["necessity_points"]) == 3
    # Old saved results and existing test seams remain readable.
    assert Recommendation(**fields).necessity_points == []


async def test_advisor_preserves_three_points_and_gap_link():
    async def fake_recommend(goal, gaps):
        return RecommendationSet(recommendations=[Recommendation(
            topic=gap["title"], rationale=gap["evidence"], suggested_methodology="Study design",
            necessity_points=["Evidence deficit", "Knowledge to gain", "Potential usefulness"],
        ) for gap in gaps])
    result = await research_advisor_node(_base_state(), recommend_fn=fake_recommend)
    for gap, rec in zip(GAPS, result["results"]["research_advisor"]["recommendations"], strict=True):
        assert rec["addresses_gap_id"] == gap["id"]
        assert len(rec["necessity_points"]) == 3
