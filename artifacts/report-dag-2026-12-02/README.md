# Hybrid report DAG validation — 2026-12-02

Implementation: [workflow and activation guide](../../docs/report-dependency-workflow.md).

New conversational runs use `report-dag.v1` on the existing leased PostgreSQL queue. Legacy runs keep their workflow/model snapshots. New AI generation remains Chapters 1–2 only; historical Chapter 3 text, headings and owned citations are preserved. No commit, push, deployment, production setting change, application rebuild or worker restart was performed. No database migration is required.

## Verified checks

- Full backend suite: **262 passed, 23 skipped**, including **36 DAG scenarios**. The skipped tests require opt-in external/isolated environments; the DAG PostgreSQL cases were separately enabled below.
- Dedicated PostgreSQL DAG suite: **11 passed**. This uses only `report_dag_validation_20261202` on local PostgreSQL, with real claims, locks, reservations and persistence. It covers overlapping writers/progressive reads, successful siblings surviving failures, concurrent edits, Stop/Resume, source-map failures, targeted corrections and concurrent budget reservations from distinct workers.
- Three consistency fixtures explicitly verify exact-context reuse, fresh AI review after an edit, and keeping section evidence when a combined review would exceed context limits.
- Frontend: **52 Node tests passed**, TypeScript `--noEmit` passed, and targeted ESLint passed.
- Targeted backend Ruff and tracked-file whitespace checks passed.
- Provider responses and public capability/price catalogs are mocked in fixtures. MCP discovery/invocation, queue operations, saving and DOCX/PDF rendering are real. Test uploads/exports now use private temporary storage, separate from application files.

Raw results: [backend](backend-tests.txt), [PostgreSQL](postgres-tests.txt), [consistency guards](consistency-tests.txt), [frontend](frontend-tests.txt), [types](frontend-types.txt), [backend lint](backend-lint.txt), [frontend lint](frontend-lint.txt).

The browser reached `localhost:3000/reports`, but remained at the loading/sign-in shell. Authenticated workspace streaming was therefore **not browser-verified**. Progressive section availability was verified through the actual API while another writer was still running. `/health` returned HTTP 200; a read-only check found no active report or analysis jobs. See [activation state](activation-state.json). That check must be repeated before any restart.

## Offline timing and call-count measurements

The pre-change writing baseline was captured before replacing execution: two fixed sections, one abstract source and a synthetic 150 ms provider delay per writer. It measured 0.3424 s serial and 0.1708 s with the existing paired path. This baseline already supported overlapping writers.

The final DAG writing fixture used the same output targets and fixed delay:

| Configuration | Section phase | Section requests | Planning coordinator requests |
|---|---:|---:|---:|
| DAG, one slot | 0.3902 s | 2 | 4 |
| DAG, two slots | 0.1849 s | 2 | 4 |

[Pre-change baseline](baseline-writing.json) · [final writing fixture](dag-writing-validated.json).

A separate complete-workflow control used the preserved legacy path and the DAG with equivalent synthetic input/source/prose/model fixtures, 150 ms per writer and 50 ms per other model request:

| Workflow | First saved section | Completion | Coordinator requests | Synthetic model requests |
|---|---:|---:|---:|---:|
| Legacy control | 1.024 s | 1.4090 s | 4 | 10 |
| Final DAG | 1.111 s | 1.4445 s | 4 | 12 |

The DAG adds two evidence-matrix requests. Its final consistency node reuses an unchanged completed AI assessment, avoiding a redundant third review request. If content/sources change, or combined context would crowd out evidence, it performs the separate check. An initial DAG fixture made 13 model requests; the final unchanged-context fixture makes 12. These are **synthetic request counts, not provider charges**.

[Final complete-workflow comparison](full-workflow-validated.json) · [initial DAG measurement](full-workflow.json).

These single fixture timings demonstrate bounded overlap and safe persistence, **not a live speed improvement or academic accuracy**. The final complete-workflow fixture is slightly slower than the already parallel legacy control. Model calls, tokens and elapsed time are separate measures: additional synthesis improves the evidence workflow but can add cost. Actual provider costs and report duration remain unestablished; real paid test spend was **zero**. Do not present these seconds as a user-facing report estimate.

## Reproduce

From `backend/`, using the existing environment:

```sh
UV_CACHE_DIR=/tmp/biblionova-uv-cache uv run --offline pytest -q --disable-warnings
UV_CACHE_DIR=/tmp/biblionova-uv-cache uv run --offline pytest tests/test_report_dag.py -q
```

To collect fresh benchmark JSON, use **new** output paths (the benchmark appends records):

```sh
REPORT_DAG_BENCHMARK_OUTPUT=/tmp/dag-writing-new.json \
REPORT_DAG_FULL_BENCHMARK_OUTPUT=/tmp/dag-full-new.json \
UV_CACHE_DIR=/tmp/biblionova-uv-cache uv run --offline pytest tests/test_report_dag.py -k benchmark -q
```

The PostgreSQL module requires `REPORT_DAG_TEST_DATABASE_URL` pointing to a **dedicated disposable** database named exactly `report_dag_validation_20261202`. Its fixture creates/drops test tables and refuses any other database name. Never use application/production databases. The local database created by this validation is removed after tests finish.

Frontend checks from `frontend/`:

```sh
node --test lib/*.test.mjs
npx tsc --noEmit
npx eslint components/reports/conversation-workspace.tsx lib/report-generation.ts
```

## Remaining limits and activation

Provider latency, schema recovery, source availability and existing PDF ingestion remain possible bottlenecks. This change does not acquire inaccessible full text. Final cross-chapter assessment uses bounded excerpts after section support reviews; academic review remains required. Routing defaults/model IDs were preserved, and live latency-versus-throughput routing was not benchmarked.

Shared coordinator: `anthropic/claude-haiku-5.5`. Writer/literature/reviewer defaults: `qwen/qwen3-235b-a22b-2507`, independently configured. No live provider availability or quality claim is made. Existing capability/price preflight and expired-price guards prevent starting paid requests with unverified/expired settings; there is no fallback model substitution.

The code is ready for a coordinated idle API/worker restart. Recheck queues, gracefully stop old processes, then use `make backend` and `make report-worker` in separate terminals with the same database/private storage; retain the dev frontend or use `make frontend`. See the [exact activation guidance](../../docs/report-dependency-workflow.md#legacy-compatibility-and-activation). New protocol versions make old workers reject new DAG jobs before a paid call. Existing runs stay legacy on Resume; a new request opts into the DAG.
