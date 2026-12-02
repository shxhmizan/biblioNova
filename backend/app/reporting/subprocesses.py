"""Time/RSS supervision complements Linux address-space and CPU rlimits."""

import asyncio
import os
import sys
from pathlib import Path

import psutil


async def isolated(module: str, arguments: list[str], timeout: int, memory_mb: int):
    process = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        module,
        *arguments,
        cwd=str(Path(__file__).resolve().parents[2]),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        env={k: v for k, v in os.environ.items() if k in ("PATH", "LANG", "SYSTEMROOT")},
    )
    communication = asyncio.create_task(process.communicate())

    async def supervise():
        while not communication.done():
            try:
                if psutil.Process(process.pid).memory_info().rss > memory_mb * 1024 * 1024:
                    raise ValueError("Document process exceeded its memory limit")
            except psutil.NoSuchProcess:
                pass
            await asyncio.sleep(0.2)
        return await communication

    try:
        stdout, _ = await asyncio.wait_for(supervise(), timeout)
    except BaseException:
        if process.returncode is None:
            process.kill()
        await process.wait()
        communication.cancel()
        raise
    return process.returncode, stdout
