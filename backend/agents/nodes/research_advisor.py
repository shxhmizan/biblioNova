"""Research Advisor node: one recommendation per gap, strictly 1:1.

PDF creation belongs to the reviewed report workflow, never to analysis.
"""

import json
from collections.abc import Awaitable, Callable
from string import Template

from langchain_openai import ChatOpenAI

from agents.events import EventSink, noop_sink
from agents.llm_retry import invoke_with_retry
from agents.prompts_loader import load_prompt
from agents.schemas import RecommendationSet
from agents.state import GraphState
from app.config import settings

RecommendFn = Callable[[str, list[dict]], Awaitable[RecommendationSet]]


def build_advisor_llm() -> ChatOpenAI:
    return ChatOpenAI(
        model=settings.openrouter_model,
        api_key=settings.openrouter_api_key,
        base_url=settings.openrouter_base_url,
        temperature=0.3,
        max_tokens=4096,
    )


async def _llm_recommend(goal: str, gaps: list[dict]) -> RecommendationSet:
    prompt = Template(load_prompt("research_advisor.v1.md")).safe_substitute(
        goal=goal, gaps_json=json.dumps(gaps, indent=2)
    )
    llm = build_advisor_llm().with_structured_output(RecommendationSet, method="json_schema")
    async def invoke():
        result = await llm.ainvoke(prompt)
        if any(len(rec.necessity_points) != 3 or any(not point.strip() for point in rec.necessity_points) for rec in result.recommendations):
            raise ValueError("Each recommendation requires three non-empty necessity points")
        return result

    return await invoke_with_retry(invoke)


async def recommend(
    goal: str, gaps: list[dict], recommend_fn: RecommendFn | None = None
) -> RecommendationSet:
    fn = recommend_fn or _llm_recommend
    return await fn(goal, gaps)


async def research_advisor_node(
    state: GraphState,
    event_sink: EventSink = noop_sink,
    recommend_fn: RecommendFn | None = None,
) -> GraphState:
    await event_sink("agent_started", "research_advisor", {})

    gaps = state["results"]["insights_reporting"]["gaps"]
    recommendation_set = await recommend(state["goal"], gaps, recommend_fn)

    produced = len(recommendation_set.recommendations)
    if produced < len(gaps):
        raise RuntimeError(
            f"Research Advisor produced {produced} "
            f"recommendations for {len(gaps)} gaps — must be exactly 1:1."
        )
    # Providers occasionally return a duplicate concluding recommendation even
    # when constrained by JSON schema and the prompt. Mapping is positional, so
    # extra entries cannot safely address an additional real gap. Keep the
    # first N validated entries, disclose the correction in the event trace,
    # and allow the deterministic analysis already completed to remain usable.
    recommendations_for_gaps = recommendation_set.recommendations[: len(gaps)]
    for gap, rec in zip(gaps, recommendations_for_gaps, strict=True):
        rec.addresses_gap_id = gap["id"]

    recommendations = [r.model_dump() for r in recommendations_for_gaps]

    await event_sink(
        "agent_completed",
        "research_advisor",
        {
            "recommendation_count": len(gaps),
            "produced_recommendation_count": produced,
            **({"discarded_extra_recommendations": produced - len(gaps)} if produced > len(gaps) else {}),
        },
    )

    return {
        **state,
        "results": {
            **state.get("results", {}),
            "research_advisor": {"recommendations": recommendations},
        },
    }
