"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Compass, Loader2, Upload } from "lucide-react";
import { WorkspaceMenu } from "@/components/layout/workspace-menu";
import { UploadDropzone } from "@/components/upload-dropzone";
import { GoalInput } from "@/components/goal-input";
import { PaperSearchForm } from "@/components/paper-search-form";
import { PaperReviewList } from "@/components/paper-review-list";
import { AcquisitionProgress } from "@/components/acquisition-progress";
import { BibtexPreview } from "@/components/bibtex-preview";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { api, ApiError } from "@/lib/api";
import { resultLimitError, yearRangeError } from "@/lib/paper-search-options";
import { morphTransition } from "@/lib/morph-transition";
import type { AcquisitionCandidate, CorpusStats } from "@/lib/types";

const MIN_QUERY_LENGTH = 3;

type Mode = "upload" | "search";
type SearchPhase = "idle" | "searching" | "reviewing" | "clarification";

export default function NewAnalysisPage() {
  const router = useRouter();
  const [mode, setMode] = React.useState<Mode>("upload");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Upload mode
  const [file, setFile] = React.useState<File | null>(null);
  const [goal, setGoal] = React.useState("");

  // Search mode
  const [query, setQuery] = React.useState("");
  const [yearFrom, setYearFrom] = React.useState("");
  const [yearTo, setYearTo] = React.useState("");
  const [maxResults, setMaxResults] = React.useState(100);
  const [searchPhase, setSearchPhase] = React.useState<SearchPhase>("idle");
  const [searchSessionId, setSearchSessionId] = React.useState<string | null>(null);
  const [candidates, setCandidates] = React.useState<AcquisitionCandidate[]>([]);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [clarificationMessage, setClarificationMessage] = React.useState<string | null>(null);
  const [searchGoal, setSearchGoal] = React.useState("");
  const [additionalFile, setAdditionalFile] = React.useState<File | null>(null);
  const [additionalBibtex, setAdditionalBibtex] = React.useState("");
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [readingFile, setReadingFile] = React.useState(false);
  const fileReadVersion = React.useRef(0);
  const [validating, setValidating] = React.useState(false);
  const [validation, setValidation] = React.useState<{ corpus: string; stats: CorpusStats } | null>(null);

  const canSubmitUpload = file !== null && goal.trim().length > 0 && !submitting;
  const canSearch = query.trim().length >= MIN_QUERY_LENGTH && query.trim().length <= 500 && !yearRangeError(yearFrom, yearTo) && !resultLimitError(maxResults) && searchPhase !== "searching";
  const selectedCandidates = React.useMemo(() => candidates.filter((c) => selected.has(c.bibtex_key)), [candidates, selected]);
  const combinedCorpus = React.useMemo(() => [...selectedCandidates.map((c) => c.bibtex_entry), additionalBibtex].join("\n\n"), [selectedCandidates, additionalBibtex]);
  const currentValidation = validation?.corpus === combinedCorpus ? validation.stats : null;
  const canRunSearchAnalysis =
    searchSessionId !== null &&
    selectedCandidates.length > 0 &&
    searchGoal.trim().length > 0 &&
    !submitting && !readingFile && !fileError &&
    (!additionalFile || currentValidation !== null);

  async function changeAdditionalFile(picked: File | null) {
    const version = ++fileReadVersion.current;
    setAdditionalFile(picked);
    setAdditionalBibtex("");
    setFileError(null);
    setValidation(null);
    setReadingFile(Boolean(picked));
    if (!picked) return;
    try {
      if (picked.size > 10_000_000) throw new Error("Choose a BibTeX file smaller than 10 MB.");
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await picked.arrayBuffer());
      if (!content.trim()) throw new Error("The BibTeX file is empty.");
      if (version === fileReadVersion.current) setAdditionalBibtex(content);
    } catch (err) {
      if (version === fileReadVersion.current) setFileError(err instanceof TypeError ? "File must contain valid UTF-8 text." : err instanceof Error ? err.message : "Could not read this file.");
    } finally {
      if (version === fileReadVersion.current) setReadingFile(false);
    }
  }

  async function validateCombinedCorpus() {
    if (!searchSessionId || !selectedCandidates.length) return;
    setValidating(true);
    setError(null);
    try {
      const stats = await api.previewSearch(searchSessionId, selectedCandidates, additionalBibtex);
      setValidation({ corpus: combinedCorpus, stats });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not validate the combined corpus.");
    } finally {
      setValidating(false);
    }
  }

  async function handleUploadSubmit() {
    if (!file || !canSubmitUpload) return;
    setSubmitting(true);
    setError(null);
    try {
      const session = await api.uploadSession(file, goal.trim());
      await api.triggerAnalysis(session.id);
      router.push(`/analyze/${session.id}/progress`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setSubmitting(false);
    }
  }

  async function handleSearch() {
    if (!canSearch) return;
    morphTransition(() => { setSearchPhase("searching"); setError(null); });
    try {
      const result = await api.searchPapers({
        query: query.trim(),
        year_from: yearFrom ? Number(yearFrom) : undefined,
        year_to: yearTo ? Number(yearTo) : undefined,
        max_results: maxResults,
      });
      morphTransition(() => {
        setSearchSessionId(result.id);
        setCandidates(result.candidates);
        if (result.status === "needs_clarification") {
          setClarificationMessage(result.message);
          setSearchPhase("clarification");
        } else {
          setSelected(new Set(result.candidates.map((c) => c.bibtex_key)));
          setSearchPhase("reviewing");
        }
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Search failed. Please try again.");
      setSearchPhase("idle");
    }
  }

  function toggleSelected(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function selectAll() {
    setSelected(new Set(candidates.map((c) => c.bibtex_key)));
  }

  function selectNone() {
    setSelected(new Set());
  }

  function tryDifferentSearch() {
    morphTransition(() => { setSearchPhase("idle"); setClarificationMessage(null); });
  }

  async function handleRunSearchAnalysis() {
    if (!searchSessionId || !canRunSearchAnalysis) return;
    setSubmitting(true);
    setError(null);
    try {
      const session = await api.confirmSearch(
        searchSessionId,
        searchGoal.trim(),
        selectedCandidates,
        additionalBibtex
      );
      await api.triggerAnalysis(session.id);
      router.push(`/analyze/${session.id}/progress`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-[calc(100svh-3.5rem)] min-h-0 flex-col overflow-hidden bg-background md:h-svh">
      <WorkspaceMenu onDiscover={() => morphTransition(() => { setMode("search"); setSearchPhase("idle"); setError(null); })} onChooseTopic={(topic) => morphTransition(() => { setQuery(topic); setMode("search"); setSearchPhase("idle"); setError(null); })} />

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label="Research brief setup">
      <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col px-5 py-8 md:px-10 md:py-12 [&>*]:shrink-0">
        <div className="morph-question mb-8 text-center">
          <div aria-hidden="true" className="mx-auto mb-5 flex size-10 items-center justify-center text-foreground">
            {mode === "upload" ? <Upload className="size-7" strokeWidth={1.5} /> : <Compass className="size-7" strokeWidth={1.5} />}
          </div>
          <h1 className="text-2xl font-medium leading-relaxed tracking-tight">{mode === "upload" ? "Which papers would you like to upload?" : "What would you like to research?"}</h1>
        </div>
        {error && (
          <Alert variant="destructive" className="mb-5">
            <AlertTitle>Couldn&apos;t start analysis</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Tabs
          value={mode}
          onValueChange={(v) => {
            morphTransition(() => {
              setMode(v as Mode);
              setError(null);
            });
          }}
          className="mb-5 items-center"
        >
          <TabsList>
            <TabsTrigger value="upload">Upload BibTeX</TabsTrigger>
            <TabsTrigger value="search">Discover papers</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="morph-composer">
        {mode === "upload" && (
          <div key="upload" className="motion-panel grid gap-5">
            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
              <span className="mb-1 block text-[10px] font-semibold tracking-[0.14em] text-primary uppercase">Your literature corpus</span>
              {!file && <h2 className="mb-4 text-base font-semibold text-foreground">Bring your papers</h2>}
              <div className={file ? "mt-3" : undefined}>
                <UploadDropzone file={file} onFileChange={(picked) => morphTransition(() => setFile(picked))} compact />
              </div>
            </div>
            {file && <div className="motion-panel rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
              <span className="mb-1 block text-[10px] font-semibold tracking-[0.14em] text-primary uppercase">Research direction</span>
              <h2 className="mb-4 text-base font-semibold text-foreground">Research goal</h2>
              <GoalInput value={goal} onChange={setGoal} file={file} action={
                <Button onClick={handleUploadSubmit} disabled={!canSubmitUpload} className="ml-auto rounded-xl px-5">
                  {submitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />} Run Analysis
                </Button>
              } />
            </div>}
          </div>
        )}

        {mode === "search" && searchPhase === "idle" && (
          <div key={searchPhase} className="motion-panel w-full rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <span className="mb-1 block text-[10px] font-semibold tracking-[0.14em] text-primary uppercase">Discover a corpus</span>
            <h2 className="mb-4 text-base font-semibold text-foreground">Research area</h2>
            <PaperSearchForm
              query={query}
              onQueryChange={setQuery}
              yearFrom={yearFrom}
              onYearFromChange={setYearFrom}
              yearTo={yearTo}
              onYearToChange={setYearTo}
              maxResults={maxResults}
              onMaxResultsChange={setMaxResults}
              onSearch={handleSearch}
              canSearch={canSearch}
            />
          </div>
        )}

        {mode === "search" && searchPhase === "searching" && (
          <div key={searchPhase} className="motion-panel w-full rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <AcquisitionProgress query={query.trim()} limit={maxResults} />
          </div>
        )}

        {mode === "search" && searchPhase === "clarification" && (
          <div className="surface-raised w-full space-y-4 rounded-2xl p-5">
            <Alert variant="destructive">
              <AlertTitle>Not enough matching papers</AlertTitle>
              <AlertDescription>{clarificationMessage}</AlertDescription>
            </Alert>
          </div>
        )}

        {mode === "search" && searchPhase === "reviewing" && (
          <div key="reviewing" className="motion-panel space-y-8">
            <div>
              <h2 className="mb-3 text-sm font-medium text-foreground">
                {candidates.length} paper{candidates.length === 1 ? "" : "s"} found for &ldquo;
                {query.trim()}&rdquo;
              </h2>
              <p className="mb-4 text-xs text-muted-foreground">Requested up to {maxResults.toLocaleString()} papers. Results are deduplicated; matches and source availability determine the final count.</p>
              <PaperReviewList
                candidates={candidates}
                selected={selected}
                onToggle={toggleSelected}
                onSelectAll={selectAll}
                onSelectNone={selectNone}
              />
            </div>
            <section className="surface-raised space-y-4 rounded-2xl p-5" aria-label="Combine with your BibTeX">
              <div>
                <h2 className="text-base font-semibold">Combine with your own BibTeX (optional)</h2>
                <p className="mt-1 text-sm text-muted-foreground">Add a .bib file to the selected search papers. Your original file stays unchanged. Duplicate citation keys keep the search entry; different keys are not deduplicated by DOI.</p>
              </div>
              <UploadDropzone file={additionalFile} onFileChange={changeAdditionalFile} />
              {readingFile && <p role="status" className="text-sm text-muted-foreground">Reading BibTeX…</p>}
              {fileError && <p role="alert" className="text-sm text-destructive">{fileError}</p>}
              {additionalBibtex && <>
                <Button variant="outline" onClick={validateCombinedCorpus} disabled={validating || readingFile || selectedCandidates.length === 0}>
                  {validating && <Loader2 className="size-4 animate-spin" />} Validate combined corpus
                </Button>
                {currentValidation ? <div role="status" className="space-y-2 text-sm">
                  <p>{currentValidation.valid_count} valid records · {currentValidation.skipped_count} skipped. Analysis will use the valid records.</p>
                  {currentValidation.skipped.length > 0 && <details><summary className="cursor-pointer text-primary">Review skipped entries</summary><ul className="mt-2 list-disc space-y-1 pl-5">{currentValidation.skipped.map((entry, i) => <li key={i}>{entry.key || "Unknown key"}: {entry.reason}</li>)}</ul></details>}
                </div> : <p className="text-sm text-muted-foreground">Validate the combined corpus before running analysis. Changing the paper selection requires validation again.</p>}
              </>}
            </section>
            <BibtexPreview candidates={candidates} selected={selected} query={query.trim()} additionalBibtex={additionalBibtex} />
            {selectedCandidates.length > 0 && <div className="w-full">
              <h2 className="mb-3 text-sm font-medium text-foreground">Research goal</h2>
              <GoalInput value={searchGoal} onChange={setSearchGoal} bibtex={combinedCorpus} action={
                <Button onClick={handleRunSearchAnalysis} disabled={!canRunSearchAnalysis} className="ml-auto rounded-xl px-5">
                  {submitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />} Run Analysis
                </Button>
              } />
            </div>}
          </div>
        )}

        </div>
        {mode === "search" && searchPhase === "clarification" && <div className="mt-4 flex justify-end">
          <Button variant="outline" onClick={tryDifferentSearch}>Try another search</Button>
        </div>}

      </div>
      </div>
    </div>
  );
}
