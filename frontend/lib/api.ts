/**
 * Every API interaction is isolated here, per the build methodology: the UI
 * was built first against `lib/mock/*` fixtures, then wired to the real
 * FastAPI backend as the final step of Phase 4. Both implementations satisfy
 * the same `Api` interface, selected by NEXT_PUBLIC_API_MODE, so no page or
 * component needs to know or care which one is active.
 *
 * Demo mode (NEXT_PUBLIC_API_MODE=mock, no backend required) is kept
 * deliberately rather than deleted — useful for offline demos / a thesis
 * defense without a live server running.
 */
import type {
  AcquisitionCandidate,
  AcquisitionSearchParams,
  AcquisitionSearchResult,
  AgentEvent,
  AnalysisResult,
  ChatMessage,
  CorpusStats,
  GoalSuggestionResponse,
  ReportDraft,
  SessionDetail,
  SessionDraft,
  SessionListItem,
  SessionSummary,
} from "@/lib/types";
import {
  MOCK_SESSION_DETAIL,
  MOCK_ANALYSIS_RESULTS,
  MOCK_PROGRESS_TIMELINE,
  MOCK_TIMELINE_TOTAL_MS,
  MOCK_SESSIONS_LIST,
  MOCK_CHAT_PAIRS,
  MOCK_ROUTING_DECISION,
  MOCK_SEARCH_CANDIDATES,
} from "@/lib/mock";
import { authHeaders } from "@/lib/supabase";

export const API_MODE: "mock" | "real" =
  (process.env.NEXT_PUBLIC_API_MODE as "mock" | "real" | undefined) ?? "real";

const configuredApiBase = process.env.NEXT_PUBLIC_API_BASE_URL;
// A browser opened through the LAN URL (shown by `next dev`) must not call its
// *own* localhost. Keep an explicit non-local deployment URL intact, but use
// the current host for normal local development.
export const API_BASE_URL =
  typeof window !== "undefined" &&
  window.location.hostname !== "localhost" &&
  window.location.hostname !== "127.0.0.1" &&
  (!configuredApiBase || /localhost|127\.0\.0\.1/.test(configuredApiBase))
    ? `${window.location.protocol}//${window.location.hostname}:8000`
    : (configuredApiBase ?? "http://localhost:8000");

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Api {
  saveSession(id: string): Promise<SessionDetail>;
  getSessionDraft(id: string): Promise<SessionDraft>;
  saveSessionDraft(id: string, draft: Pick<SessionDraft, "name" | "filename" | "goal" | "raw_bib" | "updated_at">): Promise<SessionDraft>;
  suggestGoals(rawBib: string): Promise<GoalSuggestionResponse>;
  uploadSession(file: File, goal: string): Promise<SessionSummary>;
  searchPapers(params: AcquisitionSearchParams): Promise<AcquisitionSearchResult>;
  confirmSearch(
    id: string,
    goal: string,
    selected: AcquisitionCandidate[],
    additionalBibtex?: string
  ): Promise<SessionSummary>;
  previewSearch(id: string, selected: AcquisitionCandidate[], additionalBibtex: string): Promise<CorpusStats>;
  triggerAnalysis(id: string): Promise<{ id: string; status: string }>;
  getSession(id: string): Promise<SessionDetail>;
  getSessionEvents(id: string): Promise<AgentEvent[]>;
  getSessionResults(id: string): Promise<AnalysisResult[]>;
  listSessions(): Promise<SessionListItem[]>;
  renameSession(id: string, name: string): Promise<SessionDetail>;
  deleteSession(id: string): Promise<void>;
  sendChatMessage(id: string, question: string): Promise<{ question: string; answer: string }>;
  getChatHistory(id: string): Promise<ChatMessage[]>;
  getReportUrl(id: string): string | null;
  prepareReport(id: string): Promise<ReportDraft>;
  getReportDraft(id: string): Promise<ReportDraft>;
  saveReportDraft(id: string, draft: ReportDraft): Promise<ReportDraft>;
  exportReport(id: string, revision: number): Promise<{ revision: number; page_count: number; url: string }>;
}

// ---------------------------------------------------------------------------
// Real implementation — talks to the FastAPI backend.
// ---------------------------------------------------------------------------

export async function fetchApi(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (!(init?.body instanceof FormData)) headers.set("Content-Type", "application/json");
  for (const [key, value] of Object.entries(await authHeaders())) headers.set(key, value);
  return fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetchApi(path, init);
  if (!response.ok) {
    const detail = await response.json().catch(() => ({ detail: response.statusText }));
    throw new ApiError(response.status, detail.detail ?? response.statusText);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

export async function downloadAnalysisOverview(id: string): Promise<void> {
  if (API_MODE === "mock") throw new Error("PDF downloads require a saved analysis in live mode.");
  const response = await fetchApi(`/sessions/${encodeURIComponent(id)}/overview.pdf`);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(response.status, error.detail ?? "Could not download the overview PDF. Try again.");
  }
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${id}-overview.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const realApi: Api = {
  saveSession(id) { return request<SessionDetail>(`/sessions/${id}/save`, { method: "POST" }); },
  async getSessionDraft(id) { return request<SessionDraft>(`/sessions/${id}/draft`); },
  async saveSessionDraft(id, draft) { return request<SessionDraft>(`/sessions/${id}/draft`, { method: "PATCH", body: JSON.stringify(draft) }); },
  async suggestGoals(rawBib) {
    return request<GoalSuggestionResponse>("/goals/suggest", { method: "POST", body: JSON.stringify({ raw_bib: rawBib }) });
  },
  async uploadSession(file, goal) {
    const form = new FormData();
    form.append("file", file);
    form.append("goal", goal);
    return request<SessionSummary>("/sessions", { method: "POST", body: form });
  },
  async searchPapers(params) {
    return request<AcquisitionSearchResult>("/sessions/search", {
      method: "POST",
      body: JSON.stringify(params),
    });
  },
  async previewSearch(id, selected, additionalBibtex) {
    return request<CorpusStats>(`/sessions/${id}/preview-search`, {
      method: "POST",
      body: JSON.stringify({ goal: "Preview combined corpus", selected: selected.map((c) => ({ bibtex_entry: c.bibtex_entry })), additional_bibtex: additionalBibtex }),
    });
  },
  async confirmSearch(id, goal, selected, additionalBibtex = "") {
    return request<SessionSummary>(`/sessions/${id}/confirm-search`, {
      method: "POST",
      body: JSON.stringify({
        goal,
        selected: selected.map((c) => ({ bibtex_entry: c.bibtex_entry })),
        additional_bibtex: additionalBibtex,
      }),
    });
  },
  async triggerAnalysis(id) {
    return request(`/sessions/${id}/analyze`, { method: "POST" });
  },
  async getSession(id) {
    return request<SessionDetail>(`/sessions/${id}`);
  },
  async getSessionEvents(id) {
    return request<AgentEvent[]>(`/sessions/${id}/events`);
  },
  async getSessionResults(id) {
    return request<AnalysisResult[]>(`/sessions/${id}/results`);
  },
  async listSessions() {
    return request<SessionListItem[]>("/sessions");
  },
  async renameSession(id, name) {
    return request<SessionDetail>(`/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
  },
  async deleteSession(id) {
    await request(`/sessions/${id}`, { method: "DELETE" });
  },
  async sendChatMessage(id, question) {
    return request(`/sessions/${id}/chat`, {
      method: "POST",
      body: JSON.stringify({ question }),
    });
  },
  async getChatHistory(id) {
    return request<ChatMessage[]>(`/sessions/${id}/chat`);
  },
  getReportUrl(id) {
    return `${API_BASE_URL}/sessions/${id}/report`;
  },
  prepareReport(id) { return request<ReportDraft>(`/sessions/${id}/report/draft`, { method: "POST" }); },
  getReportDraft(id) { return request<ReportDraft>(`/sessions/${id}/report/draft`); },
  saveReportDraft(id, draft) { return request<ReportDraft>(`/sessions/${id}/report/draft`, { method: "PUT", body: JSON.stringify({ title: draft.title, author: draft.author, content: draft.content, included_sections: draft.included_sections, revision: draft.revision }) }); },
  exportReport(id, revision) { return request(`/sessions/${id}/report/export?revision=${revision}`, { method: "POST" }); },
};

// ---------------------------------------------------------------------------
// Mock implementation — in-memory, deterministic, no network.
// ---------------------------------------------------------------------------

// Default to "already complete" (Infinity elapsed) so navigating straight to
// a results page (e.g. from the Sessions list) works without a progress run.
// Reset to "just started" by triggerAnalysis(), so the flow that follows
// upload -> analyze -> progress sees a live replay of the scripted timeline.
let mockAnalysisStartedAt = -Infinity;
let mockReport: ReportDraft | null = null;
let mockDraft: SessionDraft | null = null;
let mockSubmittedGoal: string = MOCK_SESSION_DETAIL.goal;
let mockSessionName: string = MOCK_SESSION_DETAIL.name;
let mockAcquisitionMode: "upload" | "agentic_search" = "upload";
let mockSearchQuery: string | null = null;
let mockSourcesUsed: string[] | null = null;
let mockResultsRetrieved: number | null = null;
let mockResultsSelected: number | null = null;
const mockChatHistory: ChatMessage[] = [];

const MOCK_MIN_RESULTS = 5;

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "search";
}

function mockElapsedMs(): number {
  return Date.now() - mockAnalysisStartedAt;
}

function mockStatus(): SessionDetail["status"] {
  const elapsed = mockElapsedMs();
  if (elapsed < 0) return "uploaded";
  if (elapsed < MOCK_TIMELINE_TOTAL_MS) return "running";
  return "completed";
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const mockApi: Api = {
  async saveSession() { throw new ApiError(400, "Saving sessions requires the real backend."); },
  async getSessionDraft(id) {
    if (!mockDraft || mockDraft.id !== id) throw new ApiError(404, "Draft not found in this demo.");
    if (mockDraft.status !== "uploaded") throw new ApiError(409, "Only draft sessions can be edited.");
    return { ...mockDraft };
  },
  async saveSessionDraft(id, draft) {
    if (!mockDraft || mockDraft.id !== id) throw new ApiError(404, "Draft not found in this demo.");
    if (draft.updated_at !== mockDraft.updated_at) throw new ApiError(409, "This draft changed. Reload before saving again.");
    mockDraft = { ...mockDraft, ...draft, updated_at: new Date(Math.max(Date.now(), Date.parse(mockDraft.updated_at) + 1)).toISOString() };
    mockSubmittedGoal = draft.goal;
    mockSessionName = draft.name;
    return { ...mockDraft };
  },
  async suggestGoals() {
    throw new ApiError(400, "AI goal suggestions require the real backend. You can still write your own goal.");
  },
  async uploadSession(file, goal) {
    await delay(400);
    mockAnalysisStartedAt = -Infinity;
    mockSubmittedGoal = goal || MOCK_SESSION_DETAIL.goal;
    mockAcquisitionMode = "upload";
    mockSearchQuery = null;
    mockSourcesUsed = null;
    mockResultsRetrieved = null;
    mockResultsSelected = null;
    mockSessionName = file.name.replace(/\.bib$/i, "");
    mockDraft = {
      id: MOCK_SESSION_DETAIL.id, name: mockSessionName, filename: file.name,
      goal, raw_bib: await file.text(), status: "uploaded",
      corpus_stats: MOCK_SESSION_DETAIL.corpus_stats, updated_at: new Date().toISOString(),
    };
    return {
      id: MOCK_SESSION_DETAIL.id,
      name: mockSessionName,
      filename: file.name,
      goal: mockSubmittedGoal,
      status: "uploaded",
      corpus_stats: MOCK_SESSION_DETAIL.corpus_stats,
      created_at: new Date().toISOString(),
    };
  },
  async searchPapers(params) {
    await delay(1400);
    const pool = MOCK_SEARCH_CANDIDATES.filter(
      (c) =>
        (!params.year_from || (c.year ?? 0) >= params.year_from) &&
        (!params.year_to || (c.year ?? 9999) <= params.year_to)
    );
    // Short/narrow queries demonstrate the clarification path in the demo.
    const tooNarrow = params.query.trim().length < 8;
    const candidates = (tooNarrow ? pool.slice(0, 2) : pool).slice(0, params.max_results ?? 100);
    const sourcesUsed = Array.from(new Set(candidates.map((c) => c.source)));
    const status = candidates.length < MOCK_MIN_RESULTS ? "needs_clarification" : "awaiting_selection";

    mockSearchQuery = params.query;
    mockSourcesUsed = sourcesUsed;
    mockResultsRetrieved = candidates.length;

    return {
      id: `search-${Date.now()}`,
      status,
      message:
        status === "needs_clarification"
          ? `Only found ${candidates.length} matching paper(s) across ${sourcesUsed.join(", ") || "no sources"}. Try a broader or differently-worded research area.`
          : null,
      sources_used: sourcesUsed,
      results_retrieved: candidates.length,
      candidates,
    };
  },
  async previewSearch() {
    throw new ApiError(400, "Combined corpus validation requires the real backend. Switch out of mock mode to validate imported BibTeX.");
  },
  async confirmSearch(_id, goal, selected, additionalBibtex = "") {
    if (additionalBibtex.trim()) throw new ApiError(400, "Combining uploaded BibTeX requires the real backend.");
    await delay(500);
    mockAnalysisStartedAt = -Infinity;
    mockSubmittedGoal = goal;
    mockAcquisitionMode = "agentic_search";
    mockResultsSelected = selected.length;
    mockSessionName = mockSearchQuery ?? MOCK_SESSION_DETAIL.name;
    return {
      id: MOCK_SESSION_DETAIL.id,
      name: mockSessionName,
      filename: `${slugify(mockSessionName)}.bib`,
      goal: mockSubmittedGoal,
      status: "uploaded",
      corpus_stats: MOCK_SESSION_DETAIL.corpus_stats,
      created_at: new Date().toISOString(),
    };
  },
  async triggerAnalysis(id) {
    mockAnalysisStartedAt = Date.now();
    if (mockDraft?.id === id) mockDraft.status = "running";
    return { id, status: "running" };
  },
  async getSession(id) {
    const status = mockStatus();
    const elapsed = mockElapsedMs();
    const coordinatorDone = elapsed >= 1100;
    return {
      ...MOCK_SESSION_DETAIL,
      id,
      name: mockSessionName,
      goal: mockSubmittedGoal,
      status,
      acquisition_mode: mockAcquisitionMode,
      search_query: mockSearchQuery,
      sources_used: mockSourcesUsed,
      results_retrieved: mockResultsRetrieved,
      results_selected: mockResultsSelected,
      routing_decision: coordinatorDone ? MOCK_ROUTING_DECISION : null,
      executive_summary: status === "completed" ? MOCK_SESSION_DETAIL.executive_summary : null,
    };
  },
  async getSessionEvents() {
    const elapsed = mockElapsedMs();
    return MOCK_PROGRESS_TIMELINE.filter((step) => step.event && step.atMs <= elapsed).map(
      (step) => ({
        ...step.event!,
        created_at: new Date(mockAnalysisStartedAt + step.atMs).toISOString(),
      })
    );
  },
  async getSessionResults() {
    return mockStatus() === "completed" ? MOCK_ANALYSIS_RESULTS : [];
  },
  async listSessions() {
    await delay(150);
    const items: SessionListItem[] = MOCK_SESSIONS_LIST.map((s) => ({
      id: s.id,
      name: s.name,
      filename: s.filename,
      goal: s.goal,
      status: s.status,
      routing_decision: {
        activated: s.activated,
        skipped: [],
        justification: "",
        clarification_needed: false,
        clarification_message: null,
      },
      created_at: s.created_at,
    }));
    if (!mockDraft) return items;
    return [{ id: mockDraft.id, name: mockDraft.name, filename: mockDraft.filename,
      goal: mockDraft.goal, status: mockDraft.status === "uploaded" ? "uploaded" : mockStatus(),
      routing_decision: null, created_at: mockDraft.updated_at },
      ...items.filter(s => s.id !== mockDraft!.id)];
  },
  async renameSession(id, name) {
    mockSessionName = name;
    return { ...MOCK_SESSION_DETAIL, id, name, goal: mockSubmittedGoal };
  },
  async deleteSession() {
    await delay(200);
  },
  async sendChatMessage(_id, question) {
    await delay(500);
    const match = MOCK_CHAT_PAIRS.find(
      (pair) => pair.question.toLowerCase() === question.toLowerCase()
    );
    const answer =
      match?.answer ??
      "Grounded only in this session's stored analysis, I don't have a direct answer for that — try asking about the gaps, recommendations, trends, or activated specialists.";
    mockChatHistory.push({ role: "user", content: question, created_at: new Date().toISOString() });
    mockChatHistory.push({ role: "assistant", content: answer, created_at: new Date().toISOString() });
    return { question, answer };
  },
  async getChatHistory() {
    return mockChatHistory;
  },
  getReportUrl() {
    return null; // PDF generation requires the live backend.
  },
  async prepareReport(id) {
    if (!mockReport) mockReport = { id: "mock-report", session_id: id, title: `${mockSessionName} research report`, author: "", content: { overview: `Research objective: ${mockSubmittedGoal}`, methods: "Deterministic demo draft.", findings: MOCK_SESSION_DETAIL.executive_summary ?? "", limitations: "Metadata-only analysis has limitations." }, included_sections: ["overview", "methods", "findings", "limitations"], available_sections: ["overview", "methods", "findings", "limitations"], revision: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    return mockReport;
  },
  async getReportDraft() { if (!mockReport) throw new ApiError(404, "Report draft not prepared"); return mockReport; },
  async saveReportDraft(_id, draft) { mockReport = { ...draft, revision: draft.revision + 1, updated_at: new Date().toISOString() }; return mockReport; },
  async exportReport(_id, revision) { return { revision, page_count: 1, url: "#mock-report" }; },
};

export const api: Api = API_MODE === "mock" ? mockApi : realApi;
