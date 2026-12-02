"""Literature role in the persisted proposal workflow; never part of analysis routing.

The host supplies evidence obtained through the role-scoped MCP client. This node has
no filesystem, SQL, network-fetch or model-selected project-ID capability.
"""

from app.reporting.provider import generate
from app.reporting.schemas import LiteratureOutput, RecommendationOutput


async def literature_review_node(context, model_info, request_id, *, recommend=False):
    schema = RecommendationOutput if recommend else LiteratureOutput
    return await generate(model_info, schema, context, request_id)
