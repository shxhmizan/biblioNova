"use client";
import * as React from "react";
import { clearReportDraftCache } from "@/lib/report-draft-storage";
import { useReportDraft } from "@/components/reports/use-report-draft";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  reportRequest,
  downloadReport,
  type Brief,
  type Content,
  type Job,
  type Outline,
  type Paper,
  type Paragraph,
  type Passage,
  type Project,
} from "@/lib/report-generation";

const stages = [
  "direction",
  "papers",
  "evidence",
  "brief",
  "outline",
  "drafting",
  "review",
  "export",
];
const fieldLabels: Record<string, string> = {
  working_title: "Working title",
  direction: "Research direction",
  problem: "Problem statement",
  contribution: "Intended contribution",
  research_questions: "Research questions (if applicable)",
  objectives: "Research objectives",
  scope: "Scope",
  exclusions: "Exclusions",
  approach: "Research or development approach and rationale",
  data_sources: "Data sources",
  access_assumptions: "Data access assumptions",
  baselines: "Baselines or comparison methods",
  metrics: "Evaluation metrics",
  constraints: "Hardware, time, participant and other constraints",
  language: "Language",
  author: "Author",
  programme: "Programme",
  institution: "Institution",
};
const inputClass =
  "mt-1 block w-full rounded-lg border border-border bg-background p-3 text-sm";

export default function ProposalWorkspace() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = React.useState<Project | null>(null);
  const [papers, setPapers] = React.useState<Paper[]>([]);
  const [jobs, setJobs] = React.useState<Job[]>([]);
  const [passages, setPassages] = React.useState<Passage[]>([]);
  const [stage, setStage] = React.useState("direction");
  const [section, setSection] = React.useState("1.1");
  const [busy, setBusy] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [validation, setValidation] = React.useState<{
    revision: number;
    findings: Project["state"]["findings"];
  } | null>(null);
  const [error, setError] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [corpus, setCorpus] = React.useState<Record<string, unknown>[]>([]);
  const [corpusOffset, setCorpusOffset] = React.useState(0);
  const [sourceOffset, setSourceOffset] = React.useState(0);
  const [sourceQuery, setSourceQuery] = React.useState("");
  const current = React.useRef<Project | null>(null);
  const pending = jobs.some((j) =>
    ["queued", "running", "retry_wait"].includes(j.status),
  );
  const refresh = React.useCallback(async () => {
    const [p, papers, jobs] = await Promise.all([
      reportRequest<Project>(`/${id}`),
      reportRequest<{ items: Paper[] }>(`/${id}/papers`),
      reportRequest<{ items: Job[] }>(`/${id}/jobs`),
    ]);
    if (!current.current) setStage(p.state.stage);
    current.current = p;
    setProject(p);
    setPapers(papers.items);
    setJobs(jobs.items);
  }, [id]);
  React.useEffect(() => {
    void Promise.resolve()
      .then(refresh)
      .catch((e) => setError(e.message));
  }, [refresh]);
  React.useEffect(() => {
    if (!pending) return;
    const timer = setInterval(
      () => refresh().catch((e) => setError(e.message)),
      3000,
    );
    return () => clearInterval(timer);
  }, [pending, refresh]);
  const perform = React.useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError("");
      try {
        await fn();
        await refresh();
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );
  async function approve(name: string) {
    const ok = await perform(() =>
      reportRequest(`/${id}/approve`, "POST", {
        revision: current.current!.revision,
        stage: name,
      }),
    );
    if (ok)
      setStage(
        name === "outline"
          ? "drafting"
          : stages[Math.min(stages.indexOf(name) + 1, stages.length - 1)],
      );
  }
  async function enqueue(kind: string, extra: Record<string, unknown> = {}) {
    await perform(() =>
      reportRequest(`/${id}/jobs`, "POST", {
        revision: current.current!.revision,
        kind,
        consent,
        idempotency_key: crypto.randomUUID(),
        ...extra,
      }),
    );
  }
  async function sources(offset = 0) {
    await perform(async () => {
      const r = await reportRequest<{ items: Passage[] }>(
        `/${id}/evidence?offset=${offset}&query=${encodeURIComponent(sourceQuery)}`,
      );
      setPassages(r.items);
      setSourceOffset(offset);
    });
  }
  async function searchCorpus(offset = 0) {
    await perform(async () => {
      const r = await reportRequest<{ items: Record<string, unknown>[] }>(
        `/${id}/corpus?offset=${offset}&query=${encodeURIComponent(query)}`,
      );
      setCorpus(r.items);
      setCorpusOffset(offset);
    });
  }
  if (!project)
    return (
      <div className="p-8">
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <p role="status">Loading report project…</p>
        )}
      </div>
    );
  const state = project.state;
  const sectionItem = state.outline.find((o) => o.id === section);
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
      <header className="space-y-3">
        <Link href="/reports" className="text-sm text-primary">
          ← Report Generation
        </Link>
        <h1 className="text-2xl font-semibold">
          {state.brief.working_title || "Research proposal"}
        </h1>
        <p className="text-sm text-muted-foreground">
          Chapters 1–2 (historical Chapter 3 preserved) · {state.analysis_name} · Revision {project.revision} ·
          Saved {new Date(project.updated_at).toLocaleString()}
        </p>
        <p className="text-xs text-muted-foreground">
          Budget ${project.budget.limit_usd.toFixed(2)} · Charged or
          conservatively accounted ${project.budget.spent_usd.toFixed(4)} ·
          Reserved ${project.budget.reserved_usd.toFixed(4)}. Actual and
          estimated usage are identified in each job.
        </p>
      </header>
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive p-4 text-sm"
        >
          {error}
          <p className="mt-2">
            Your local edits remain in the editor. A conflict requires reloading
            and reconciling with the saved revision.
          </p>
          <Button
            variant="outline"
            onClick={() => refresh().catch((e) => setError(e.message))}
          >
            Reload saved state
          </Button>
        </div>
      )}
      <nav
        aria-label="Proposal stages"
        className="flex gap-2 overflow-x-auto pb-2"
      >
        {stages.map((s) => (
          <Button
            key={s}
            variant={stage === s ? "default" : "outline"}
            onClick={() => setStage(s)}
            className="shrink-0"
          >
            {state.approvals[s] ? "✓ " : ""}
            {s[0].toUpperCase() + s.slice(1)}
          </Button>
        ))}
      </nav>
      <label className="flex items-start gap-3 rounded-xl border p-4 text-sm">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-1"
        />
        <span>
          I agree to send the selected brief, metadata and relevant passages to
          the configured external model provider. Generation uses the report
          budget. Manual writing and deterministic exports do not call a model.
        </span>
      </label>
      {(stage === "direction" || stage === "brief") && (
        <section className="surface-raised space-y-5 rounded-2xl p-5">
          <h2 className="text-xl font-semibold">
            {stage === "direction"
              ? "Choose and approve a direction"
              : "Define and approve the research brief"}
          </h2>
          <p className="text-sm text-muted-foreground">
            These are your research decisions. Explain “not applicable” where
            appropriate. Changes mark dependent content for review and preserve
            existing writing.
          </p>
          <BriefEditor
            key={`${id}-${stage}`}
            initial={state.brief}
            cacheKey={`biblionova-report-draft:${id}:brief`}
            onPending={setEditing}
            revision={project.revision}
            fields={
              stage === "direction"
                ? ["working_title", "direction"]
                : Object.keys(fieldLabels)
            }
            disabled={busy}
            save={async (brief, revision) => {
              const saved = await reportRequest<Project>(`/${id}`, "PUT", {
                revision,
                brief,
              });
              await refresh();
              return saved.revision;
            }}
          />
          <Button disabled={busy || editing} onClick={() => approve(stage)}>
            Approve {stage}
          </Button>
        </section>
      )}
      {stage === "papers" && (
        <section className="space-y-5">
          <div className="surface-raised space-y-4 rounded-2xl p-5">
            <h2 className="text-xl font-semibold">
              Select supporting literature
            </h2>
            <p className="text-sm text-muted-foreground">
              Recommendations do not approve papers automatically. External
              additions remain separate from the original analysis corpus and
              statistics.
            </p>
            <label className="block text-sm">
              Search title or external research topic
              <input
                className={inputClass}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-3">
              <Button disabled={busy} onClick={() => searchCorpus()}>
                Search analyzed corpus
              </Button>
              <Button
                variant="outline"
                disabled={busy || !consent}
                onClick={() => enqueue("recommend")}
              >
                Recommend from corpus
              </Button>
              <Button
                variant="outline"
                disabled={busy || !query.trim()}
                onClick={() => enqueue("external_search", { query })}
              >
                Find additional papers
              </Button>
            </div>
            {corpus.map((r, i) => (
              <article
                key={String(r.id || i)}
                className="flex items-start justify-between gap-3 border-t py-3"
              >
                <div>
                  <h3 className="text-sm font-medium">{String(r.title)}</h3>
                  <p className="text-xs text-muted-foreground">
                    {String(r.author || "")} · {String(r.year || "")}
                  </p>
                </div>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    perform(() =>
                      reportRequest(`/${id}/papers`, "POST", {
                        revision: current.current!.revision,
                        record_id: String(r.id),
                      }),
                    )
                  }
                >
                  Include
                </Button>
              </article>
            ))}
            {corpus.length > 0 && (
              <div className="flex gap-3">
                <Button
                  variant="outline"
                  disabled={corpusOffset === 0 || busy}
                  onClick={() => searchCorpus(Math.max(0, corpusOffset - 20))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  disabled={corpus.length < 20 || busy}
                  onClick={() => searchCorpus(corpusOffset + 20)}
                >
                  Next
                </Button>
              </div>
            )}
            {state.recommendations.map((r) => (
              <div key={r.paper_id} className="rounded-lg bg-muted p-3 text-sm">
                <strong>
                  {String(
                    papers.find((p) => p.id === r.paper_id)?.metadata.title ||
                      r.paper_id,
                  )}
                </strong>
                <p>{r.relevance}</p>
                <p>
                  Role: {r.role} · Section: {r.section}
                </p>
                <p className="text-muted-foreground">
                  Uncertainty: {r.uncertainty}
                </p>
              </div>
            ))}
          </div>
          <PaperCollection
            download={(fileId) => perform(() => downloadReport(id, fileId))}
            papers={papers}
            busy={busy}
            consent={consent && Boolean(state.approvals.papers)}
            decide={(paper, decision, reason) =>
              perform(() =>
                reportRequest(`/${id}/papers/${paper.id}`, "PUT", {
                  revision: current.current!.revision,
                  decision,
                  reason,
                }),
              )
            }
            upload={(paper, file) =>
              perform(async () => {
                const form = new FormData();
                form.set("file", file);
                await reportRequest(
                  `/${id}/papers/${paper.id}/document?revision=${current.current!.revision}`,
                  "POST",
                  form,
                );
              })
            }
            notes={(paper) => enqueue("notes", { paper_id: paper.id })}
          />
          <Button disabled={busy} onClick={() => approve("papers")}>
            Approve paper collection
          </Button>
        </section>
      )}
      {stage === "evidence" && (
        <section className="surface-raised space-y-4 rounded-2xl p-5">
          <h2 className="text-xl font-semibold">
            Review evidence availability
          </h2>
          <p className="text-sm text-muted-foreground">
            Metadata does not establish methods or findings. Abstracts support
            only their explicit statements. PDF extraction uses physical page
            indices (displayed below as page index + 1). OCR is unavailable;
            scanned or partly scanned pages need manual checking.
          </p>
          {papers
            .filter((p) => p.decision === "include")
            .map((p) => (
              <div key={p.id} className="rounded-lg border p-3 text-sm">
                <strong>{String(p.metadata.title)}</strong>
                <p>
                  {p.evidence_level.replaceAll("_", " ")} · Extraction:{" "}
                  {p.extraction_status}
                </p>
                {p.extraction_error && <p role="alert">{p.extraction_error}</p>}
              </div>
            ))}
          <Button variant="outline" onClick={() => sources()}>
            Inspect approved source passages
          </Button>
          <SourcePanel passages={passages} />
          <Button disabled={busy} onClick={() => approve("evidence")}>
            Approve evidence with these limitations
          </Button>
        </section>
      )}
      {stage === "outline" && (
        <section className="surface-raised space-y-4 rounded-2xl p-5">
          <h2 className="text-xl font-semibold">Review chapter outline</h2>
          <p className="text-sm text-muted-foreground">
            UiTM-style v1 uses the sample’s chapter structure. Adapt the
            subsections and rationale to your study; this template does not
            claim official university compliance.
          </p>
          <OutlineEditor
            key={id}
            outline={state.outline}
            revision={project.revision}
            cacheKey={`biblionova-report-draft:${id}:outline`}
            onPending={setEditing}
            disabled={busy}
            save={async (outline, revision) => {
              const saved = await reportRequest<Project>(`/${id}`, "PUT", {
                revision,
                outline,
              });
              await refresh();
              return saved.revision;
            }}
          />

          <Button disabled={busy || editing} onClick={() => approve("outline")}>
            Approve outline
          </Button>
        </section>
      )}
      {(stage === "drafting" || stage === "review") && (
        <div className="grid gap-5 lg:grid-cols-[180px_minmax(0,1fr)_280px]">
          <nav
            aria-label="Chapter sections"
            className="surface-raised space-y-1 rounded-xl p-3"
          >
            {state.outline.map((s) => (
              <button
                key={s.id}
                onClick={() => setSection(s.id)}
                className={`block w-full rounded-lg p-2 text-left text-sm ${section === s.id ? "bg-primary/10 text-primary" : ""}`}
              >
                {s.id} {s.title}
                {state.sections[s.id]?.needs_review
                  ? " · Review needed"
                  : state.sections[s.id]
                    ? " ✓"
                    : ""}
              </button>
            ))}
          </nav>
          <section className="surface-raised min-w-0 space-y-4 rounded-2xl p-5">
            <h2 className="text-xl font-semibold">
              {section} {sectionItem?.title}
            </h2>
            <p className="text-sm text-muted-foreground">
              {sectionItem?.guidance}
            </p>
            <Button
              disabled={section.startsWith("3.") || busy || editing || !consent || !state.approvals.outline}
              onClick={() => enqueue("section", { section_id: section })}
            >
              {section.startsWith("3.") ? "Legacy Chapter 3 — AI generation unavailable" : "Generate section suggestion"}
            </Button>
            {state.sections[section]?.needs_review && (
              <Button
                variant="outline"
                disabled={busy || editing}
                onClick={() =>
                  perform(() =>
                    reportRequest(`/${id}/sections/${section}`, "PUT", {
                      revision: current.current!.revision,
                      content: state.sections[section].content,
                    }),
                  )
                }
              >
                Mark saved section as reviewed
              </Button>
            )}
            <SectionEditor
              inspect={(passageId) =>
                perform(async () => {
                  const passage = await reportRequest<Passage>(
                    `/${id}/evidence/${encodeURIComponent(passageId)}`,
                  );
                  setPassages((previous) => [
                    passage,
                    ...previous.filter((p) => p.id !== passage.id),
                  ]);
                })
              }
              key={section}
              content={state.sections[section]?.content}
              cacheKey={`biblionova-report-draft:${id}:${section}`}
              onPending={setEditing}
              revision={project.revision}
              passages={passages}
              disabled={busy || !state.approvals.outline}
              save={async (content, revision) => {
                const saved = await reportRequest<Project>(
                  `/${id}/sections/${section}`,
                  "PUT",
                  { revision, content },
                );
                await refresh();
                return saved.revision;
              }}
            />
            <div className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  perform(async () => {
                    const r = await reportRequest<{
                      revision: number;
                      findings: Project["state"]["findings"];
                    }>(`/${id}/validate`, "POST");
                    setValidation({
                      revision: r.revision,
                      findings: r.findings,
                    });
                  })
                }
              >
                Check citations and claims
              </Button>
              <Button
                variant="outline"
                disabled={section.startsWith("3.") || busy || !consent}
                onClick={() => enqueue("review", { section_id: section })}
              >
                Advisory model review
              </Button>
              <Button
                disabled={busy || editing}
                onClick={() => approve("review")}
              >
                Approve reviewed revision
              </Button>
            </div>
            <Findings
              project={project}
              findings={
                validation?.revision === project.revision
                  ? validation.findings
                  : undefined
              }
            />
          </section>
          <aside className="surface-raised min-w-0 space-y-3 rounded-xl p-4">
            <h2 className="font-semibold">Source passages</h2>
            <input
              aria-label="Search source passages"
              placeholder="Search evidence"
              className={inputClass}
              value={sourceQuery}
              onChange={(e) => setSourceQuery(e.target.value)}
            />
            <Button variant="outline" disabled={busy} onClick={() => sources()}>
              Retrieve passages
            </Button>
            <SourcePanel passages={passages} />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!sourceOffset || busy}
                onClick={() => sources(Math.max(0, sourceOffset - 15))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                disabled={passages.length < 15 || busy}
                onClick={() => sources(sourceOffset + 15)}
              >
                Next
              </Button>
            </div>
          </aside>
        </div>
      )}
      {stage === "export" && (
        <section className="surface-raised space-y-4 rounded-2xl p-5">
          <h2 className="text-xl font-semibold">
            Export saved revision {project.revision}
          </h2>
          <p className="text-sm text-muted-foreground">
            Exports use the exact approved revision and template version.
            References include cited sources only; the literature comparison
            table covers the reading collection. Word contents and page fields
            request refresh on open; use Update Fields in Word if necessary. PDF
            page references are rendered automatically.
          </p>
          <div className="flex gap-3">
            {["docx", "pdf"].map((format) => (
              <Button
                key={format}
                disabled={busy || !state.approvals.review}
                onClick={() =>
                  enqueue("export", {
                    format,
                    export_revision: project.revision,
                  })
                }
              >
                Prepare {format.toUpperCase()}
              </Button>
            ))}
          </div>
          <Findings
            project={project}
            findings={
              validation?.revision === project.revision
                ? validation.findings
                : undefined
            }
          />
        </section>
      )}
      <section className="surface-raised space-y-4 rounded-2xl p-5">
        <h2 className="text-xl font-semibold">Jobs and suggestions</h2>
        <p className="text-xs text-muted-foreground">
          Progress is persisted. Failed stages preserve existing writing. Retry
          creates a new job against the current revision; ambiguous provider
          timeouts may already have incurred charges.
        </p>
        {jobs.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No generation or document jobs yet.
          </p>
        )}
        {jobs.map((job) => (
          <article key={job.id} className="space-y-3 border-t pt-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-medium">
                  {job.kind} · {job.status}
                </h3>
                <p role="status" className="text-xs text-muted-foreground">
                  {job.progress} · Attempt {job.attempts}
                </p>
                {job.error && (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {job.error}
                  </p>
                )}
              </div>
              {["failed", "cancelled", "stale", "billing_uncertain"].includes(
                job.status,
              ) && (
                <Button
                  variant="outline"
                  disabled={
                    busy ||
                    (["section", "recommend", "notes", "review"].includes(
                      job.kind,
                    ) &&
                      !consent)
                  }
                  onClick={() =>
                    perform(() =>
                      reportRequest(
                        `/${id}/jobs/${job.id}/retry?consent=${consent}`,
                        "POST",
                      ),
                    )
                  }
                >
                  Retry current stage
                </Button>
              )}
              {["queued", "running", "retry_wait"].includes(job.status) && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    perform(() =>
                      reportRequest(`/${id}/jobs/${job.id}/cancel`, "POST"),
                    )
                  }
                >
                  Cancel
                </Button>
              )}
            </div>
            {job.kind === "external_search" && (
              <div className="text-sm">
                <p>
                  {job.result.count ?? 0} additional candidate papers retrieved.
                </p>
                {job.result.errors?.map((e, i) => (
                  <p key={i}>
                    {e.source}: {e.error}
                  </p>
                ))}
              </div>
            )}
            {job.result.findings?.map((finding, i) => (
              <p key={i} className="text-sm">
                {finding.severity}: {finding.message}
              </p>
            ))}
            {job.result.suggestion?.uncertainties?.map((message, i) => (
              <p key={i} className="text-sm text-muted-foreground">
                {message}
              </p>
            ))}
            <details className="text-xs">
              <summary>Usage and audit details</summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(job.usage, null, 2)}
              </pre>
              <p>
                Job {job.id} · Base revision {job.base_revision}
              </p>
            </details>
            {job.result.suggestion &&
              !job.result.decision &&
              ["section", "notes"].includes(job.kind) && (
                <div className="space-y-3">
                  <h4 className="text-sm font-medium">
                    Suggested replacement — review before accepting
                  </h4>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-lg bg-muted p-3">
                      <p className="mb-2 text-xs font-semibold">Current text</p>
                      {(
                        state.sections[job.result.context?.section || ""]
                          ?.content.paragraphs || []
                      ).map((p, i) => (
                        <p key={i} className="mb-2 whitespace-pre-wrap text-sm">
                          {p.text}
                        </p>
                      ))}
                    </div>
                    <div className="rounded-lg border p-3">
                      <p className="mb-2 text-xs font-semibold">Suggestion</p>
                      {job.result.suggestion.paragraphs?.map((p, i) => (
                        <p key={i} className="mb-2 whitespace-pre-wrap text-sm">
                          {p.text}
                        </p>
                      ))}
                      {job.result.suggestion.notes?.map((p, i) => (
                        <p key={i} className="mb-2 text-sm">
                          {p.statement}
                        </p>
                      ))}
                      <SourcePanel
                        passages={job.result.context?.passages || []}
                      />
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <Button
                      disabled={
                        busy ||
                        job.status !== "completed" ||
                        job.base_revision !== project.revision
                      }
                      onClick={() =>
                        perform(() =>
                          reportRequest(`/${id}/suggestions`, "POST", {
                            revision: current.current!.revision,
                            job_id: job.id,
                            accept: true,
                          }),
                        )
                      }
                    >
                      Accept replacement
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy || job.status !== "completed"}
                      onClick={() =>
                        perform(() =>
                          reportRequest(`/${id}/suggestions`, "POST", {
                            revision: current.current!.revision,
                            job_id: job.id,
                            accept: false,
                          }),
                        )
                      }
                    >
                      Reject
                    </Button>
                  </div>
                  {job.base_revision !== project.revision && (
                    <p className="text-xs text-muted-foreground">
                      The project changed after this suggestion. Generate again
                      against the current revision before accepting.
                    </p>
                  )}
                </div>
              )}
            {job.result.file_id && job.kind === "export" && (
              <Button
                variant="outline"
                onClick={() =>
                  perform(() => downloadReport(id, job.result.file_id!))
                }
              >
                Download revision {job.result.revision}
              </Button>
            )}
          </article>
        ))}
      </section>
      {jobs.length >= 20 && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const older = await reportRequest<{ items: Job[] }>(
                `/${id}/jobs?offset=${jobs.length}`,
              );
              setJobs((previous) => [...previous, ...older.items]);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Load older jobs
        </Button>
      )}
      <div className="flex justify-end">
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                "Delete this proposal, its uploaded documents, evidence, jobs, revisions and exports permanently?",
              )
            )
              perform(async () => {
                await reportRequest(`/${id}`, "DELETE");
                  clearReportDraftCache(id);
                router.push("/reports");
              });
          }}
        >
          Delete proposal project
        </Button>
      </div>
    </div>
  );
}

function BriefEditor({
  initial,
  revision,
  cacheKey,
  onPending,
  fields,
  save,
  disabled,
}: {
  initial: Brief;
  revision: number;
  cacheKey: string;
  onPending: (pending: boolean) => void;
  fields: string[];
  save: (value: Brief, revision: number) => Promise<number>;
  disabled: boolean;
}) {
  const { value, setValue, dirty, status, saveNow } = useReportDraft(
    initial,
    revision,
    cacheKey,
    save,
    validBrief,
    onPending,
  );
  return (
    <div className="space-y-4">
      <p role="status" className="text-xs text-muted-foreground">
        {status}
      </p>
      {fields.map((key) => (
        <label key={key} className="block text-sm">
          {fieldLabels[key]}
          <textarea
            rows={key === "working_title" || key === "language" ? 1 : 3}
            className={inputClass}
            value={value[key] || ""}
            disabled={disabled}
            maxLength={key === "working_title" ? 500 : 4000}
            onChange={(e) => {
              setValue((v) => ({ ...v, [key]: e.target.value }));
            }}
          />
        </label>
      ))}
      <Button variant="outline" disabled={disabled || !dirty} onClick={saveNow}>
        Save brief now
      </Button>
    </div>
  );
}

function OutlineEditor({
  outline,
  revision,
  cacheKey,
  onPending,
  save,
  disabled,
}: {
  outline: Outline[];
  revision: number;
  cacheKey: string;
  onPending: (pending: boolean) => void;
  save: (value: Outline[], revision: number) => Promise<number>;
  disabled: boolean;
}) {
  const { value, setValue, status, dirty, saveNow } = useReportDraft(
    outline,
    revision,
    cacheKey,
    save,
    validOutline,
    onPending,
  );
  return (
    <div className="space-y-4">
      <p role="status" className="text-xs text-muted-foreground">
        {status}
      </p>
      {value.map((item, i) => (
        <div key={item.id} className="rounded-xl border p-3">
          <Button
            variant="ghost"
            disabled={disabled}
            onClick={() => setValue((v) => v.filter((s) => s.id !== item.id))}
          >
            Remove {item.id}
          </Button>
          <label className="text-sm">
            {item.id} Section title
            <input
              className={inputClass}
              value={item.title}
              onChange={(e) =>
                setValue((v) =>
                  v.map((s, j) =>
                    j === i ? { ...s, title: e.target.value } : s,
                  ),
                )
              }
            />
          </label>
          <label className="mt-2 block text-sm">
            Guidance
            <textarea
              className={inputClass}
              rows={2}
              value={item.guidance}
              onChange={(e) =>
                setValue((v) =>
                  v.map((s, j) =>
                    j === i ? { ...s, guidance: e.target.value } : s,
                  ),
                )
              }
            />
          </label>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {["1", "2"].map((chapter) => (
          <Button
            key={chapter}
            variant="outline"
            disabled={disabled}
            onClick={() =>
              setValue((v) => [
                ...v,
                {
                  id: `${chapter}.${Math.max(0, ...v.filter((s) => s.chapter === chapter).map((s) => Number(s.id.split(".")[1]))) + 1}`,
                  chapter,
                  title: "New section",
                  guidance: "",
                },
              ])
            }
          >
            Add Chapter {chapter} section
          </Button>
        ))}
      </div>
      <Button disabled={disabled || !dirty} variant="outline" onClick={saveNow}>
        Save outline changes
      </Button>
    </div>
  );
}

export function SectionEditor({
  content,
  inspect,
  revision,
  cacheKey,
  onPending,
  passages,
  save,
  disabled,
}: {
  content?: Content;
  inspect: (passageId: string) => Promise<boolean>;
  revision: number;
  cacheKey: string;
  onPending: (pending: boolean) => void;
  passages: Passage[];
  save: (value: Content, revision: number) => Promise<number>;
  disabled: boolean;
}) {
  const emptyContent = React.useMemo<Content>(
    () => ({
      paragraphs: [{ text: "", kind: "proposed_work", citations: [] }],
      missing_evidence: [],
    }),
    [],
  );
  const { value, setValue, dirty, status, saveNow } = useReportDraft(
    content || emptyContent,
    revision,
    cacheKey,
    save,
    validContent,
    onPending,
  );
  function update(i: number, patch: Partial<Paragraph>) {
    setValue((v) => ({
      ...v,
      paragraphs: v.paragraphs.map((p, j) =>
        i === j ? { ...p, ...patch } : p,
      ),
    }));
  }
  return (
    <div className="space-y-4">
      <p role="status" className="text-xs text-muted-foreground">
        {status}
      </p>
      {value.paragraphs.map((p, i) => (
        <div key={i} className="space-y-2 rounded-xl border p-3">
          <Button
            variant="ghost"
            disabled={disabled || value.paragraphs.length === 1}
            onClick={() =>
              setValue((v) => ({
                ...v,
                paragraphs: v.paragraphs.filter((_, j) => j !== i),
              }))
            }
          >
            Remove paragraph {i + 1}
          </Button>
          <label className="block text-xs">
            Claim type
            <select
              aria-label={`Paragraph ${i + 1} claim type`}
              className={inputClass}
              value={p.kind}
              disabled={disabled}
              onChange={(e) =>
                update(i, { kind: e.target.value as Paragraph["kind"] })
              }
            >
              {[
                "author_statement",
                "interpretation",
                "user_decision",
                "proposed_work",
                "analysis_result",
              ].map((k) => (
                <option key={k} value={k}>
                  {k.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <textarea
            aria-label={`Paragraph ${i + 1}`}
            className={inputClass}
            rows={8}
            disabled={disabled}
            maxLength={8000}
            value={p.text}
            onChange={(e) => update(i, { text: e.target.value })}
          />
          {p.citations.map((c, j) => (
            <details key={`${c.passage_id}-${j}`} className="text-xs">
              <summary>
                Citation {j + 1}: {c.passage_id}
              </summary>
              <label className="mt-2 block">
                Exact supporting quote
                <textarea
                  className={inputClass}
                  rows={3}
                  maxLength={1000}
                  disabled={disabled}
                  value={c.quote}
                  onChange={(event) =>
                    update(i, {
                      citations: p.citations.map((citation, index) =>
                        index === j
                          ? { ...citation, quote: event.target.value }
                          : citation,
                      ),
                    })
                  }
                />
              </label>
              <Button variant="outline" onClick={() => inspect(c.passage_id)}>
                View full source passage
              </Button>
              <Button
                variant="ghost"
                disabled={disabled}
                onClick={() =>
                  update(i, {
                    citations: p.citations.filter((_, n) => n !== j),
                  })
                }
              >
                Remove citation
              </Button>
            </details>
          ))}
          <select
            aria-label={`Add citation to paragraph ${i + 1}`}
            className={inputClass}
            value=""
            disabled={disabled}
            onChange={(e) => {
              const source = passages.find((s) => s.id === e.target.value);
              if (source)
                update(i, {
                  citations: [
                    ...p.citations,
                    {
                      paper_id: source.paper_id,
                      passage_id: source.id,
                      quote: source.text.slice(0, 200),
                    },
                  ],
                });
            }}
          >
            <option value="">Attach inspected supporting passage…</option>
            {passages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.section || "Passage"} — {s.text.slice(0, 65)}
              </option>
            ))}
          </select>
        </div>
      ))}
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => {
          setValue((v) => ({
            ...v,
            paragraphs: [
              ...v.paragraphs,
              { text: "", kind: "proposed_work", citations: [] },
            ],
          }));
        }}
      >
        Add paragraph
      </Button>
      <label className="block text-sm">
        Missing evidence disclosures (one per line)
        <textarea
          className={inputClass}
          rows={3}
          value={value.missing_evidence.join("\n")}
          onChange={(e) => {
            setValue((v) => ({
              ...v,
              missing_evidence: e.target.value.split("\n").filter(Boolean),
            }));
          }}
        />
      </label>
      <Button
        disabled={
          disabled || !dirty || value.paragraphs.some((p) => !p.text.trim())
        }
        onClick={saveNow}
      >
        Save reviewed section
      </Button>
    </div>
  );
}

function SourcePanel({ passages }: { passages: Passage[] }) {
  return (
    <div className="space-y-3">
      {passages.map((p) => (
        <details key={p.id} className="rounded-lg border p-3 text-xs">
          <summary>
            {p.section || "Passage"} ·{" "}
            {p.page_index === null
              ? "Abstract"
              : `PDF page ${p.page_index + 1}`}
          </summary>
          <p className="mt-2 whitespace-pre-wrap leading-5">{p.text}</p>
          <p className="mt-2 break-all text-muted-foreground">
            {p.id} · SHA256 {p.document_hash}
          </p>
        </details>
      ))}
    </div>
  );
}
function Findings({
  project,
  findings,
}: {
  project: Project;
  findings?: Project["state"]["findings"];
}) {
  return (
    <div className="space-y-2">
      {(findings || project.state.findings).map((f, i) => (
        <p key={i} className="rounded-lg bg-muted p-3 text-sm">
          {f.severity}: {f.section ? `${f.section} · ` : ""}
          {f.message}
        </p>
      ))}
      {project.state.advisory_findings?.map((f, i) => (
        <p key={i} className="text-sm">
          Advisory: {f}
        </p>
      ))}
    </div>
  );
}
function PaperCollection({
  download,
  papers,
  busy,
  consent,
  decide,
  upload,
  notes,
}: {
  download: (fileId: string) => Promise<boolean>;
  papers: Paper[];
  busy: boolean;
  consent: boolean;
  decide: (p: Paper, decision: string, reason: string) => Promise<boolean>;
  upload: (p: Paper, file: File) => Promise<boolean>;
  notes: (p: Paper) => Promise<void>;
}) {
  return (
    <div className="space-y-3">
      {papers.map((p) => (
        <article key={p.id} className="surface-raised space-y-3 rounded-xl p-4">
          <h3 className="font-medium">
            {String(p.metadata.title || "Untitled")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {String(
              p.metadata.author || p.metadata.authors || "Unknown author",
            )}{" "}
            · {String(p.metadata.year || "Year unavailable")} ·{" "}
            {p.evidence_level.replaceAll("_", " ")}
          </p>
          <p className="text-xs">
            DOI: {String(p.metadata.doi || "Not supplied")} · Source:{" "}
            {String(p.provenance.source || "Unknown")} · {p.extraction_status}
          </p>
          <label className="block text-sm">
            Decision
            <select
              aria-label={`Decision for ${String(p.metadata.title)}`}
              className={inputClass}
              value={p.decision}
              disabled={busy}
              onChange={(e) => decide(p, e.target.value, p.reason)}
            >
              {["undecided", "include", "exclude"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Reason
            <input
              key={p.reason}
              className={inputClass}
              defaultValue={p.reason}
              disabled={busy}
              maxLength={2000}
              onBlur={(e) => {
                if (e.target.value !== p.reason)
                  decide(p, p.decision, e.target.value);
              }}
            />
          </label>
          <label className="block text-xs">
            Upload a searchable PDF (15 MB maximum)
            <input
              className="mt-2 block max-w-full"
              type="file"
              accept="application/pdf"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload(p, file);
                e.target.value = "";
              }}
            />
          </label>
          {p.document_id && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => download(p.document_id!)}
            >
              Download source PDF
            </Button>
          )}
          {p.extraction_error && (
            <p role="alert" className="text-sm text-destructive">
              {p.extraction_error}
            </p>
          )}
          <Button
            variant="outline"
            disabled={busy || !consent || p.decision !== "include"}
            onClick={() => notes(p)}
          >
            Prepare literature notes
          </Button>
          {p.notes.uncertainties?.map((message, i) => (
            <p key={i} className="text-sm text-muted-foreground">
              {message}
            </p>
          ))}
          {p.notes.notes?.map((n, i) => (
            <p key={i} className="text-sm">
              {n.statement}
            </p>
          ))}
        </article>
      ))}
    </div>
  );
}

function validBrief(value: Brief) {
  return Boolean(value.direction.trim());
}
function validContent(value: Content) {
  return (
    value.paragraphs.length > 0 && value.paragraphs.every((p) => p.text.trim())
  );
}

function validOutline(value: Outline[]) {
  return (
    value.length <= 40 &&
    value.every((s) => s.title.trim()) &&
    new Set(value.map((s) => s.chapter)).size === 2 &&
    value.every((s) => ["1", "2"].includes(s.chapter))
  );
}
