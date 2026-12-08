"""Provider SSE and display-only text projection; never a report-content parser."""

import json
import re

import httpx

FIELDS = {
    "SectionContent": {"text"},
    "ParagraphEdits": {"text"},
    "DraftPlan": {"working_title", "problem", "objectives", "recommended_method", "rationale"},
    "ResearchPlan": {"working_title", "problem", "objectives", "scope", "approach"},
    "OutlinePlan": {"title"},
}


def preview_text(content, fields):
    """Read public string values from an incomplete JSON response, excluding citations/reasoning."""
    values, key = [], None
    for match in re.finditer(r'"(?:[^"\\]|\\.)*(?:"|$)', content):
        token = match.group()
        if content[match.end() :].lstrip().startswith(":"):
            try:
                key = json.loads(token)
            except ValueError:
                key = None
        elif key in fields:
            # A delta may end inside an escape sequence. Wait for the missing characters.
            candidates = [token, token + '"'] + [token[:-trim] + '"' for trim in range(1, 7)]
            for raw in candidates:
                try:
                    value = json.loads(raw)
                    if isinstance(value, str):
                        values.append(value)
                    break
                except ValueError:
                    continue
            key = None
        else:
            key = None
    return "\n\n".join(values)[:32000]


async def completion(client, url, payload, headers, on_progress=None):
    if on_progress is None:
        return await client.post(url, json=payload, headers=headers)
    from app.reporting.provider import ProviderFailure

    # OpenRouter includes usage in the final chunk; stream_options is unnecessary and
    # can conflict with strict provider parameter routing.
    payload = payload | {"stream": True}
    async with client.stream("POST", url, json=payload, headers=headers) as response:
        if response.status_code != 200:
            await response.aread()
            return response
        raw, content, finish, data_lines, done = {}, "", None, [], False
        await on_progress("")
        async for line in response.aiter_lines():
            if line.startswith(":"):
                continue
            if line.startswith("data:"):
                data_lines.append(line[5:].lstrip(" "))
                continue
            if line or not data_lines:
                continue
            data, data_lines = "\n".join(data_lines), []
            if data == "[DONE]":
                done = True
                break
            try:
                chunk = json.loads(data)
                if not isinstance(chunk, dict):
                    raise ValueError()
            except ValueError as exc:
                raise ProviderFailure("Invalid provider stream; billing is uncertain") from exc
            for key in ("id", "model", "provider", "usage", "error"):
                if chunk.get(key) is not None:
                    raw[key] = chunk[key]
            if chunk.get("error"):
                # Preserve any reported usage; the caller sanitizes the error.
                return httpx.Response(200, json=raw)
            for choice in chunk.get("choices") or []:
                if choice.get("index", 0) != 0:
                    continue
                if choice.get("error") or choice.get("finish_reason") == "error":
                    raw["error"] = choice.get("error") or {"code": 502}
                    return httpx.Response(200, json=raw)
                delta = choice.get("delta") or {}
                text = delta.get("content")
                if isinstance(text, str):
                    content += text
                    if len(content) > 200000:
                        raise ProviderFailure(
                            "Provider stream exceeded its bound; billing is uncertain"
                        )
                    await on_progress(content)
                if choice.get("finish_reason"):
                    finish = choice["finish_reason"]
        if not done:
            raise ProviderFailure("Provider stream ended before completion; billing is uncertain")
        raw["choices"] = [{"finish_reason": finish, "message": {"content": content}}]
        return httpx.Response(200, json=raw)
