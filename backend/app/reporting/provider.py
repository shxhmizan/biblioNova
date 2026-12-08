"""OpenRouter schema-bound calls with capability and price checks; no silent model fallback."""

import asyncio
import json
import math
import re
import time
from pathlib import Path

import httpx
from pydantic import ValidationError

from app.config import settings
from app.llm_options import coordinator_options
from app.reporting.autonomy_schemas import Action

PROMPT_VERSION = "proposal.v1"
PROMPT = (Path(__file__).resolve().parents[2] / "agents/prompts/proposal.v1.md").read_text()


async def model_info(model):
    # Public catalog requests are free. Prices are not baked into the application.
    async with httpx.AsyncClient(timeout=20, follow_redirects=False) as client:
        response = await client.get(f"{settings.openrouter_base_url}/models/{model}/endpoints")
        response.raise_for_status()
        data = response.json()["data"]
    endpoints = data.get("endpoints", [])
    required = {"response_format", "structured_outputs", "tools", "max_tokens"}
    order = [x.strip() for x in settings.report_provider_order.split(",") if x.strip()]
    valid = [
        e
        for e in endpoints
        if required <= set(e.get("supported_parameters", []))
        and (not order or e.get("provider_name") in order or e.get("tag") in order)
    ]
    if not valid:
        raise ValueError(
            "No configured endpoint supports schema output, tools and token limits for this model"
        )
    rates = []
    for endpoint in valid:
        price = endpoint.get("pricing", {})
        rates.append((float(price["prompt"]), float(price["completion"])))
    # Reserve against the highest eligible provider rate. Provider may route internally.
    inp, out = max(x[0] for x in rates), max(x[1] for x in rates)
    if settings.report_input_price_per_million is not None:
        inp = max(inp, settings.report_input_price_per_million / 1000000)
    if settings.report_output_price_per_million is not None:
        out = max(out, settings.report_output_price_per_million / 1000000)
    if not math.isfinite(inp + out) or inp < 0 or out < 0:
        raise ValueError("Provider pricing unavailable")
    return {
        "model": model,
        "checked_at": time.time(),
        "input_rate": inp,
        "output_rate": out,
        "providers": order,
        "provider_sort": settings.report_provider_sort,
        "checked_parameters": sorted(required),
        "prompt_version": PROMPT_VERSION,
        "input_limit": settings.report_max_input_tokens,
        "output_limit": settings.report_max_output_tokens,
    }


def estimate(info, input_tokens=None):
    # Two bounded attempts cover one malformed-output recovery. Whole reservation is held
    # when billing is uncertain. The 3x input bound protects approximate token estimates.
    return math.ceil(
        2
        * (
            3
            * (
                input_tokens
                if input_tokens is not None
                else info.get("input_limit", settings.report_max_input_tokens)
            )
            * info["input_rate"]
            + info.get("output_limit", settings.report_max_output_tokens) * info["output_rate"]
        )
        * 1000000
    )


def input_size(system, user, output_schema):
    """Offline planning estimate, not the provider's exact Qwen tokenizer.

    ASCII prose/JSON uses roughly three bytes per token; non-ASCII retains the
    byte bound. Budget reservations retain the full 3x byte upper bound.
    """
    text = system + user + json.dumps(output_schema)
    ascii_bytes = sum(len(part) for part in re.findall(r"[\x00-\x7f]+", text))
    non_ascii_bytes = len(text.encode()) - ascii_bytes
    return math.ceil(ascii_bytes / 3) + non_ascii_bytes + 500


def response_schema(schema, context):
    result = strict_schema(schema.model_json_schema())
    actions = result.get("properties", {}).get("action", {})
    if actions.get("enum") and isinstance(context.get("allowed_actions"), list):
        actions["enum"] = [a for a in actions["enum"] if a in context["allowed_actions"]]
        if not actions["enum"]:
            raise ProviderFailure("No report actions are permitted at this checkpoint.")
    properties = result.get("properties", {})
    if schema.__name__ in ("OutlinePlan", "GraphOutlinePlan", "DraftPlan"):
        combined = schema.__name__ == "DraftPlan"
        if combined:
            properties = result["$defs"]["DraftOutline"]["properties"]
        else:
            properties["chapter_titles"]["items"]["enum"] = [
                "Introduction",
                "Literature Review",
                "Methodology",
            ]
        selected = [p["id"] for p in context.get("available_sources", [])]
        for name in (
            "PlannedSection",
            "IntroductionSection",
            "LiteratureReviewSection",
            "MethodologySection",
        ):
            planned = result.get("$defs", {}).get(name, {}).get("properties", {})
            if selected and planned:
                for field in ("source_ids", "essential_source_ids"):
                    planned[field]["items"]["enum"] = selected
        if combined:
            selected_chapters = context.get("selected_chapters", ["1", "2"])
            for chapter, field in (
                ("1", "introduction"),
                ("2", "literature_review"),
                ("3", "methodology"),
            ):
                properties[field]["minItems"] = 1 if chapter in selected_chapters else 0
                if chapter not in selected_chapters:
                    properties[field]["maxItems"] = 0
        if re.search(
            r"\bone\s+(?:\w+\s+){0,3}section\s+per\s+chapter\b",
            context.get("authenticated_request", ""),
            re.I,
        ):
            if combined:
                for chapter, field in (
                    ("1", "introduction"),
                    ("2", "literature_review"),
                    ("3", "methodology"),
                ):
                    properties[field]["maxItems"] = (
                        1 if chapter in context.get("selected_chapters", ["1", "2"]) else 0
                    )
            else:
                properties["sections"]["maxItems"] = 2
    if actions.get("enum"):
        if context.get("permitted_paper_ids"):
            properties["paper_ids"]["items"]["enum"] = context["permitted_paper_ids"]
        if context.get("scope"):
            properties["section_id"]["enum"] = [""] + context["scope"]
        if context.get("retrieved_passage_ids"):
            properties["passage_id"]["enum"] = [""] + context["retrieved_passage_ids"]
    return result


def request_size(schema, context, prompt=None):
    system = (prompt or PROMPT) + "\nRequested output schema: " + schema.__name__
    return input_size(
        system, json.dumps(context, ensure_ascii=False), response_schema(schema, context)
    )


def numeric(value):
    try:
        value = float(value)
        return value if math.isfinite(value) and value >= 0 else None
    except (TypeError, ValueError, OverflowError):
        return None


class ProviderFailure(Exception):
    def __init__(self, message, usage=None, retryable=False, retry_after=15):
        super().__init__(message)
        self.usage = usage or {}
        self.retryable = retryable
        self.retry_after = retry_after


async def generate(info, schema, context, request_id, *, prompt=None, on_progress=None):
    if info.get("checked_at") and time.time() - info["checked_at"] > 3600:
        raise ProviderFailure(
            "Model capability/price checks expired. Resume or retry to refresh them before "
            "another paid request."
        )
    system = (prompt or PROMPT) + "\nRequested output schema: " + schema.__name__
    user = json.dumps(context, ensure_ascii=False)
    # Include schema and framing in the offline planning estimate.
    output_schema = response_schema(schema, context)
    input_bound = input_size(system, user, output_schema)
    if input_bound > info.get("input_limit", settings.report_max_input_tokens):
        raise ProviderFailure(
            "Input exceeds token budget. Reduce the section context or evidence collection."
        )
    if not settings.openrouter_api_key:
        raise ProviderFailure("OpenRouter key is not configured; manual writing remains available.")
    usage = {
        "input_tokens_estimate": input_bound,
        "input_estimator": "ascii-3-byte-nonascii-byte-bound-v1",
        "calls": [],
        "cost_micros": 0,
        "estimated_cost": False,
    }
    for attempt in range(2):
        input_bound = input_size(system, user, output_schema)
        if input_bound > info.get("input_limit", settings.report_max_input_tokens):
            raise ProviderFailure("Corrective context exceeds the input limit.", usage)
        payload = {
            "model": info["model"],
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "max_tokens": info.get("output_limit", settings.report_max_output_tokens),
            "provider": {"require_parameters": True, "allow_fallbacks": False},
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": schema.__name__,
                    "strict": True,
                    "schema": output_schema,
                },
            },
        }
        if schema is Action or schema.__name__ == "InterventionDecision":
            payload.update(coordinator_options(info["model"]))
        elif not info["model"].startswith("anthropic/claude-haiku-5.5"):
            payload["temperature"] = 0.2
        if info.get("providers"):
            payload["provider"]["order"] = info["providers"]
        else:
            payload["provider"]["sort"] = info.get("provider_sort", settings.report_provider_sort)
        request_started = time.monotonic()
        try:
            # Bound total duration too: read timeouts alone reset on keepalive bytes.
            async with asyncio.timeout(180):
                async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=15)) as client:
                    from app.reporting.streaming import completion

                    r = await completion(
                        client,
                        f"{settings.openrouter_base_url}/chat/completions",
                        payload,
                        {
                            "Authorization": f"Bearer {settings.openrouter_api_key}",
                            "X-Title": "BiblioNova Report Generation",
                            "X-Request-ID": request_id,
                        },
                        on_progress,
                    )
        except ProviderFailure as exc:
            exc.usage = usage
            raise
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            raise ProviderFailure(
                "Could not connect to the provider; retry scheduled.",
                usage,
                retryable=not usage["calls"],
            ) from exc
        except (httpx.RequestError, TimeoutError) as exc:
            raise ProviderFailure(
                (
                    "Provider connection failed; billing is uncertain. Retry "
                    "explicitly after checking usage."
                ),
                usage,
            ) from exc
        if r.status_code == 429:
            retry_after = min(
                120,
                max(
                    5,
                    int(r.headers.get("retry-after", "15"))
                    if r.headers.get("retry-after", "15").isdigit()
                    else 15,
                ),
            )
            raise ProviderFailure(
                f"Provider rate limit. Retry after {retry_after} seconds.",
                usage,
                retryable=not usage["calls"],
                retry_after=retry_after,
            )
        if r.status_code >= 500 or r.status_code == 408:
            raise ProviderFailure(
                f"Provider failure (HTTP {r.status_code}); billing is uncertain.", usage
            )
        if r.status_code != 200:
            try:
                error = r.json().get("error", {})
                metadata = error.get("metadata") or {}
                raw = metadata.get("raw", "{}")
                detail = json.loads(raw) if isinstance(raw, str) else raw
                detail = detail.get("error", detail) if isinstance(detail, dict) else {}
                usage["provider_error"] = {
                    "status": r.status_code,
                    "message": str(error.get("message", ""))[:600],
                    "provider": str(metadata.get("provider_name", ""))[:100],
                    "detail": str(detail.get("message", ""))[:600],
                }
            except (ValueError, AttributeError, TypeError):
                pass
            raise ProviderFailure(
                f"Provider rejected generation (HTTP {r.status_code}); no draft was changed.", usage
            )
        try:
            raw = r.json()
        except ValueError as exc:
            raise ProviderFailure(
                "Provider returned unreadable data; billing is uncertain.", usage
            ) from exc
        if not isinstance(raw, dict):
            raise ProviderFailure(
                "Provider returned an invalid response envelope; billing is uncertain.", usage
            )
        actual = raw.get("usage")
        actual = actual if isinstance(actual, dict) else {}
        cost = numeric(actual.get("cost"))
        estimated = cost is None
        # Missing usage uses the byte upper bound, not the token planning estimate.
        charge = (
            (
                input_bound * 3 * info["input_rate"]
                + info.get("output_limit", settings.report_max_output_tokens) * info["output_rate"]
            )
            if estimated
            else cost
        )
        usage["cost_micros"] += math.ceil(charge * 1000000)
        usage["estimated_cost"] |= estimated
        details = actual.get("completion_tokens_details")
        details = details if isinstance(details, dict) else {}
        usage["calls"].append(
            {
                "request_id": raw.get("id"),
                "model": raw.get("model") or info["model"],
                "requested_model": info["model"],
                "provider": raw.get("provider"),
                "prompt_tokens": actual.get("prompt_tokens"),
                "completion_tokens": actual.get("completion_tokens"),
                "reasoning_tokens": details.get("reasoning_tokens"),
                "cost_usd": cost,
                "attempt": attempt + 1,
                "duration_seconds": round(time.monotonic() - request_started, 3),
                "role": schema.__name__,
                "section": (
                    context["section"].get("id")
                    if isinstance(context.get("section"), dict)
                    else context.get("section")
                ),
                "routing": info.get("provider_sort"),
            }
        )
        choices = raw.get("choices")
        choice = choices[0] if isinstance(choices, list) and choices else {}
        choice = choice if isinstance(choice, dict) else {}
        error = raw.get("error") or choice.get("error")
        if error:
            code = error.get("code") if isinstance(error, dict) else "unknown"
            # Never expose the provider's raw error: it may echo source text or credentials.
            raise ProviderFailure(
                f"Provider reported a generation error "
                f"(code {code if isinstance(code, int) else 'unknown'}); "
                "saved writing is preserved.",
                usage,
            )
        try:
            if choice.get("finish_reason") != "stop":
                raise ValueError("Incomplete provider output")
            output = schema.model_validate_json(choice["message"]["content"]).model_dump()
            permitted = output_schema.get("properties", {}).get("action", {}).get("enum")
            if permitted and output.get("action") not in permitted:
                raise ValueError("Provider selected an unavailable action")
            properties = output_schema.get("properties", {})
            for field in ("section_id", "passage_id"):
                values = properties.get(field, {}).get("enum")
                if values and output.get(field) not in values:
                    raise ValueError("Provider selected an inaccessible identifier")
            paper_ids = properties.get("paper_ids", {}).get("items", {}).get("enum")
            if paper_ids and any(p not in paper_ids for p in output.get("paper_ids", [])):
                raise ValueError("Provider selected an inaccessible paper")
            return output, usage
        except (
            ValidationError,
            ValueError,
            KeyError,
            IndexError,
            TypeError,
            AttributeError,
        ) as exc:
            if isinstance(exc, ValidationError):
                issues = [
                    {"type": e["type"], "loc": list(e["loc"]), "message": e["msg"][:200]}
                    for e in exc.errors(include_input=False, include_url=False)[:8]
                ]
            else:
                issues = [{"type": type(exc).__name__, "message": "Invalid or incomplete output"}]
            usage.setdefault("validation_errors", []).append(
                {"attempt": attempt + 1, "issues": issues}
            )
            if attempt:
                raise ProviderFailure(
                    "Provider output did not satisfy the schema after bounded recovery.", usage
                ) from None
            user += (
                "\nPrevious output was invalid. Return complete JSON that satisfies "
                "every schema field. Correct these validation issues: " + json.dumps(issues)
            )
    raise ProviderFailure("Generation failed", usage)


def strict_schema(value):
    """Strict provider schemas require every property, including empty citation lists."""
    if isinstance(value, dict):
        result = {k: strict_schema(v) for k, v in value.items() if k != "default"}
        if result.get("type") == "string" and "pattern" in result:
            # XGrammar rejects regex/length combinations; Pydantic checks both locally.
            result.pop("minLength", None)
            result.pop("maxLength", None)
        if result.get("type") == "object":
            result["additionalProperties"] = False
            result["required"] = list(result.get("properties", {}))
        return result
    if isinstance(value, list):
        return [strict_schema(v) for v in value]
    return value
