# Autonomous research writing

New conversational requests use the versioned dependency graph described in [the hybrid workflow guide](report-dependency-workflow.md). Existing runs retain their saved legacy workflow and model snapshots.

The default `/reports` experience accepts one instruction attached to a completed analysis. The assistant selects literature, inspects evidence, proposes a research plan, adapts an outline, writes sections, checks them and prepares an editable DOCX. PDF is available from the same saved revision. Existing bibliometric analysis reports and the guided expert workspace remain available. No analysis is rerun when writing a report.

## Coordinator and checkpoints

`app/reporting/autonomy.py` extends the existing PostgreSQL job queue. Each leased `autonomy` job observes the current checkpoint, asks the coordinator model for one typed `Action`, validates that action against server-side preconditions, executes it, inspects its result, and atomically persists the next checkpoint/job. PostgreSQL already supplies durable leases, cancellation and budget locks, so a second LangGraph checkpoint backend is unnecessary here. The analysis LangGraph is unchanged.

This is schema-based action selection, not a fixed retrieval sequence or an unrestricted agent conversation. The coordinator sees only currently allowed actions and compact observations. It chooses which MCP capability to invoke and with what bounded arguments; the host then invokes that actual discovered MCP tool. Native provider function-call messages are not used for this coordinator. Tool discovery/invocation still uses the MCP Python SDK and a private, per-job capability snapshot.

Allowed capabilities include inspecting saved analysis, searching the corpus, reading metadata/content/exact passages, searching selected evidence, explicit external discovery, source selection, literature notes, research planning, outline planning, section writing/revision, constrained diagrams, advisory validation, clarification, answering questions, export and finish. Access to shell, arbitrary URLs, SQL and filesystem paths is never offered to the model.

`ReportRun` persists the instruction, edit scope, consent, permissions, observations, source IDs, completed/reviewed sections and action counters. `ReportMessage` has monotonic project-local sequence numbers; `ReportQuestion` persists stable IDs, run/revision, answer state and resolved decisions. Migration `d9e0f1a2b345` adds these tables with RLS enabled; it does not rewrite old project JSON or human approvals.

The coordinator is bounded to 80 actions, two external searches, two clarification questions, one advisory correction round and one automatic recovery after deterministic output rejection. Repeated identical unproductive actions pause the run. Provider JSON recovery remains bounded to two attempts per call. Each action can make at most two model calls, and reserves for all four potential schema attempts before starting. Errors retain completed writing and usage records. Browser disconnects do not cancel work.

## Decisions and review

New runs use the draft-first pipeline described in [report-generation.md](report-generation.md#draft-first-pipeline-and-methodology).
It combines planning, reuses a shared evidence matrix, runs two independent writers,
and performs one complete-draft AI review with paragraph-specific corrections.
Older saved runs retain their previous section-review workflow. Proposed methodology
recommendations appear in the workspace and export appendix; the infographic agent
stores an owned PNG and embeds it in the report. Historical static diagrams retain
their original renderer.

Autonomous mode is explicitly recorded in project state. Historical `approvals` remain human-only. `delegation` records the authenticated user's grant of routine decision authority, provider consent and external-search permission. A technically selected evidence manifest uses the existing evidence infrastructure without inserting any approval record.

Decisions distinguish explicit user instructions, inferred preferences (where used), agent defaults, evidence-derived facts, proposed research decisions and unresolved assumptions. Research methods are proposed, never claimed as performed or personally approved. Technical validation is separate from `user_review`. Export does not need an artificial approval gate, and exported autonomous documents are labelled AI-generated drafts until the user explicitly marks a revision reviewed.

A new instruction supersedes the old run and cancels its pending work. Running requests must pass both the job lease and current revision checks before another paid call or draft write. Chapter/section edits have server-fixed scopes; unrelated content is preserved. “This paragraph/section” can carry the currently selected section as authenticated UI context. Questions use read-only actions. Undo restores an immutable revision into a new revision, preserving history.

## Questions, stopping and resume

Questions appear only for consequential missing information or conflicts; ordinary source, objective and outline choices are delegated. Requests for actual Results and Discussion without actual results prompt for results or a future-study proposal. Optional preferences can use **Choose for me**, recorded as an agent default rather than human approval. Dismissing the inline question leaves the question pending. Duplicate answers are idempotent; conflicting or stale answers are rejected. Explicit resume can reissue a stale question against the current revision.

Stop prevents subsequent paid steps and late writes. Completed work remains saved. Resume refreshes current model capability/pricing data, rebases on the saved revision and creates a new checkpoint key. A provider timeout can have uncertain billing; the held reservation is conservatively charged and explicit resume is required. With spending limits enabled, budget exhaustion is `budget_wait`, and Details can adjust the report limit within the configured maximum.

`REPORT_SPENDING_LIMIT_ENABLED=false` disables dollar-budget enforcement for existing and new reports. The UI shows **No spending limit**; reservations and actual or estimated charges are still recorded. The local development environment uses this mode at the user's request. Other installations default to enforcing the report budget. Restart the report worker after changing this setting. Provider account credit, rate limits, token bounds, cancellation, authorization and the run's action/recovery guards still apply. The standalone paid smoke-test CLI always enforces its explicit test budget.

The fixed 20-evidence-tool cutoff has been removed. After two consecutive metadata searches without retrieved passages, the workflow reads selected-source passages through `search_evidence`. If that also yields no passages, it asks for sources or a covered direction rather than repeatedly rephrasing the same search.

## Evidence, templates and figures

Only accessible, selected literature can support citations. The model must first retrieve passage IDs through its permitted tools. Each section stores the actual passages supplied after context reduction, exact quotes and job provenance. Deterministic checks reject inaccessible sources, incorrect IDs, nonmatching quotes, short filler and repeated/duplicated sections. Advisory support checks examine sections individually and may request a bounded revision. Neither quote matching nor LLM review guarantees that a research claim is true.

Abstract-only corpora are supported. Missing full-text details remain limitations. No arbitrary remote PDF fetch is introduced; external discovery uses configured OpenAlex/arXiv adapters only when authorized. “Only these/uploaded papers” disables external expansion. Selected source content goes to the configured model provider once the user consents for that report; cover identity fields are excluded.

Optional example PDFs are parsed by bounded background jobs using the existing isolated parser. Only heading candidates and physical page indices are passed as untrusted structural input. They are stored in `template_source`, separately from citation evidence. Prose, identities, declarations, signatures and results are not copied into proposals. An initial run can wait for an attached example to finish parsing without asking the user for another approval. OCR remains unavailable; unreadable examples fail clearly.

New generation supports Chapter 1 Introduction, Chapter 2 Literature Review and Chapter 3 Methodology, with user-selected chapter scope. Previously written chapters remain preserved when another chapter is generated. New exports use the reference thesis layout and standard APA 7 CSL references; historical export versions remain readable. Structure, citation style and rendering are separate concepts. Exact IEEE formatting is unavailable and the assistant discloses this; numbered references alone would not establish IEEE compliance.

Historical/static figures are constrained plain-text diagram specifications (2–8 sequential nodes), rendered by trusted Matplotlib code with the noninteractive Agg backend. New draft-first methodology infographics use the configured OpenRouter image agent and private PNG storage. Captions identify proposed methodology/architecture and retain the run/brief provenance. No generated code executes. Existing publication charts still use saved analysis data. Diagrams, comparison tables, page numbers and TOC fields are included in deterministic exports. Word may require refreshing fields after subsequent edits.

## Scopus parser correction

Before correction, the supplied 50-block export parsed as 29 valid records and zero skipped records: all 21 `@CONFERENCE` blocks were silently ignored. It now parses as 50 valid records with zero skipped records (23 articles, 21 conferences, 6 books). One reused key (`Chahar2025`) belongs to records with different DOIs; they receive distinct internal IDs while preserving their original key. This does not assert that either DOI is externally verified.

Conference records normalize to `inproceedings` while retaining `original_entry_type`, source and parser-version provenance. Scopus's `journal` venue is retained without inventing a booktitle. Author/index keyword aliases are preserved and combined. Both `Times Cited:` and `Cited by:` notes are recognized. Explicit zero is retained; unavailable counts are `null`, including arXiv's unavailable citation counts. Acquisition review displays Unknown instead of manufacturing zero.

Malformed/unsupported substantive entries are included in skipped accounting; BibTeX directives are explicitly excluded. Existing duplicate-key skipping remains for records without evidence that their DOIs differ. WoS field validation remains supported. A coverage audit on run creation compares the corrected parser with persisted historical records and displays/exports discrepancies. It never replaces those records or recomputes historical statistics.

## Running locally

```bash
# Use the same local DATABASE_URL for API, migration and worker.
cd backend
uv run alembic upgrade head
uv run python -m app.reporting.jobs
```

The inspected local API uses PostgreSQL on port 5433:

```bash
DATABASE_URL='postgresql+psycopg://biblioagent:biblioagent@127.0.0.1:5433/biblioagent' make report-worker
```

Set `OPENROUTER_API_KEY` only on the server. `ORCHESTRATOR_MODEL` controls both analysis routing and report action selection and defaults to `anthropic/claude-haiku-5.5`. `REPORT_COORDINATOR_MODEL` is retired and ignored; remove it from environment files. `REPORT_WRITER_MODEL`, `REPORT_LITERATURE_MODEL` and `REPORT_REVIEW_MODEL` still default to `qwen/qwen3-235b-a22b-2507`. `OPENROUTER_MODEL` remains the model for the other analysis/content agents. Haiku 5.5 coordinator calls disable adaptive thinking and omit unsupported temperature; action schemas and host-side tool restrictions still apply. Existing report runs keep their saved model snapshots, including when resumed: this change applies to newly created runs. Restart idle API/worker processes to load configuration, without interrupting active paid work. Existing report token, output, concurrency, provider-order, price ceiling, storage and per-report budget settings apply. Prices/capabilities come from the current OpenRouter endpoint catalog. No silent model fallback is introduced. Catalog snapshots expire after an hour and require explicit resume to refresh before further spending.

API and workers share PostgreSQL and private report storage; multiple worker processes use the same concurrency lock and leases. Parsing/rendering subprocesses use an explicit backend working directory, independent of how the worker was launched. Report deletion removes conversations, questions, runs, source records, passages, revisions and stored files. There is no cross-tenant cache or public download URL. Existing authenticated/guest ownership checks apply to every conversation, run, question, source and file route.

## Validation and paid evaluation

```bash
cd backend
uv run pytest
REPORT_SCOPUS_SAMPLE='/absolute/path/to/permitted.bib' uv run pytest tests/test_bibtex_parser_server.py -q
REPORT_TEST_DATABASE_URL='postgresql+psycopg://.../report_validation' uv run pytest tests/test_report_postgres.py -q
cd ../frontend
npx tsc --noEmit
npm run lint
node --test lib/*.test.mjs
npm run build
```

Normal tests use mocked provider responses; real MCP discovery, queue checkpoints, source isolation and renderer subprocesses are exercised. Fixture prose tests execution, not research quality. Browser verification used an isolated local API with a fixed **test-only** identity and a mocked provider, with paid access disabled. This did not change application authentication. Checks covered desktop conversation, source inspection, autosave, persisted clarification, stopping/resuming, a DOCX download, and a 400px mobile workspace/navigation. Representative exports were rendered separately: the seven-page PDF has matching TOC/table/figure destinations, readable captions, a proposed-method diagram and a draft label. Native Word opened the new DOCX and offered field-update controls, but the computer-use window became unavailable during the final refresh, so post-refresh Word pagination remains unverified. Select all and update fields in Word after layout and subsequent edits. The packaged DOCX contains only internal TOC, sequence and page fields, with no external relationships.

Final validation: 166 backend tests passed with the real Scopus sample enabled; the opt-in PostgreSQL test was run separately and passed. Twenty-three frontend tests, TypeScript, ESLint, Ruff and the production build passed. The conversation migration was rolled back and reapplied successfully only in the disposable database. The real reference PDF extracted as 77 pages and 112 passages. The normal local worker processed a temporary nonpaid DOCX job for zero charged microdollars; its fixture rows and file were removed. The normal API, frontend and worker were left running; no commit, push, deployment or production configuration change was performed.

The new autonomous coordinator has **not** been evaluated with paid model calls in this upgrade. Prior guided-stage connectivity checks do not establish autonomous quality. An opt-in full-coordinator smoke command requires a migrated, disposable local database named `report_validation` and explicit authorization to spend:

```bash
cd backend
REPORT_TEST_DATABASE_URL='postgresql+psycopg://...@127.0.0.1:55432/report_validation' \
REPORT_MAX_OUTPUT_TOKENS=1000 \
uv run python -m app.reporting.autonomy_smoke --allow-paid \
  --max-cost-usd 0.02 --bibtex '/absolute/path/to/permitted.bib'
```

Do not point this command at a user/production database or run another worker against that isolated database during evaluation. It creates a clearly labelled fixture source session, runs the actual coordinator and MCP tools, and prints usage, status and export IDs. A paused/incomplete run is reported as incomplete. The USD0.02 value is a reservation limit for the test report, not a guaranteed report price or evidence of academic quality.

Official documentation checked: [OpenRouter structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs), [current Qwen endpoint capabilities/prices](https://openrouter.ai/api/v1/models/qwen/qwen3-235b-a22b-2507/endpoints), [MCP client concepts](https://modelcontextprotocol.io/docs/learn/client-concepts), and [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence).


## Failure recovery and progress

After research planning, the worker advances routine outline, diagram, section-writing,
review and export steps directly through the existing allowed-action checks. These
transitions no longer require a separate paid coordinator decision. Source selection,
clarification, direction changes, read-only questions and error recovery still use the
coordinator. Explicit external search is not bypassed. Each content call retains its
own atomic budget reservation, cached response, cancellation and revision fences;
section reviews and citation validation are unchanged. In the deterministic three-section
test with a diagram, four coordinator calls remain and nine routine coordinator calls
are avoided. This is a call-count regression check, not a live latency benchmark.
Restart an idle report worker to load this code; do not interrupt an in-flight paid call.

The workspace shows a persistent run status, current task, sections written, request elapsed time (including pauses), retry attempt, saved revision, Stop/Resume, and a diagnostic job ID. The activity bar is indeterminate; it is not a promised completion percentage. Polling/browser disconnects do not cancel jobs.

OpenRouter usage fields and nested reasoning details may be null or absent. They are normalized, missing cost is explicitly estimated, and HTTP 200 bodies containing provider errors are treated as failures. Raw provider error messages are not exposed. Unexpected exceptions log only the job ID, exception class and code locations, without exception text, document content, secrets or local variables.

Each validated coordinator/writer response is checkpointed privately in its job before proceeding. If the following provider call receives a safe retryable failure (429 or connection-establishment failure), the same job retries at most three attempts with backoff, reusing the paid completed response. Cancellation and lease checks fence both cached responses and writes. A crash after sending a request but before recording its response remains billing-uncertain and requires explicit resume; automatic retries cannot promise exactly-once external billing.

Input admission uses an offline estimate of three ASCII bytes per token and a UTF-8 byte bound for non-ASCII text, with framing/schema headroom. This is explicitly an estimate, not Qwen's exact tokenizer. Optional summaries/notes and evidence excerpts are reduced before a call; instructions and current user content are preserved. Monetary reservations and missing-cost estimates retain a conservative three-times-input bound. This can pause a run earlier than its actual billed cost would require. Budget exhaustion remains resumable; the default USD 0.20 is not a promise that an entire report will fit. Existing analysis model settings and production configuration are unchanged.


Clarifications now appear above the existing conversation composer, with suggested answer buttons and a custom reply in that same textbox. Answers use the persisted question ID and revision endpoint; ordinary conversation requests remain separate. Selecting an option only fills the composer; Continue submits it. Optional questions retain Choose for me; factual questions do not fabricate defaults. If a topic question has no model suggestions, stored Research Advisor directions provide bounded alternatives. No extra model call is needed to display them.

Progress summaries are truncated to the PostgreSQL VARCHAR(200) field at the checkpoint boundary; full coordinator summaries remain in conversation messages. A real PostgreSQL regression covers long Unicode labels because SQLite does not enforce VARCHAR length.


Live validation additionally found repeated analysis inspection and repeated clarification after delegation. Successful inspections are now checkpointed, recent actions are included in compact context, repeat fingerprints ignore irrelevant tool arguments, and completed planning operations are removed from the allowed action set. After two clarification questions, clarification is no longer offered. The provider action JSON schema contains only the host-permitted action enum, with server-side validation retained.

Provider calls have a 180-second total deadline in addition to transport read/connect timeouts. The next call's reservation uses its prepared context and conservative byte bound under the existing scheduler/project lock; a writer reservation is acquired after its coordinator decision, before contacting the provider. Insufficient funds pause the run and settle known usage, preserving its draft. Uncertain calls are not blindly retried and remain conservatively accounted for.


`REPORT_PROVIDER_SORT=latency` prioritizes lower-latency eligible providers for the same configured Qwen model. It does not change models or remove spending controls. An explicitly configured `REPORT_PROVIDER_ORDER` takes precedence. Prices remain reserved at the highest verified eligible rate; a faster provider can charge more per token, within that reservation and the report cap. See [OpenRouter provider sorting](https://openrouter.ai/docs/guides/routing/provider-selection).


## Recorded live validation on 20 November 2026

A user-authorized real OpenRouter/Qwen run and a scoped revision completed under a USD 0.10 cap. Files, screenshots, costs, revision/hash audits, real PostgreSQL and anonymous HTTP checks are in [the validation record](../artifacts/report-generation-validation-2026-11-20/README.md). Browser capture became unavailable during later checks; final native UI/mobile and Word pagination remain unverified. The run used abstract-only supplied evidence and is not an academic-accuracy guarantee or a clean-start benchmark.

Export renderer versions participate in job deduplication and file cache lookup alongside the report revision and template version. Citation strings come from metadata formatting; free-form model citation labels are not trusted as references. Generated diagram captions describe proposed research-plan designs rather than asserting unverified source adaptation.


Final live validation produced revision 51 after a scoped edit: Section 1.1 changed and the other two sections remained byte-for-byte unchanged at the section-object level. The final files use renderer `proposal-export-v4`; the recorded PDF has nine pages and an editable DOCX counterpart. Provider-reported costs were USD 0.05648682; conservative application accounting was USD 0.086379 including the Stop-test uncertainty and rounding, within the authorized USD 0.10 cap. These values describe this debugging/test session, not a promised report price.

## Report scheduling and two-chapter scope — 1 December 2026

New AI work supports Chapter 1 Introduction and Chapter 2 Literature Review only.
Both the schemas and host admission reject Chapter 3 actions; previously queued
Chapter 3 jobs fail before a paid request. Saved Chapter 3 text and diagrams remain
viewable, manually editable and exportable. Unsaved/empty legacy Chapter 3 outline
slots are not exported as a newly generated chapter. Existing revisions are untouched.

After the research brief, outline and retrieved evidence are available, the queue can
admit one pair of independent new sections. Both receive a frozen writing snapshot
and plan revision. Explicit `depends_on` edges must exist and be acyclic; conclusions
wait for chapter content, including synthesis. Revisions and dependent sections remain
serial. Each section reserves its next request under the scheduler/project locks before
paid IO. Database transactions are closed before provider calls. Successful siblings
advance only their own revision fences; manual edits never advance those fences.
Each result is citation-checked and saved into the latest snapshot under the queue lock.
A stopped/failed sibling cannot discard successful work. Resume reuses saved sections,
paid response caches and original model IDs. Unknown billing is still conservative.

`REPORT_USER_CONCURRENCY` remains the number of admitted workflows per owner. One
section pair occupies one owner workflow slot and at most two global request slots;
`REPORT_MAX_CONCURRENCY` remains the hard global job/request limit across workers.
No setting was increased. A global limit of one serializes the same pair safely.
The worker's durable queue dispatches requests, rather than an in-memory fan-out.

In older saved runs, review remains section-specific to keep cited passages with each finding. Automatic
corrections require findings and remain bounded. The final section review also checks
both chapters against the brief, outline and bounded first/last paragraph excerpts.
This is an advisory consistency check, not full-text academic certification. Batching
reviews was previously deferred while measuring scheduling separately. New draft-first
runs now use one complete-draft review with supplied citation passages. Missing full text still requires existing PDF ingestion; MCP content access
can return abstracts and does not guarantee full text. Evidence remains project-owned
and source/content-version linked.

Optional `REPORT_{COORDINATOR,WRITER,LITERATURE,REVIEW}_PROVIDER_SORT` overrides
inherit `REPORT_PROVIDER_SORT` when unset. Defaults remain latency for every role;
explicit provider order takes precedence. Existing run routing snapshots are preserved
on resume. Throughput routing has not been compared with equivalent live requests,
so no throughput advantage or cheaper routing is claimed. Content models are unchanged.

Timing records now include cumulative queue wait, action/section, job execution time,
attempt count, evidence-tool time and per-response model/schema role, routing, duration,
tokens, reported cost and estimated charge. Job records are available through the existing
owned-project jobs API. Coordinator call count/time comes from `usage.calls` entries with
role `Action`; writing/review and revisions use schema role plus job action. Export time
is the export job's latency. Run `created_at`, `first_section_at`, and `updated_at` give
request-to-first-save and total elapsed time. Queue wait includes retry backoff; execution
latency is per attempt. These are operational timings, not guaranteed remaining times.

The workspace polls independently of background jobs and exposes each saved section
before export, with draft/review labels and section findings. Stop covers both siblings.
Manual editing is available during generation; dirty browser drafts retain their base
revision and server conflicts preserve them. A successful manual save fences stale AI
results, including siblings. Historical Chapter 3 is labelled clearly.

Validation, baseline commands, provider compatibility and activation details are in
`artifacts/report-workflow-2026-12-01/README.md`. No schema migration is introduced by
these scheduling changes. Do not restart API/worker processes during paid work.

## Streaming assistant — 1 December 2026

The generation status and Stop/Resume controls now live inside the fixed-height assistant.
Brief, outline and section generation consume real provider SSE. Public prose prefixes
are delivered through an authenticated, reconnectable project SSE endpoint, coalesced to
approximately one second. They are labelled unvalidated and are not report revisions.
Only complete schema-valid responses proceed to existing citation/evidence checks and
revision-safe saves. Lease replacement, edits or Stop hide/fence stale previews; closing
or reconnecting a browser does not stop paid background work. Saved section text remains
available after the preview ends. Models, budgets, review and citation policies are unchanged.

Validation and activation: `artifacts/report-streaming-2026-12-01/README.md`.
