"""Shared request options for short coordinator decisions, not content generation."""


def coordinator_options(model: str) -> dict:
    # Haiku 5.5 has adaptive thinking on by default and does not accept temperature.
    # Bounded routing/action selection uses non-thinking mode in both workflows.
    if model.startswith("anthropic/claude-haiku-5.5"):
        return {"reasoning": {"enabled": False}}
    return {"temperature": 0}
