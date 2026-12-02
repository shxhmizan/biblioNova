"""Opt-in paid provider connectivity check. Never called by the application or test suite."""

import argparse
import asyncio
import json

from app.config import settings
from app.reporting.provider import estimate, generate, model_info
from app.reporting.schemas import SectionContent


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--allow-paid", action="store_true")
    parser.add_argument("--max-cost-usd", type=float, default=0.01)
    args = parser.parse_args()
    if not args.allow_paid or not 0 < args.max_cost_usd <= 0.02:
        parser.error("Explicit --allow-paid and a budget in (0, 0.02] are required")
    info = await model_info(settings.report_writer_model)
    info.update(input_limit=6000, output_limit=256)
    reservation = estimate(info) / 1000000
    if reservation > args.max_cost_usd:
        raise SystemExit(
            f"Conservative two-attempt estimate ${reservation:.5f} exceeds the allowed budget"
        )
    _, usage = await generate(
        info,
        SectionContent,
        {
            "task": (
                "Connectivity test only. Return a single proposed_work paragraph "
                "saying that a study will be planned. No factual claims or citations."
            ),
        },
        "report-opt-in-smoke",
    )
    print(
        json.dumps(
            {"model": info["model"], "maximum_estimate_usd": reservation, "usage": usage}, indent=2
        )
    )


if __name__ == "__main__":
    asyncio.run(main())
