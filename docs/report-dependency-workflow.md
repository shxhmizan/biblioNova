# Hybrid report workflow (report-dag.v1)

New conversational report requests retain AI planning and source selection, then execute a validated dependency graph on the existing PostgreSQL report queue. New generation supports Chapter 1 Introduction and Chapter 2 Literature Review only. This introduces no queue service, database table, migration, acquisition platform or production setting change.

## Execution

1. Existing coordinator actions interpret the request, inspect saved analysis through real MCP tools, select sources and prepare a brief and outline. Analysis is read, not rerun. `routine_action()` still handles predictable planning transitions.
2. The new planner contracts include assumptions, unresolved questions, source-selection criteria, a terminology guide, section purposes, evidence requirements, owned source identifiers and section dependencies. Provider schemas use bounded typed terminology entries, rather than an open dictionary incompatible with strict structured output.
3. Host code compiles `report-dag.v1`: source maps → evidence batches → section matrices → dependency-aware writing → section reviews → cross-chapter consistency → immutable DOCX export. Unknown task kinds, duplicate identifiers, unknown dependencies, cycles, oversized plans and Chapter 3 identifiers are rejected. Plans allow 1–12 selected sources, up to 24 sections and 200 tasks, with bounded planning content. Objectives wait for the problem statement; comparisons need their evidence matrix rather than an entire completed chapter.
4. Source maps reuse existing owned ingestion passages and notes. They do not pay for paper summaries, launch redundant retrieval subprocesses, fetch arbitrary URLs or imply that `get_paper_content` acquires full text. Content/configuration hashes key a project-local cache retaining two versions. Source maps retain the evidence level actually available, passage identifiers, physical locations where available, content hashes and extraction warnings. A queued extraction from the existing PDF ingestion path is a prerequisite; its completion or failure reconciles affected graph tasks.
5. Literature synthesis compares source evidence in batches of at most four sources, with an additional bounded reduce step when needed. Findings carry original passage identifiers and matching quotes; comparisons require multiple sources and candidate gaps require qualifications. Only a changed source's batch and affected descendants are invalidated. Generated synthesis never replaces the original passages as claim authority.
6. The scheduler dispatches at most two tasks, including at most two independent writers. Set `REPORT_TASK_CONCURRENCY=1` for serial task dispatch; its default and maximum are two. Existing `REPORT_MAX_CONCURRENCY` and per-user workflow capacity still apply across workers. The bound is enforced at scheduling **and** claiming, not through an unrestricted gather.
7. Writers share a versioned brief, outline, terminology and relevant evidence matrix, plus necessary completed dependency text. Complete validated sections save independently and become readable through the existing conversation/stream workspace before review and export. Source failures and evidence limitations are carried into section missing-evidence disclosures.
8. AI reviews assess claim support; deterministic checks still enforce source ownership, supplied passage identifiers, exact quotes and numerical provenance. Reviews remain per section to bound source context. When it fits, the last section review also checks bounded cross-chapter excerpts. The final graph node reuses that completed assessment only if brief, outline, source-version and section-content fingerprints still match; otherwise it requests a fresh cross-chapter review. Combining checks never displaces the section's source evidence to make reuse fit. One automatic targeted correction round is allowed; remaining actionable findings stay labelled as requiring revision. The final output remains an AI draft requiring academic review.
9. Only genuine blocked work invokes an AI intervention: bounded retry guidance, limited-source continuation, consequential clarification or stop. At most two interventions and two questions are allowed. Source exclusions create a validated plan revision without deleting the user's collection. Routine dispatch, retry accounting, saving, export and completion never need another coordinator decision.

## Persistence and safety

`ReportRun.context.graph` holds the validated plan, runtime lifecycle, task-local outputs, versions, attempts, checkpoints, bounded events and concurrency observations. `ReportProject.state.report_plan` preserves its versioned brief/outline and source versions in normal immutable report revisions. No plan is rebuilt after each completion.

The existing scheduler/project locks serialize admission and merging. Model calls run after database transactions close. Every paid call obtains an atomic reservation, including synthesis and intervention. Valid provider responses retain the existing durable job response cache. Cancelling a retry now settles already received usage exactly once within the database; this is **not** an exactly-once external billing guarantee. An uncertain external request still requires explicit recovery.

Each dispatched task captures an input fingerprint and task version. A sibling section save can advance the project revision without invalidating unrelated inputs. The merge reads the current locked project state. User edits, changed sources, changed brief/outline and obsolete task versions fence late results. Section/brief/outline/source-selection edits reconcile affected descendants through an explicit plan revision; unaffected completed work survives. Queued obsolete work is cancelled. Already executing requests are fenced and their accounting is settled.

Stop cancels future dispatch and fences late results. Resume validates saved model choices, prices, the current plan and task inputs, then continues valid unfinished work. Missing evidence or invalid dependencies produce an actionable conflict instead of silently resetting the plan. Budget exhaustion or billing uncertainty prevents new dispatch while allowing an already executing, independently valid paid sibling to save before pausing.

The existing authenticated workspace receives graph stage and blocked-task status alongside elapsed time, readable sections, review labels and Stop/Resume. Partial provider JSON remains an ephemeral preview and cannot become a report section. Browser disconnection does not stop workers.

## Models and routing

- Authoritative shared coordinator: `ORCHESTRATOR_MODEL=anthropic/claude-haiku-5.5`; the analysis router and report coordinator compatibility accessor resolve the same setting.
- Report writer, literature and reviewer defaults remain `qwen/qwen3-235b-a22b-2507` in their separate settings.
- Short Haiku coordinator/intervention requests omit temperature and disable adaptive thinking. Content model choices and existing role-specific provider routing overrides are preserved.
- Existing capability and price checks run before paid work; unavailable models cause explicit failure, never substitution. Resume rechecks the **saved** model IDs and routing snapshots.

No paid provider evaluation was performed for this change. Offline structured-output fixtures do not establish current provider availability, latency, pricing or academic accuracy.

## Operational measurements

Authenticated `GET /report-projects/{project_id}/runs/{run_id}/metrics` exposes queue worker-seconds; coordinator requests/duration; evidence, synthesis, writing, review and export worker-seconds; first saved section and total elapsed time; retry attempts; token usage and missing-token-usage counts; reported versus estimated/unreported costs; uncertain charges; dispatched/leased concurrency peaks; failures and resumes. Individual request metadata includes model, role, section, provider, routing, duration and usage. It contains no document text, user instructions or keys.

Worker-seconds are sums across overlapping tasks, **not** wall-clock duration. Reported provider charges, conservative estimates/reservations and unknown external billing must remain distinct. The JSON artifact comparison separates fixed-delay scheduler fixtures from live provider measurements. Added evidence synthesis and consistency checks can increase call count; parallelism does not imply lower token cost.

## Legacy compatibility and activation

Runs without `report-dag.v1` retain their existing workflow; active or resumed legacy requests are not converted into DAGs. Historical Chapter 3 sections remain openable/exportable and are never deleted. Replanning Chapters 1–2 preserves the historical outline/heading and an owned citation manifest for Chapter 3; those archived sources do not become inputs to new writers. Existing Chapter 3 queued targets remain blocked by the server's pre-request generation guards. Already executing paid requests must finish or settle before replacing their worker.

New workflow jobs have a distinct job protocol version, including pre-graph planning jobs. An older worker rejects them before a paid call rather than interpreting graph payloads as legacy actions. Avoid mixed worker versions during activation; a rejected request can Resume after the matching worker starts.

No worker was restarted, no production setting changed, and no migration is required. For a safe local activation:

1. Temporarily avoid submitting reports. Recheck that `report_jobs` has no `queued`, `running` or `retry_wait` rows, and that analysis `sessions` has no active work. The recorded validation-time idle check is not a permanent guarantee.
2. Once idle, gracefully stop the old report worker and API using their own terminal/service controls. Do not kill a worker during a paid request.
3. From the repository root, use the same `DATABASE_URL` and private storage as the API:

   ```sh
   make backend
   make report-worker
   ```

   Run these in separate terminals. Keep the existing frontend dev server, or use `make frontend` in another terminal. Reopen `/reports`. No frontend production build is needed for this local activation.
4. Legacy requests stay legacy on Resume. Create a new conversational request to use the DAG. Existing model snapshots remain unchanged.

Read-only `/health` and queue checks are recorded in `artifacts/report-dag-2026-12-02/activation-state.json`. A browser inspection reached the reports shell but remained in its loading/sign-in state, so authenticated live workspace streaming was not browser-verified. API progression, rendering, ownership and UI source/type regressions were tested separately.
