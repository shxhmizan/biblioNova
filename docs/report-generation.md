> **Conversational workflow update:** Autonomous writing is now the default. The mandatory approval steps described below apply only to the optional guided expert workspace. See [Autonomous report writing](report-autonomy.md) for the coordinator, question handling, delegated decisions and current validation limits. Older recorded approvals are preserved; AI decisions never populate them. Historical paid verification described in this document covers the earlier guided stages, not the new autonomous coordinator.

New conversational requests use the versioned dependency graph described in [the hybrid workflow guide](report-dependency-workflow.md). Existing runs retain their saved legacy workflow and model snapshots.

# Report Generation

BiblioNova now has two deliberately separate writing workflows. A **Bibliometric Analysis Report** still uses the existing session report editor and reviewed PDF workflow. A **Research Proposal** is an independent project with Chapters 1–3, its own reading collection, approved decisions, suggestions, revisions, jobs and exports. Creating either does not run the analysis graph. Multiple proposals can reference one completed analysis.

## Workflow and architecture

The responsive navigation item is **Report Generation** (`/reports`). Start with a completed, accessible analysis, select a stored Research Advisor recommendation or enter a direction, and create a proposal. The recommendation cards also link here with the analysis and recommendation selected.

The programmed checkpoints are direction → papers → evidence → brief → outline → drafting → review → export. Approval is recorded with a revision and timestamp. Missing decisions must be filled or explained as not applicable. Paper decisions, document changes, direction, brief and outline changes invalidate dependent approvals and mark existing sections for review. They never delete the user's writing. Each section is saved independently, with revision conflicts rejected by the server. Unsaved browser drafts survive reloads; private browser data should be cleared on shared computers.

`app/reporting/domain.py` owns checkpoints and deterministic validation. `app/routers/report_projects.py` owns authenticated HTTP operations. `app/reporting/jobs.py` is a durable PostgreSQL queue and worker. It orchestrates bounded stages, not recursive agent conversations:

- Research Advisor recommendations are reused from persisted analysis results.
- `agents/nodes/literature_review.py` recommends relevant corpus papers and prepares passage-linked notes, using separate proposal schemas.
- The existing Insights and Reporting module exposes a separate `draft_proposal_section` entry point. Its existing analysis node, model and prompts are preserved.
- Deterministic validation runs first. A separate, optional model review checks one selected section against the approved brief and excerpts. Findings are advisory.
- PDF parsing, persistence, scheduling and exports are backend services; models cannot decide to run these operations themselves.

Generation retrieves bounded excerpts through actual MCP discovery and calls, then invokes a schema-bound model once for one section. One malformed-output recovery is allowed; a model timeout does not trigger an automatic paid retry. Replacements are saved as suggestions. Acceptance requires the project still to match the suggestion's base revision, so late workers cannot overwrite user edits.

## MCP contracts and authorization

The report MCP server extends the existing stdio architecture in `mcp_servers/report_evidence/server.py`; `app/reporting/mcp.py` is its host client. Tool discovery uses `ClientSession.list_tools`; invocation uses `ClientSession.call_tool`.

| Tool | Contract |
| --- | --- |
| `get_analysis_results` | Persisted analysis goal, statistics and agent results; never runs analysis |
| `search_corpus` | Bounded relevance-oriented candidate page from the scoped analysis corpus |
| `search_external_papers` | Explicit, host-approved query against existing OpenAlex/arXiv adapters; never accepts document URLs |
| `get_paper_metadata` | Stable project paper ID, original metadata, acquisition provenance and evidence status |
| `get_paper_content` | Bounded passages with immutable IDs, document hashes and physical PDF page indices |
| `search_evidence` | Lexical retrieval inside the approved evidence snapshot |
| `get_source_passage` | Exact permitted passage or a tool error |

The Literature role sees corpus/metadata/content/evidence/passages. The Writer sees analysis/metadata/evidence/passages. The Reviewer sees analysis/evidence/passages. The external-search role sees only the explicitly authorized search tool. The model is not allowed arbitrary SQL, filesystem, shell or network tools. The host chooses the role and builds a fresh private snapshot; the tool schemas contain no user, project, analysis or filesystem-path arguments. Subprocesses inherit neither database credentials nor API keys. Agent discretion is intentionally narrow: the host selects the required retrieval operations and bounds; the model reasons over their results rather than choosing unrestricted tool calls.

Every HTTP project, paper, evidence, job and file operation checks the server-derived account or hashed guest owner. Source analyses are checked when selected. Search queries apply project and approved-paper restrictions in SQL before returning passages. MCP snapshots contain only host-authorized IDs and approved document versions. Model-supplied citation IDs cannot grant access. New tables have PostgreSQL RLS enabled without public browser policies, matching the existing FastAPI-only data-access design. The API/worker database role needs access to these private tables.

External additions preserve acquisition source, query and timestamp. They are not appended to `AnalysisSession.parsed_records`, so original bibliometric statistics remain unchanged. DOI normalization and cautious title/author/year matching deduplicate records, including records without DOIs. Recommendations prioritize relevance and give reasons, intended role, section and uncertainty; they are not calibrated probabilities.

## Evidence and citation limits

Original PDFs and exports live in private object storage; metadata and text passages are separate database records. Files use host-generated keys, SHA-256 content hashes and versions. Revisions contain immutable evidence manifests rather than repeated full-document text. The passages supplied to a model are recorded with the suggestion for audit. Extracted notes distinguish explicit author statements and interpretations and must contain matching source quotes.

PDF requests are bounded before multipart parsing. Files require both PDF MIME and signature checks; parsing runs in a separate, supervised process with time, CPU, RSS, page, decompressed-page and extracted-text limits. Linux additionally enforces address-space limits. PDFs are never executed and filenames never become paths. OCR is not installed. A document without a reliable text layer fails extraction; partly scanned documents still need page-by-page human review. Original physical page indices are zero-based in the API and displayed as index + 1 in the UI.

Citation checks verify approved paper IDs, passage IDs, exact supporting quotes and the actual excerpt supplied to generation. Numerical and completed-work patterns produce review findings. Identity and quote validity do not establish semantic support. Objectives, scope, methodology, interpretation, comparisons and candidate gaps need academic review; advisory model checks do not guarantee truth. Metadata-only literature cannot establish methods/findings, and abstracts support only what they explicitly say. No experiments, results, participants, signatures or academic approvals are invented.

New references are rendered from stored metadata using citeproc-py and the bundled standard APA 7 CSL style; older saved exports retain their previous style. The reference list includes sources actually cited; the comparison table covers the selected collection. Missing metadata remains missing. Formatting tests cover author initials, two-author ampersands, three-author et al., journal/volume italics, DOI URLs, citation placement and hanging indents. Missing source metadata still needs review; the reference layout is not an institutional certification.

## Models, budgets and environment

Analysis routing and autonomous report coordination share `ORCHESTRATOR_MODEL` (default `anthropic/claude-haiku-5.5`). The other analysis/content agents retain `OPENROUTER_MODEL`. The report content roles default independently to `qwen/qwen3-235b-a22b-2507`:

| Setting | Default |
| --- | --- |
| `REPORT_WRITER_MODEL` | `qwen/qwen3-235b-a22b-2507` |
| `REPORT_LITERATURE_MODEL` | Same Qwen model |
| `REPORT_REVIEW_MODEL` | Same Qwen model |
| `REPORT_MAX_CONCURRENCY` | 2 global running jobs |
| `REPORT_USER_CONCURRENCY` | 1 running job per owner |
| `REPORT_MAX_INPUT_TOKENS` | 12000 conservative UTF-8 byte upper bound including prompt/schema/framing |
| `REPORT_MAX_OUTPUT_TOKENS` | 2500 per call |
| `REPORT_MAX_COST_USD` | 0.20 default budget for a new report; not a promised price |
| `REPORT_PROVIDER_ORDER` | Empty; optional explicit OpenRouter provider order |
| `REPORT_INPUT_PRICE_PER_MILLION` | Unset; optional administrator reservation price floor |
| `REPORT_OUTPUT_PRICE_PER_MILLION` | Unset; optional administrator reservation price floor |
| `REPORT_STORAGE_DIR` | `var/report-storage`, relative to backend working directory |
| `REPORT_MAX_UPLOAD_BYTES` | 15000000 |
| `REPORT_MAX_PDF_PAGES` | 100 |

Model capabilities and eligible endpoint prices are checked using OpenRouter's public endpoint catalog before admission. Required support includes structured output, response format, tools and max_tokens. Requests set `require_parameters` and disable provider fallback. No alternative model is silently selected. Generation is text-only over relevant extracted passages; full PDFs and unnecessary personal details are not sent. `OPENROUTER_API_KEY` stays server-side. User consent is required for paid stages, even if a key exists.

Admission reserves the conservative maximum for two schema attempts under a database lock. Concurrent requests cannot reserve the same remaining budget. Actual provider cost/tokens, including reasoning tokens when reported, are saved per call; otherwise cost is explicitly estimated. Ambiguous timeouts and interrupted paid jobs conservatively account for the reservation until the user reviews usage. Actual provider billing may differ if provider prices change or a request continues after cancellation. This is not exactly-once billing. The UI exposes reserved/charged amounts, actual versus estimated usage, request IDs, retries, errors and model provenance. Operational logs contain identifiers/status/model, not full prompts, documents or secrets.

## Durable jobs and storage

Apply migrations, start the API/frontend as usual, and run a separate worker:

```bash
cd /Users/shahmizannordin/devs/biblioNova
make migrate
make dev
# Separate terminal, with the same database and storage environment:
make report-worker
```

If using hosted Supabase, `make backend`, `make frontend`, and `make report-worker` avoid an unnecessary local Docker database. Use the same `DATABASE_URL` for migrations, API and workers. `make dev` starts the API, frontend and report worker together after its local database/migration prerequisites.

The scheduler singleton serializes job admission and claims. Per-owner and global concurrency are enforced across worker processes. Jobs have persisted progress, available-at backoff, bounded attempts, cancellation flags, expiring leases and fencing tokens. Heartbeats renew leases; an old worker cannot publish into a new lease. Non-paid interrupted jobs can be reclaimed up to three attempts. Paid stages with uncertain execution require explicit retry; 429 responses use bounded backoff. Cancellation closes supported async operations and kills parsing/rendering processes, but cannot undo a provider charge. Planning, review, edits and exports are serialized. Two independent new sections may share one immutable plan snapshot and run together; revision changes from authenticated edits fence both results. Only successful sibling saves advance their shared revision fence.

API and worker can scale independently. PostgreSQL was chosen because it is already deployed; this avoids adding Redis/Celery for a small application. For larger queues, the single scheduler row is an intentional serialization point to benchmark before replacing it with a dedicated broker. Pending jobs per owner, candidate counts, tool pages, document text and input/output sizes are bounded.

Mount the same private storage directory on every API and worker instance. `LocalStorage` exposes put/read/delete; replace it with a private object-store implementation before scaling across hosts without a shared volume. Do not put it in a public/static directory. Files are downloaded through authenticated API requests with private/no-store headers. No arbitrary remote PDF fetch is implemented; uploaded PDFs and known provider metadata avoid an SSRF URL-fetch surface.

Records, source passages and successful exports are retained until the report is deleted. Deletion removes files, passages, candidate papers, jobs and revisions. Active jobs must first be cancelled/stopped. An analysis with linked proposals cannot be deleted until the proposals are removed. A process crash between file creation and database commit can leave a private orphan object; operators should reconcile storage keys against `report_files` before removal. There is no automatic cross-tenant cache or anonymous export URL.

## Revision exports and template

Export jobs load the requested immutable `ReportRevision`, not the current editor buffer. An approved review checkpoint is required. Cache keys include project ownership, report revision, format and versioned template. A later edit does not change an existing export. PDF rendering is escaped, deterministic and multipass; contents, table/figure lists and physical page numbers are generated from layout. Editable DOCX uses heading, TOC, caption sequence, page and update-fields instructions. The user may need Word's Update Fields command; it does not execute macros. No arbitrary model HTML, scripts, shell or LaTeX is evaluated.

`app/reporting/templates/uitm-style-v1.json` and the supplied reference informed chapter organization, typography, comparison tables and requirements sections. They do not establish official UiTM compliance. Future template changes must use a new version to preserve cache meaning. The original publication trend can be reused from stored analysis with analysis-ID provenance; it is clearly separated from future-study outcomes.

## Validation and opt-in live evaluation

```bash
cd backend
uv run pytest
uv run ruff check app/reporting app/routers/report_projects.py mcp_servers/report_evidence
cd ../frontend
npx tsc --noEmit
npm run lint
npm run build
node --test lib/*.test.mjs
```

The normal suite uses mocked model responses. It also exercises actual MCP discovery/invocation with scoped snapshots and real parser/renderer subprocesses. A separate PostgreSQL locking test is opt-in and must point only to an isolated migrated database:

```bash
REPORT_TEST_DATABASE_URL=postgresql+psycopg://... uv run pytest tests/test_report_postgres.py -q
```

A paid provider connectivity smoke test is available but is never run automatically:

```bash
# Run only after explicitly deciding to spend API credits.
cd backend
uv run python -m app.reporting.smoke --allow-paid --max-cost-usd 0.01
```

It verifies capability/price data, bounds output, permits only one malformed-output recovery and rejects a conservative estimate above the requested cap. It uses a synthetic planning sentence, not a paper evaluation. Human research accuracy evaluation remains separate.

Development verification used an isolated PostgreSQL container, a local-only fixed-test-identity API, and paid access disabled for browser checks. That harness was outside application code; production authentication is unchanged. The supplied PDF was used for real extraction and visual export checks, while bibliometric numbers in the rendering sample were labelled fixtures. Fixtures do not demonstrate research accuracy. After explicit authorization, a bounded paid connectivity test succeeded using Qwen through DeepInfra: 375 input tokens, 66 output tokens, zero reasoning tokens, and provider-reported USD0.00007005 (USD0.01 cap). This establishes connectivity and schema handling, not research accuracy. A separate isolated live workflow then completed recommendation, literature notes, one source-cited section and advisory review through durable jobs and actual MCP discovery/invocation. All used Qwen through DeepInfra, with a combined provider-reported USD0.00094738 under the USD0.02 report budget. The abstract-only sample exposed a subject mismatch, which the notes and writer disclosed as missing evidence; successful execution is not a claim of citation correctness or academic quality.

Official references used: [OpenRouter structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs), [model endpoint catalog](https://openrouter.ai/api/v1/models/qwen/qwen3-235b-a22b-2507/endpoints), [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk), [python-docx](https://python-docx.readthedocs.io/en/latest/), [citeproc-py](https://github.com/citeproc-py/citeproc-py).

### Verification limits in this implementation run

The public model catalog and a small live OpenAlex/arXiv search were verified. PDF export was rendered and visually inspected, and its TOC/table/figure destinations were checked against physical pages. Native Microsoft Word opened the DOCX and refreshed internal TOC, caption sequence and page fields. Visual checks covered the corrected cover typography and final references page with page number 10; the refreshed contents excluded its own heading. DOCX packaging contains no macros or external relationships. Word pagination may differ from the deterministic PDF renderer; refresh fields after editing in Word. No production configuration or analysis model was changed.

The local development database received the additive report migration. Following explicit authorization, the normal local report worker was started against the same PostgreSQL database as the running API (port 5433). It can process user-requested paid stages. A temporary, test-owned DOCX job was processed successfully by that normal worker; only its fixture project, source session and export were then removed. Existing user projects were left untouched. Browser validation used a separate isolated worker with paid access disabled.

Report creation also pins a bounded analysis snapshot, numerical evidence values and a hash of the original corpus. Numerical analysis claims are checked against saved numeric values, with semantic support still requiring review. If the original corpus later changes, existing selected literature and writing remain available; selecting from the changed corpus requires a new project. Cover author/programme/institution fields are excluded from model-writing context.

For the local stack inspected during this implementation, the running API uses Docker PostgreSQL on port 5433. Its matching worker command is:

```bash
cd /Users/shahmizannordin/devs/biblioNova
DATABASE_URL='postgresql+psycopg://biblioagent:biblioagent@127.0.0.1:5433/biblioagent' make report-worker
```

That starts normal processing, including paid stages explicitly requested through the application. It was started and its running process was verified during final validation. Use a different database URL if you subsequently move the API to another database; run the migration there before starting the worker. Do not apply it to a production database without the appropriate authorization and rollout.

Browser recovery drafts are cleared on sign-out/account changes and when their project is deleted. Sign-out asks users with unsaved report edits to confirm discarding that local recovery text; server-saved drafts remain in the account. This prevents recovery text from being exposed to a later account using the same browser. Existing Google/email authentication and sign-out confirmation remain intact.

### Draft-first pipeline and methodology

New conversational runs use `draft-first.v1`: select a small relevant source set,
retrieve owned evidence, generate the brief/outline/methodology in one structured
call, cache verbatim excerpts from each four-source batch once and reuse them across independent
sections. Writers perform the literature synthesis directly from the supplied passages;
there is no paid intermediary rewriting of quotations. The existing queue runs at most two writers concurrently and publishes
previews and saved sections before review/export completes. One complete-draft AI
review identifies paragraph indices; corrections replace only those paragraphs.
Subsequent checks are deterministic citation checks, not another paid semantic
review. Existing saved runs retain their original workflow.

The methodology recommendation includes its rationale, alternatives, data
collection, analysis, evaluation and limitations. It appears in the workspace
and in a proposed-methodology appendix in PDF/DOCX. It is a recommendation, not
completed research. Users can request changes in the conversation.

After drafting/review, the infographic agent calls OpenRouter's Images API with
`REPORT_IMAGE_MODEL` (default `openai/gpt-image-2.6-sunburst`), high quality, one
portrait PNG. This selection prioritizes detailed, text-heavy layouts; it is not
an independent claim that one model is universally best. Current capabilities
and pricing are checked before the paid call. There is no silent model fallback
or automatic image retry after uncertain billing. A failed image stage preserves
saved writing. Image calls use the same reservation/settlement accounting.

PNG bytes live in private report storage with an owned `ReportFile` record. The
browser fetches them with authentication. Exports resolve only images belonging
to that report into a transient renderer snapshot; the actual PNG is embedded
in Word/PDF rather than linked to an expiring provider URL. Historical diagrams
retain their deterministic renderer. Generated image labels require human review.
`REPORT_PLAN_MAX_OUTPUT_TOKENS=6000` bounds the combined planning response.


### Chapter-by-chapter generation and the reference thesis layout

The generator lets users choose Chapter 1 Introduction, Chapter 2 Literature Review,
Chapter 3 Methodology, or all chapters. It uses the attached analysis and owned
uploaded source passages. An explicit `chapters` array fixes server-side generation
scope; existing writing in other chapters is preserved. Chapter 3 contains substantive
methodology prose and source-linked citations, with the methodology infographic
anchored in Chapter 3. Its recommendation no longer appears as a separate appendix
in new reports. Empirical procedures remain proposed until real results are supplied.

`refined-thesis-v1` follows the supplied `[REFINED] CHAP 1-3.pdf` layout: US Letter,
12-point serif body text, 1.5 spacing, justified paragraphs, approximately 40 mm left,
25 mm right and 30 mm top/bottom margins, centered uppercase chapter headings,
numbered subsections, Roman preliminary pages and Arabic body pages starting at 1.
Word uses Times New Roman; PDF uses the corresponding built-in Times family.
APA 7 governs citations and references, while the supplied thesis governs page layout.
The original reference's declarations, approvals, signatures and personal details are
not generated. Existing files and original user reports are not migrated in place.
