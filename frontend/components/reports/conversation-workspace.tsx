"use client";
import { usePlanAccess } from "@/lib/use-plan-access";
import { FeatureLock } from "@/components/billing/feature-lock";
import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowUp,
  FileText,
  ArrowLeft,
  PanelRight,
  Paperclip,
  Settings2,
  X,
  Square,
  Download,
  ChevronDown,
  LoaderCircle,
  CircleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import GuidedWorkspace, { SectionEditor } from "./guided-workspace";
import {
  reportRequest,
  streamReport,
  downloadReport,
  reportFileBlob,
  type Project,
  type Conversation,
  type Passage,
  type Job,
} from "@/lib/report-generation";

import type { ReportPreview } from "@/lib/report-stream";

const input =
  "w-full rounded-xl border border-border bg-background p-3 text-sm";
const requests = [
  "Create Chapters 1, 2 and 3 from my uploaded analysis. Choose relevant papers and explain evidence gaps.",
  "Make Chapter 2 more critical.",
  "Write Chapter 3 methodology with citations and a methodology infographic.",
];

function MethodologyImage({ projectId, fileId, title }: {
  projectId: string; fileId: string; title: string;
}) {
  const [url, setUrl] = React.useState("");
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    let objectUrl = "";
    reportFileBlob(projectId, fileId).then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [projectId, fileId]);
  if (failed) return <p role="alert" className="text-sm">The infographic could not be loaded. Reopen this report to retry.</p>;
  if (!url) return <p role="status" className="text-sm">Loading methodology infographic…</p>;
  // Private authenticated blob URLs cannot use the remote image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={title + ". Proposed research design; see the methodology steps below."} className="mx-auto h-auto w-full max-w-xl" />;
}

export default function ConversationWorkspace() {
  const access = usePlanAccess();
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = React.useState<Project | null>(null);
  const [conversation, setConversation] = React.useState<Conversation>({
    run: null,
    messages: [],
    question: null,
    next_after: 0,
  });
  const [text, setText] = React.useState("");
  const [chapterChoice, setChapterChoice] = React.useState("1");
  const [consent, setConsent] = React.useState(false);
  const [external, setExternal] = React.useState(false);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [checkedAt, setCheckedAt] = React.useState(0);
  const draftDialog = React.useRef<HTMLDialogElement>(null);
  const [resourcesOpen, setResourcesOpen] = React.useState(false);
  const [advanced, setAdvanced] = React.useState(false);
  const [guided, setGuided] = React.useState(false);
  const [section, setSection] = React.useState("1.1");
  const [editing, setEditing] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [passages, setPassages] = React.useState<Passage[]>([]);
  const [selectedSource, setSelectedSource] = React.useState<Passage | null>(
    null,
  );
  const composer = React.useRef<HTMLTextAreaElement>(null);
  const [answer, setAnswer] = React.useState("");
  const [jobs, setJobs] = React.useState<Job[]>([]);
  const [exports, setExports] = React.useState<Job[]>([]);
  const [undoRevision, setUndoRevision] = React.useState<number | null>(null);
  const [budget, setBudget] = React.useState("0.20");
  const seenQuestion = React.useRef("");
  const cursor = React.useRef(0);
  const log = React.useRef<HTMLDivElement>(null);
  const [previews, setPreviews] = React.useState<ReportPreview[]>([]);
  React.useEffect(() => {
    log.current?.scrollTo({
      top: log.current.scrollHeight,
      behavior: "smooth",
    });
  }, [conversation.messages.length, conversation.run?.status, previews]);
  const key = React.useRef<string | null>(null);
  const refresh = React.useCallback(async () => {
    const [p, c, j] = await Promise.all([
      reportRequest<Project>(`/${id}`),
      reportRequest<Conversation>(
        `/${id}/conversation?after=${cursor.current}`,
      ),
      reportRequest<{ items: Job[] }>(`/${id}/jobs`),
    ]);
    setProject(p);
    setCheckedAt(Date.now());
    setJobs(j.items);
    setExports(j.items.filter((j) => j.kind === "export"));
    cursor.current = c.next_after;
    setConversation((old) => ({
      ...c,
      messages: [
        ...old.messages,
        ...c.messages.filter((m) => !old.messages.some((x) => x.id === m.id)),
      ],
    }));
    if (c.question && c.question.id !== seenQuestion.current) {
      seenQuestion.current = c.question.id;
      setAnswer("");
    }
  }, [id]);
  React.useEffect(() => {
    let alive = true;
    const update = () =>
      refresh().catch((e) => {
        if (alive) setError(e.message);
      });
    void update();
    const timer = setInterval(() => void update(), 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [refresh]);
  const running = conversation.run?.status === "running";
  React.useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    async function connect() {
      while (!controller.signal.aborted) {
        try {
          await streamReport(id, controller.signal, setPreviews);
        } catch {
          // Durable polling still delivers saved work; reconnect previews independently.
        }
        if (!controller.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    void connect();
    return () => controller.abort();
  }, [id, running]);
  async function perform(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function send(requestText = text, chapters?: string[]) {
    const reply = conversation.question ? answer : requestText;
    if (!project || !reply.trim() || !access.has("reports")) return;
    if (dirty) {
      setError("Save your manual edits before sending another request.");
      return;
    }
    const command = reply.trim().toLowerCase();
    if (command === "stop" || command === "pause") {
      await stop();
      setText("");
      return;
    }
    if (
      !conversation.question &&
      (command === "continue" || command === "resume")
    ) {
      await resume();
      setText("");
      return;
    }
    if (conversation.question) {
      await submitAnswer(false);
      return;
    }
    key.current ||= crypto.randomUUID();
    await perform(async () => {
      setUndoRevision(project.revision);
      await reportRequest(`/${id}/conversation`, "POST", {
        revision: project.revision,
        text: requestText,
        ...(chapters ? { chapters } : {}),
        request_key: key.current,
        ...(chapters ? {} : { focus_section: section }),
        consent,
        external_search: external,
      });
      key.current = null;
      setText("");
      setEditing(false);
    });
  }
  async function submitAnswer(chooseForMe: boolean) {
    const question = conversation.question;
    if (!question) return;
    await perform(async () => {
      await reportRequest(`/${id}/questions/${question.id}/answer`, "POST", {
        revision: question.revision,
        answer: chooseForMe ? "" : answer,
        choose_for_me: chooseForMe,
      });
      setAnswer("");
    });
  }
  async function stop() {
    if (conversation.run)
      await perform(() =>
        reportRequest(`/${id}/runs/${conversation.run!.id}/stop`, "POST"),
      );
  }
  async function resume() {
    if (conversation.run && project)
      await perform(() =>
        reportRequest(`/${id}/runs/${conversation.run!.id}/resume`, "POST", {
          revision: project.revision,
        }),
      );
  }
  function openDraft(sectionId?: string) {
    if (sectionId && sectionId !== section) {
      if (dirty) return;
      setSection(sectionId);
      setEditing(false);
      setSelectedSource(null);
    }
    draftDialog.current?.showModal();
  }
  async function inspect(passageId: string) {
    try {
      const p = await reportRequest<Passage>(
        `/${id}/evidence/${encodeURIComponent(passageId)}`,
      );
      setSelectedSource(p);
      setPassages((old) => [...old.filter((x) => x.id !== p.id), p]);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }
  if (!project)
    return (
      <p className="p-8" role={error ? "alert" : "status"}>
        {error || "Opening your research workspace…"}
      </p>
    );
  if (guided)
    return (
      <>
        <Button
          className="m-5"
          variant="outline"
          onClick={() => {
            setGuided(false);
            void refresh();
          }}
        >
          Back to conversation
        </Button>
        <GuidedWorkspace />
      </>
    );
  const content = project.state.sections[section]?.content;
  const pending = conversation.question;
  const run = conversation.run;
  const activeJob = jobs.find((job) => job.kind === "autonomy" && ["running", "retry_wait", "queued"].includes(job.status))
    || (run?.status === "failed" ? jobs.find((job) => ["failed", "billing_uncertain"].includes(job.status)) : undefined)
    || jobs.find((job) => job.id === run?.active_job_id);
  const failed = run?.status === "failed";
  const elapsed =
    run?.created_at
      ? Math.max(
          0,
          Math.floor(((running ? checkedAt : new Date(run.updated_at || run.created_at).getTime()) - new Date(run.created_at).getTime()) / 1000),
        )
      : null;
  const supportedOutline = project.state.outline.filter((item) => ["1", "2", "3"].includes(item.chapter));
  const written = supportedOutline.filter((item) =>
    project.state.sections[item.id]?.content.paragraphs.some((p) =>
      p.text.trim(),
    ),
  ).length;
  const activity = running
    ? activeJob?.status === "retry_wait"
      ? "Waiting to retry the provider"
      : activeJob?.status === "queued"
        ? "Queued — waiting for a worker"
        : run?.graph?.stage || "Writing your report"
    : failed
      ? "Generation stopped — the last step failed"
      : run?.status === "waiting"
        ? "Waiting for your answer"
        : run?.status === "budget_wait"
          ? "Paused — spending limit reached"
          : run?.status === "completed"
            ? "Your draft is ready"
            : "Generation paused";
  return (
    <div className="mx-auto flex h-[calc(100dvh-6rem)] min-h-[32rem] max-w-[1800px] flex-col px-4 pt-4 md:h-[calc(100dvh-1.5rem)] md:px-6 md:pt-5">
      <header className="mb-5 flex shrink-0 items-center justify-between gap-4 border-b border-border/60 pb-4">
        <div className="min-w-0">
          <Link href="/reports" className="mb-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3" /> Reports</Link>
          <h1 className="truncate text-base font-semibold" title={project.state.brief.working_title}>{project.state.brief.working_title || "Your research workspace"}</h1>
          <p className="mt-1 text-[11px] text-muted-foreground">{project.state.user_review ? "Marked reviewed by you" : "AI draft · Review before academic use"} · Saved revision {project.revision}</p>
        </div>
        <Button variant="ghost" className="shrink-0 lg:hidden" aria-label="Show outputs and sources" aria-expanded={resourcesOpen} aria-controls="report-resources" onClick={() => setResourcesOpen((value) => !value)}><PanelRight className="size-4" /> Resources</Button>
      </header>
      {project.state.coverage_warning && <p className="mb-3 shrink-0 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-xs">{project.state.coverage_warning}</p>}
      <div className="grid min-h-0 flex-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:gap-10 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="flex min-h-0 min-w-0 flex-col pb-3" aria-label="Research conversation workspace">
          <h2 className="sr-only">Streaming assistant</h2>
          {run && (
            <section
              aria-label="Report generation progress"
              className={`mx-auto mb-3 max-h-[28%] w-full max-w-3xl shrink-0 overflow-y-auto rounded-2xl border p-3 ${failed ? "bg-destructive/5" : "bg-primary/5"}`}
            >
              <div className="flex flex-wrap items-center gap-3">
                {running && (
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-5 animate-spin text-primary motion-reduce:animate-none"
                  />
                )}
                {failed && (
                  <CircleAlert
                    aria-hidden="true"
                    className="size-5 text-destructive"
                  />
                )}
                <div className="min-w-0 flex-1" role="status" aria-live="polite">
                  <p className="text-sm font-medium">{activity}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {written} of {supportedOutline.length} sections written ·
                    Saved revision {project.revision}
                    {elapsed !== null &&
                      ` · ${Math.floor(elapsed / 60)}m ${elapsed % 60}s since request`}
                    {activeJob &&
                      activeJob.attempts > 1 &&
                      ` · Attempt ${activeJob.attempts} of 3`}
                  </p>
                  {running && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {activeJob?.progress || "Preparing the next step…"} · You can
                      leave this page; work continues in the background.
                    </p>
                  )}
                </div>
                {running && (
                  <Button variant="outline" disabled={busy} onClick={stop}>
                    <Square className="size-4" />
                    Stop
                  </Button>
                )}
                {["paused", "failed", "budget_wait"].includes(run.status) && (
                  <Button disabled={busy} onClick={resume}>
                    Resume
                  </Button>
                )}
                {pending && (
                  <Button
                    variant="outline"
                    onClick={() => composer.current?.focus({ preventScroll: true })}
                  >
                    Answer question
                  </Button>
                )}
              </div>
              {running && (
                <div
                  role="progressbar"
                  aria-label="Report generation in progress"
                  aria-valuetext="Working; completion time is not yet known"
                  className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <div className="h-full w-full animate-pulse rounded-full bg-primary/60 motion-reduce:animate-none" />
                </div>
              )}
              {failed && (
                <p role="alert" className="mt-3 text-sm">
                  {activeJob?.error ||
                    "The last step could not finish. Your saved work is preserved."}
                  {activeJob?.status === "billing_uncertain" &&
                    " The provider may have charged for the failed step. Review usage in Details before resuming."}
                  {activeJob && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Request ID: {activeJob.id}
                    </span>
                  )}
                </p>
              )}
              {run.graph?.blocked.map((item) => <p key={item.task} className="mt-2 text-xs text-amber-700 dark:text-amber-400">{item.section ? `Section ${item.section}: ` : ""}{item.message}</p>)}
              {run.status === "budget_wait" && (
                <p className="mt-2 text-sm">
                  Your draft is saved. Review the spending limit in Details before
                  resuming.
                </p>
              )}
            </section>
          )}
          {error && (
            <p
              role="alert"
              className="mx-auto mb-3 w-full max-w-3xl shrink-0 rounded-2xl border border-destructive/40 p-3 text-sm"
            >
              {error}
            </p>
          )}
          <div
            ref={log}
            role="log"
            aria-label="Research conversation"
            aria-live="polite"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 md:px-5"
          >
            <div className="mx-auto w-full max-w-3xl space-y-6 py-5">
            {!conversation.messages.length && (
              <p className="text-sm leading-6 text-muted-foreground">
                Tell me what you want to write. I’ll use the attached analysis,
                select evidence, propose a plan, and create an editable draft.
              </p>
            )}
            {conversation.messages.map((m) => (
              <article
                key={m.id}
                className={
                  m.role === "user"
                    ? "ml-auto max-w-[85%] rounded-2xl bg-muted px-4 py-3"
                    : "py-3"
                }
              >
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {m.role === "user" ? "You" : "BiblioNova"}
                </p>
                <p className="whitespace-pre-wrap text-sm leading-6">
                  {m.text}
                </p>
              </article>
            ))}
            {Object.entries(project.state.sections).filter(([, value]) =>
              value.run_id === run?.id && value.origin === "autonomous"
            ).map(([key, value]) => (
              <article key={`saved-${key}`} className="py-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">Saved draft · Section {key} · Review required</p>
                {value.content.paragraphs.map((paragraph, index) => (
                  <p key={index} className="mb-3 whitespace-pre-wrap text-sm leading-6">{paragraph.text}</p>
                ))}
              </article>
            ))}
            {running && previews.filter((preview) => preview.run_id === run?.id && preview.text).map((preview) => (
              <article key={preview.job_id} className="mr-2 rounded-xl bg-primary/5 p-3" aria-label="Live writing preview">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  {preview.section_id ? `Writing section ${preview.section_id}` : preview.stage === "ResearchPlan" ? "Preparing the research brief" : "Planning the outline"} · Unvalidated preview
                </p>
                <p className="whitespace-pre-wrap text-sm leading-6">{preview.text}<span aria-hidden="true" className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-primary motion-reduce:animate-none" /></p>
              </article>
            ))}
            </div>
          </div>
          {!conversation.messages.length && (
            <div className="mx-auto w-full max-w-3xl flex max-h-24 shrink-0 flex-wrap gap-2 overflow-y-auto border-t p-4">
              {requests.map((r) => (
                <button
                  key={r}
                  className="rounded-lg border px-3 py-2 text-left text-xs hover:bg-muted"
                  onClick={() => setText(r)}
                >
                  {r}
                </button>
              ))}
            </div>
          )}
          {access.ready && !access.has("reports") && <FeatureLock title="Upgrade to continue generating this report" />}
          <form
            className="mx-auto max-h-[52%] w-full max-w-3xl shrink-0 space-y-3 overflow-y-auto rounded-3xl border border-border bg-card p-4 shadow-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
              <span className="truncate" title={project.state.analysis_name}>Based on {project.state.analysis_name}</span>
              <span className="shrink-0">Chapters 1–3</span>
            </div>
            {!pending && (
              <div className="space-y-2 rounded-xl bg-muted/50 p-3">
                <label htmlFor="report-chapter" className="block text-xs font-medium">Generate from uploaded data and attached sources</label>
                <div className="flex flex-wrap gap-2">
                  <select id="report-chapter" value={chapterChoice} onChange={(e) => setChapterChoice(e.target.value)} disabled={busy || running} className="min-w-0 flex-1 rounded-lg border bg-background p-2 text-sm">
                    <option value="1">Chapter 1 — Introduction</option>
                    <option value="2">Chapter 2 — Literature Review</option>
                    <option value="3">Chapter 3 — Methodology</option>
                    <option value="all">All chapters (1–3)</option>
                  </select>
                  <Button type="button" disabled={busy || running || dirty || !consent} onClick={() => {
                    key.current = null;
                    const chapters = chapterChoice === "all" ? ["1", "2", "3"] : [chapterChoice];
                    const request = `Generate ${chapterChoice === "all" ? "Chapters 1, 2 and 3" : `Chapter ${chapterChoice}`} using my uploaded analysis and attached sources. Write substantive professional research prose with APA 7 citations. ${chapters.includes("3") ? "Explain and justify the methodology, procedures, data collection, analysis and evaluation, with a methodology infographic in Chapter 3." : ""} Preserve writing in other chapters. ${text.trim()}`;
                    void send(request, chapters);
                  }}>Generate</Button>
                </div>
                <p className="text-[11px] text-muted-foreground">APA 7 citations · Reference thesis layout · Generate and review one chapter at a time. Your message can add specific instructions.</p>
              </div>
            )}
            {pending && (
              <fieldset className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
                <legend className="px-1 text-sm font-medium">
                  {pending.text}
                </legend>
                <p
                  id="question-reason"
                  className="text-xs leading-5 text-muted-foreground"
                >
                  {pending.reason}
                </p>
                {pending.suggestions.length > 0 && (
                  <div className="grid gap-2" aria-label="Suggested answers">
                    {pending.suggestions.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        disabled={busy}
                        aria-pressed={answer === suggestion}
                        className={`rounded-lg border p-3 text-left text-sm hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary ${answer === suggestion ? "border-primary bg-primary/10" : "bg-background"}`}
                        onClick={() => {
                          setAnswer(suggestion);
                          composer.current?.focus({ preventScroll: true });
                        }}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Choose an option or write your own answer below. Nothing is
                  sent until you continue.
                </p>
                {pending.optional && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || dirty}
                    onClick={() => submitAnswer(true)}
                  >
                    Choose for me
                  </Button>
                )}
              </fieldset>
            )}
            <label className="sr-only" htmlFor="research-request">
              {pending ? "Your answer" : "Your research request"}
            </label>
            <textarea
              id="research-request"
              ref={composer}
              aria-describedby={pending ? "question-reason" : undefined}
              className="max-h-40 min-h-20 w-full resize-y border-0 bg-transparent px-1 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground"
              placeholder={
                pending
                  ? "Choose an option above, or type your own answer…"
                  : "Ask for a change, a section, or an explanation…"
              }
              value={pending ? answer : text}
              maxLength={6000}
              onChange={(e) => {
                if (pending) setAnswer(e.target.value);
                else {
                  setText(e.target.value);
                  key.current = null;
                }
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            {!conversation.run && (
              <label className="flex items-start gap-2 text-xs leading-5">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                Allow selected content to be sent to the configured AI provider
                for this report. API usage is billed by the provider.
              </label>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                Ctrl/⌘ + Enter to send
              </span>
              <Button
                disabled={
                  !access.has("reports") || busy ||
                  !(pending ? answer : text).trim() ||
                  dirty ||
                  (!conversation.run && !consent)
                }
                type="submit"
                aria-disabled={!access.has("reports")}
                className="size-9 rounded-full p-0"
                aria-label={pending ? "Send answer" : "Send request"}
              >
                <span className="sr-only">{pending
                  ? "Continue with answer"
                  : conversation.run
                    ? "Send request"
                    : "Generate report"}</span>
                <ArrowUp className="size-4" />
              </Button>
            </div>
          </form>
        </section>
        <aside id="report-resources" aria-label="Report outputs and sources" className={
          "min-h-0 flex-col gap-4 overflow-y-auto pb-4 " + (resourcesOpen
            ? "fixed inset-x-4 bottom-24 top-20 z-30 flex rounded-3xl border bg-background p-4 shadow-xl lg:static lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none"
            : "hidden lg:flex")
        }>
          <div className="flex items-center justify-between lg:hidden"><h2 className="font-medium">Your workspace</h2><Button size="icon" variant="ghost" aria-label="Close resources" onClick={() => setResourcesOpen(false)}><X /></Button></div>
          <section className="rounded-3xl border border-border/70 bg-muted/35 p-5" aria-label="Report outputs">
            <div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-medium">Outputs</h2><FileText className="size-4 text-muted-foreground" /></div>
            <button type="button" onClick={() => openDraft()} className="w-full rounded-2xl border bg-background p-4 text-left transition-colors hover:border-primary/40">
              <div className="flex items-center gap-3"><FileText className="size-5 shrink-0 text-primary" /><div><p className="text-sm font-medium">Research proposal</p><p className="mt-1 text-xs text-muted-foreground">Chapters 1–3 · {written} of {supportedOutline.length} sections</p></div></div>
              <span className="mt-4 block text-xs font-medium text-primary">Open draft →</span>
            </button>
            {written > 0 && <div className="mt-3 space-y-1">{project.state.outline.filter((item) => project.state.sections[item.id]).map((item) => <button key={item.id} type="button" disabled={dirty} onClick={() => openDraft(item.id)} className="block w-full truncate rounded-lg px-2 py-2 text-left text-xs text-muted-foreground hover:bg-background hover:text-foreground">{item.id} {item.title}</button>)}</div>}
            {exports.filter((job) => job.status === "completed" && job.result.file_id).map((job) => <button type="button" key={job.id} className="mt-3 flex w-full items-center gap-2 rounded-xl border bg-background p-3 text-left text-xs hover:border-primary/40" onClick={() => perform(() => downloadReport(id, job.result.file_id!))}><Download className="size-4" />{job.result.format?.toUpperCase() || "Report"} · Revision {job.result.revision}</button>)}
          </section>
          <section className="rounded-3xl border border-border/70 bg-muted/35 p-5" aria-label="Report sources">
            <div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-medium">Sources</h2><Paperclip className="size-4 text-muted-foreground" /></div>
            <Link href={`/analyze/${project.analysis_id}`} target="_blank" rel="noopener noreferrer" className="flex items-start gap-3 rounded-xl p-2 hover:bg-background"><FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0"><span className="line-clamp-2 text-sm">{project.state.analysis_name}</span><span className="mt-1 block text-xs text-muted-foreground">Saved analysis · Dataset attached</span></span></Link>
            {(project.state.approved_evidence?.papers || []).map((paper) => <details key={paper.id} className="mt-3 rounded-xl border border-border/60 bg-background p-3"><summary className="cursor-pointer text-xs font-medium leading-5">{String(paper.metadata.title || "Untitled paper")}</summary><p className="mt-2 text-xs text-muted-foreground">{paper.evidence_level === "full_text" ? "Full text available" : paper.evidence_level === "abstract_only" ? "Abstract available" : "Metadata only"}{paper.metadata.year ? ` · ${paper.metadata.year}` : ""}</p></details>)}
            {!project.state.approved_evidence?.papers.length && <p className="mt-3 text-xs leading-5 text-muted-foreground">Selected papers will appear here as the assistant gathers evidence.</p>}
            <Button className="mt-4 w-full justify-start" variant="ghost" disabled={dirty} onClick={() => setGuided(true)}>Manage sources and uploads</Button>
          </section>
          <Button variant="ghost" className="justify-between px-4" onClick={() => setAdvanced((value) => !value)} aria-expanded={advanced}><span className="flex items-center gap-2"><Settings2 className="size-4" /> Research settings</span><ChevronDown className={`size-4 transition-transform ${advanced ? "rotate-180" : ""}`} /></Button>
      {advanced && (
        <section className="space-y-4 rounded-2xl border bg-background p-4">
          <h2 className="font-semibold">Sources, assumptions and controls</h2>
          <label className="block text-sm">
            Optional example PDF (structure only)
            <input
              aria-label="Example PDF structure"
              className="mt-2 block w-full text-sm"
              type="file"
              accept="application/pdf"
              disabled={busy || running}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void perform(async () => {
                  const form = new FormData();
                  form.append("file", file);
                  await reportRequest(
                    `/${id}/template?revision=${project.revision}`,
                    "POST",
                    form,
                  );
                });
              }}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Example text is untrusted. Only headings guide the outline;
            identities, declarations and results are not copied. Rendering
            remains UiTM-style with author-date references.{" "}
            {project.state.template_source &&
              `Example: ${project.state.template_source.status}. ${project.state.template_source.error || ""}`}
          </p>

          <p className="text-sm">
            Spent ${project.budget.spent_usd.toFixed(5)} · Reserved $
            {project.budget.reserved_usd.toFixed(5)} · {project.budget.limit_usd === null ? "No spending limit" : `Limit $${project.budget.limit_usd.toFixed(2)}`}. Provider estimates and
            reported charges are retained in the job history.
          </p>
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={external}
              onChange={(e) => setExternal(e.target.checked)}
            />
            Allow additional public-source searches for the next request
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {project.budget.limit_usd !== null && <>
            <label className="text-sm">
              Report spending limit (USD)
              <input
                aria-label="Report spending limit"
                className={input + " mt-1 max-w-32"}
                type="number"
                min="0.001"
                step="0.01"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </label>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                perform(() =>
                  reportRequest(`/${id}/budget`, "PUT", {
                    revision: project.revision,
                    limit_usd: Number(budget),
                  }),
                )
              }
            >
              Save budget
            </Button>
            </>}
            <Button
              variant="outline"
              disabled={busy || running || dirty}
              onClick={() =>
                perform(() =>
                  reportRequest(`/${id}/reviewed`, "POST", {
                    revision: project.revision,
                  }),
                )
              }
            >
              Mark this revision reviewed
            </Button>
          </div>
          <details>
            <summary className="cursor-pointer text-sm">
              Research decisions and assumptions
            </summary>
            {project.state.decisions?.map((d, i) => (
              <p className="mt-3 text-xs leading-5" key={i}>
                <strong>{d.category.replaceAll("_", " ")}</strong>:{" "}
                {typeof d.value === "string"
                  ? d.value
                  : JSON.stringify(d.value)}{" "}
                — {d.reason}
              </p>
            ))}
          </details>
          <details>
            <summary className="cursor-pointer text-sm">
              Validation findings
            </summary>
            {project.state.findings.map((f, i) => (
              <p key={i} className="mt-2 text-xs">
                {f.section} {f.message}
              </p>
            ))}
            {project.state.advisory_findings?.map((f, i) => (
              <p key={i} className="mt-2 text-xs">
                Advisory: {f}
              </p>
            ))}
          </details>
          <Button variant="outline" disabled={dirty} onClick={() => setGuided(true)}>
            Open source workspace
          </Button>
        </section>
      )}
        </aside>
      </div>
      <dialog ref={draftDialog} aria-label="Research proposal draft" className="fixed inset-0 m-auto max-h-[90dvh] w-[min(1100px,calc(100vw-2rem))] max-w-none overflow-y-auto rounded-3xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-sm" onCancel={(event) => { if (dirty) event.preventDefault(); }} onClose={() => { if (!dirty) setEditing(false); }}>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-background/95 px-5 py-3 backdrop-blur"><div><h2 className="text-sm font-semibold">Research proposal</h2><p className="mt-1 text-xs text-muted-foreground">{dirty ? "Save your edits before closing" : `Saved revision ${project.revision} · Chapters 1–3`}</p></div><Button variant="ghost" size="icon" aria-label="Close report draft" disabled={dirty} onClick={() => draftDialog.current?.close()}><X className="size-4" /></Button></div>
        <section className="surface-raised min-w-0 rounded-2xl border">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <span className="flex items-center gap-2 text-sm font-medium">
              <FileText className="size-4" />
              Editable report
            </span>
            <div className="flex gap-2">
              {content && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setEditing((v) => !v)}
                >
                  {editing ? "Preview" : "Edit section"}
                </Button>
              )}
              {undoRevision !== null && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || dirty}
                  onClick={() =>
                    perform(async () => {
                      await reportRequest(`/${id}/restore`, "POST", {
                        revision: project.revision,
                        restore_revision: undoRevision,
                      });
                      setUndoRevision(null);
                    })
                  }
                >
                  Undo request
                </Button>
              )}
            </div>
          </div>
          <nav
            aria-label="Report chapters"
            className="flex gap-2 overflow-x-auto border-b p-3"
          >
            {project.state.outline.map((s) => (
              <button
                key={s.id}
                disabled={dirty}
                className={
                  "shrink-0 rounded-lg px-3 py-2 text-xs " +
                  (section === s.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted")
                }
                onClick={() => {
                  setSection(s.id);
                  setEditing(false);
                  setSelectedSource(null);
                }}
              >
                {s.id} {s.title}
              </button>
            ))}
          </nav>
          <div className="min-h-96 p-5 md:p-8">
            <h2 className="mb-5 text-xl font-semibold">
              {project.state.outline.find((s) => s.id === section)?.title ||
                "Research draft · Chapters 1–3"}
            </h2>
            <p className="mb-4 text-xs text-muted-foreground">
              {project.state.sections[section]?.review_status === "reviewed" ? "Draft — advisory review completed" : project.state.sections[section]?.review_status === "needs_revision" ? "Draft — revision requested" : "Draft — not yet reviewed"}
            </p>
            {project.state.section_findings?.[section]?.map((finding, index) => (
              <p key={index} className="mb-3 rounded-lg bg-amber-500/10 p-3 text-xs">Review finding: {finding}</p>
            ))}
            {project.state.methodology && (
              <details className="mb-5 rounded-xl border p-4" open>
                <summary className="cursor-pointer text-sm font-semibold">Suggested methodology · proposed</summary>
                <div className="mt-3 space-y-3 text-sm leading-6">
                  <p className="font-medium">{project.state.methodology.recommended_method}</p>
                  <p>{project.state.methodology.rationale}</p>
                  <p><strong>Data collection:</strong> {project.state.methodology.data_collection}</p>
                  <p><strong>Analysis:</strong> {project.state.methodology.analysis}</p>
                  <p><strong>Evaluation:</strong> {project.state.methodology.evaluation}</p>
                  <ol className="list-decimal space-y-1 pl-5">{project.state.methodology.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
                  <p><strong>Alternatives:</strong> {project.state.methodology.alternatives.join("; ")}</p>
                  <p><strong>Limitations:</strong> {project.state.methodology.limitations.join("; ")}</p>
                  <p className="text-xs text-muted-foreground">Review this recommendation before conducting research. Ask in the conversation to change the method.</p>
                </div>
              </details>
            )}
            {editing ? (
              <SectionEditor
                key={section}
                content={content}
                inspect={inspect}
                passages={passages}
                revision={project.revision}
                cacheKey={`biblionova-report-draft:${id}:${section}`}
                onPending={setDirty}
                disabled={false}
                save={async (value, revision) => {
                  const next = await reportRequest<Project>(
                    `/${id}/sections/${section}`,
                    "PUT",
                    { revision, content: value },
                  );
                  setProject(next);
                  return next.revision;
                }}
              />
            ) : content ? (
              <div className="space-y-5">
                {content.paragraphs.map((p, i) => (
                  <div key={i}>
                    <p className="whitespace-pre-wrap text-sm leading-7">
                      {p.text}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {Array.from(
                        new Map(
                          p.citations.map((c) => [c.passage_id, c]),
                        ).values(),
                      ).map((c) => (
                        <button
                          key={c.passage_id}
                          className="rounded border px-2 py-1 text-xs text-primary"
                          onClick={() => void inspect(c.passage_id)}
                        >
                          Inspect source · {c.paper_id.slice(0, 8)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {content.missing_evidence.map((m, i) => (
                  <p
                    key={i}
                    className="rounded-lg bg-amber-500/10 p-3 text-xs leading-5"
                  >
                    Evidence limitation: {m}
                  </p>
                ))}
              </div>
            ) : (
              <div className="space-y-3 py-12 text-center text-muted-foreground">
                <FileText className="mx-auto size-9 opacity-50" />
                <p className="text-sm">
                  Your report will appear here as sections are written.
                </p>
              </div>
            )}
            {project.state.diagrams
              ?.filter((d) => d.section_id === section)
              .map((d) => (
                <figure key={d.title} className="my-6 rounded-xl border p-4">
                  <figcaption className="mb-3 text-sm font-medium">
                    {d.title} · proposed
                  </figcaption>
                  {d.image_file_id && <MethodologyImage key={d.image_file_id} projectId={id} fileId={d.image_file_id} title={d.title} />}
                  <div className="flex flex-col items-center gap-2">
                    {d.nodes.map((n, i) => (
                      <React.Fragment key={i}>
                        <div className="w-full max-w-sm rounded-lg border border-primary/30 bg-primary/5 p-3 text-center text-sm">
                          {n}
                        </div>
                        {i < d.nodes.length - 1 && <span aria-hidden>↓</span>}
                      </React.Fragment>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    {d.caption}
                  </p>
                </figure>
              ))}
            {selectedSource && (
              <aside className="mt-6 rounded-xl border border-primary/30 bg-primary/5 p-4">
                <h3 className="text-sm font-semibold">Supporting passage</h3>
                <p className="my-2 text-xs text-muted-foreground">
                  {selectedSource.page_index === null
                    ? "Abstract evidence"
                    : `Physical PDF page ${selectedSource.page_index + 1}`}{" "}
                  · {selectedSource.section}
                </p>
                <p className="whitespace-pre-wrap text-sm leading-6">
                  {selectedSource.text}
                </p>
              </aside>
            )}
          </div>
          <div className="flex flex-wrap gap-2 border-t p-4">
            {(["docx", "pdf"] as const).map((format) => (
              <Button
                key={format}
                variant="outline"
                disabled={
                  !access.has("reports") || busy ||
                  running ||
                  dirty ||
                  !Object.keys(project.state.sections).length
                }
                onClick={() =>
                  perform(() =>
                    reportRequest(`/${id}/jobs`, "POST", {
                      revision: project.revision,
                      export_revision: project.revision,
                      kind: "export",
                      format,
                      idempotency_key: crypto.randomUUID(),
                    }),
                  )
                }
              >
                Prepare {format.toUpperCase()}
              </Button>
            ))}
            {exports
              .filter((j) => j.status === "completed" && j.result.file_id)
              .map((j) => (
                <Button
                  key={j.id}
                  variant="outline"
                  onClick={() =>
                    perform(() => downloadReport(id, j.result.file_id!))
                  }
                >
                  <Download className="size-4" />
                  Download {j.result.format?.toUpperCase() || "file"} · revision{" "}
                  {j.result.revision}
                </Button>
              ))}
            {exports.some((j) => ["queued", "running"].includes(j.status)) && (
              <span role="status" className="self-center text-xs">
                Preparing download…
              </span>
            )}
            {exports
              .filter((j) => j.status === "failed")
              .map((j) => (
                <p role="alert" key={j.id} className="text-xs text-destructive">
                  {j.error}
                </p>
              ))}
          </div>
        </section>
      </dialog>
    </div>
  );
}
