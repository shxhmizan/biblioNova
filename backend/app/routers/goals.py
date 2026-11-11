from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.goal_suggestions import GoalSuggestions, generate_suggestions, summarize_corpus
from app.services.mcp_tools import parse_and_extract

router = APIRouter(prefix="/goals", tags=["goals"])


class GoalSuggestionRequest(BaseModel):
    raw_bib: str = Field(min_length=1, max_length=100_000_000)


class GoalSuggestionResponse(GoalSuggestions):
    record_count: int
    sampled_count: int
    abstracts_available: int
    skipped_count: int


@router.post("/suggest", response_model=GoalSuggestionResponse)
async def suggest_goals(body: GoalSuggestionRequest) -> GoalSuggestionResponse:
    parsed = await parse_and_extract(body.raw_bib)
    if not parsed["records"]:
        raise HTTPException(status_code=400, detail="No valid BibTeX records found. Check your dataset before requesting suggestions.")
    summary = summarize_corpus(parsed["records"])
    try:
        result = await generate_suggestions(summary)
    except Exception as exc:
        raise HTTPException(status_code=502, detail="AI goal suggestions are unavailable. Try again or write your own research goal.") from exc
    return GoalSuggestionResponse(
        **result.model_dump(), record_count=len(parsed["records"]),
        sampled_count=len(summary["sampled_records"]),
        abstracts_available=summary["abstracts_available"],
        skipped_count=parsed["corpus_stats"]["skipped_count"],
    )
