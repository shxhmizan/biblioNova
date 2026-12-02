"""Real MCP discovery/invocation with a fresh per-job capability snapshot."""

import json
import os
import sys
import tempfile
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from app.mcp_registry import BACKEND_DIR
from app.services.mcp_tools import _structured_content

ROLE_TOOLS = {
    "literature": [
        "search_corpus",
        "get_paper_metadata",
        "get_paper_content",
        "search_evidence",
        "get_source_passage",
    ],
    "writer": [
        "get_analysis_results",
        "get_paper_metadata",
        "search_evidence",
        "get_source_passage",
    ],
    "review": ["get_analysis_results", "search_evidence", "get_source_passage"],
    "external": ["search_external_papers"],
    "coordinator": [
        "get_analysis_results",
        "search_corpus",
        "get_paper_metadata",
        "get_paper_content",
        "search_evidence",
        "get_source_passage",
    ],
}


@asynccontextmanager
async def evidence_client(snapshot, role):
    with tempfile.TemporaryDirectory(prefix="biblionova-mcp-") as directory:
        path = Path(directory) / "evidence.json"
        path.write_text(json.dumps(snapshot))
        path.chmod(0o600)
        params = StdioServerParameters(
            command=sys.executable,
            args=["-m", "mcp_servers.report_evidence.server"],
            cwd=str(BACKEND_DIR),
            env={k: v for k, v in os.environ.items() if k in ("PATH", "LANG", "SYSTEMROOT")}
            | {"REPORT_MCP_SNAPSHOT": str(path), "REPORT_MCP_TOOLS": ",".join(ROLE_TOOLS[role])},
        )
        async with stdio_client(params) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools = (await session.list_tools()).tools
                if {t.name for t in tools} != set(ROLE_TOOLS[role]):
                    raise ValueError("MCP capability discovery mismatch")

                async def call(name, **arguments):
                    if name not in ROLE_TOOLS[role]:
                        raise ValueError("Tool not permitted for this role")
                    return _structured_content(
                        await session.call_tool(
                            name, arguments, read_timeout_seconds=timedelta(seconds=30)
                        )
                    )

                yield call, [t.name for t in tools]
