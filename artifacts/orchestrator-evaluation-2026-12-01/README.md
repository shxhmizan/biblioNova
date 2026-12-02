# Shared orchestrator selection — 1 December 2026

Selected `anthropic/claude-haiku-5.5` for analysis routing and report action selection.
Both now read `ORCHESTRATOR_MODEL`. Other analysis agents retain `OPENROUTER_MODEL`;
report writer, literature and reviewer retain their existing Qwen settings.

This is a practical initial choice based on current endpoint compatibility, public
prices, and a small synthetic check. It is not proof of the best model across all
tasks or of a particular full-report completion time.

## Research

Official sources checked on 1 December 2026:

- [Anthropic Haiku 5.5 release and pricing](https://www.anthropic.com/claude-haiku-5-5):
  intended for narrow, high-volume tasks; base pricing USD 0.10 input / 0.50 output
  per million tokens for prompts up to 100K. Larger prompts have higher pricing.
  Vendor benchmarks are not BiblioNova evaluations.
- [OpenRouter Haiku 5.5](https://openrouter.ai/anthropic/claude-haiku-5.5) and its
  [endpoint catalog](https://openrouter.ai/api/v1/models/anthropic/claude-haiku-5.5/endpoints):
  eligible endpoints support tools, structured outputs, response_format and max_tokens.
  Temperature is not advertised. Adaptive thinking is on by default; short
  coordinator decisions explicitly disable it.
- [Haiku 4.5](https://openrouter.ai/anthropic/claude-haiku-4.5): USD 1 / 5 per million.
- [GPT-4.1 mini](https://openrouter.ai/openai/gpt-4.1-mini): USD 0.40 / 1.60 per million.
- [Qwen3 235B A22B 2507](https://openrouter.ai/qwen/qwen3-235b-a22b-2507): listed from
  USD 0.09 / 0.55 per million; endpoint and service-tier prices vary.
- [GPT-5 mini](https://openrouter.ai/openai/gpt-5-mini) and
  [Gemini 3 Flash Preview](https://openrouter.ai/google/gemini-3-flash-preview)
  were also reviewed for price and schema capabilities, but not paid-tested here.

## Small synthetic comparison

Three cases per model: selective analysis routing, first report action, and
retrieving evidence instead of drafting or obeying instructions in source text.
The last two include simple untrusted-source instructions. These are not a security
benchmark. No papers, credentials or user project content were sent as prompt data.
No MCP tools or database mutations were executed by this check.

| Model | Expected decisions / schema checks | Median request duration |
| --- | --- | --- |
| Haiku 5.5 | 3/3 | 2.173 seconds |
| Haiku 4.5 | 2/3 (asked for clarification on the evidence case) | 4.099 seconds |
| GPT-4.1 mini | 2/3 (schema validation failed on the evidence case) | 2.125 seconds |
| Qwen3 235B A22B 2507 | 3/3 | 6.448 seconds |

One run per case; provider selection, load, output length, and tokenizer differed.
Medians include the failed case. There are no confidence intervals or repeated-run
accuracy estimates. These results cannot establish a general speed ranking.
Haiku's three successful comparison calls reported USD 0.0005038 combined.
One failed-schema GPT response did not retain usage in the original result, so the
saved file does not establish an exact total evaluation bill. The comparison used
an application-side USD 0.12 conservative reservation cap, not a provider account cap.

Raw records: `synthetic-results.json`. To intentionally repeat paid testing, run
`../artifacts/orchestrator-evaluation-2026-12-01/synthetic-check.py --allow-paid`
using the backend Python environment from the backend directory. Reruns write a
separate file and do not overwrite the original evidence.

## Integration validation

- 45 targeted offline tests passed: shared settings, analysis routing, report
  autonomy and provider-response recovery. Ruff checks passed for changed Python files.
- Both actual application call paths passed live synthetic smoke checks using
  Haiku 5.5: analysis selected the bibliometric specialist (2.815 s), and report
  selected inspect_analysis (3.127 s). See `integration-smoke.json`.
- The report smoke used the real report prompt/schema and capability/price lookup.
  The analysis smoke used the real routing prompt and LangChain structured-output path.
- No full report, academic accuracy, production deployment or browser flow was tested.

## Activation and migration

`backend/.env` now sets `ORCHESTRATOR_MODEL=anthropic/claude-haiku-5.5`; the old
`REPORT_COORDINATOR_MODEL` entry was removed. That old environment key is retired
and ignored. `settings.report_coordinator_model` is a compatibility accessor for
the shared setting, not a separate override.

Fresh Python processes were verified to load the shared model. Existing API/worker
processes were not restarted. Restart them when idle, without interrupting paid work.
Already-started report runs retain their saved model snapshots, even on resume;
new report runs use the shared model after the processes load the configuration.

To select another shared model later, change ORCHESTRATOR_MODEL and verify its
request-parameter compatibility. Content models need not change. Tool permissions,
budget reservations, schema validation, saved revisions and routine-action shortcuts
remain in place. Full-report latency still depends on evidence retrieval, Qwen
writing/review calls, retries and sequential workflow stages.
