import { API_BASE_URL } from "@/lib/api";
import { authHeaders } from "@/lib/supabase";

export type Brief = Record<string, string>;
export type Passage = {
  id: string;
  paper_id: string;
  page_index: number | null;
  section: string | null;
  text: string;
  document_hash: string;
};
export type Citation = { paper_id: string; passage_id: string; quote: string };
export type Paragraph = {
  text: string;
  kind:
    | "author_statement"
    | "interpretation"
    | "user_decision"
    | "proposed_work"
    | "analysis_result";
  citations: Citation[];
};
export type Content = { paragraphs: Paragraph[]; missing_evidence: string[] };
export type Finding = {
  severity: string;
  code: string;
  message: string;
  section?: string;
  paragraph?: number;
};
export type Outline = {
  id: string;
  chapter: string;
  title: string;
  guidance: string;
  depends_on?: string[];
};
export type Paper = {
  id: string;
  metadata: Record<string, unknown>;
  provenance: Record<string, unknown>;
  decision: string;
  reason: string;
  evidence_level: string;
  extraction_status: string;
  extraction_error?: string;
  document_id?: string;
  notes: { notes?: { statement: string }[]; uncertainties?: string[] };
};
export type Project = {
  id: string;
  analysis_id: string;
  revision: number;
  updated_at: string;
  budget: { limit_usd: number | null; spent_usd: number; reserved_usd: number };
  state: {
    mode?: "autonomous" | "guided";
    approved_evidence?: { papers: Paper[]; passages: Passage[] };
    template_source?: {
      status: string;
      file_id: string;
      error?: string;
      headings?: { text: string; page_index: number }[];
    };
    coverage_warning?: string;
    ai_generated_draft?: boolean;
    user_review?: { reviewed_revision: number };
    decisions?: { category: string; value: unknown; reason: string }[];
    methodology?: {
      recommended_method: string;
      rationale: string;
      alternatives: string[];
      steps: string[];
      data_collection: string;
      analysis: string;
      evaluation: string;
      limitations: string[];
    };
    diagrams?: {
      title: string;
      nodes: string[];
      caption: string;
      section_id: string;
      image_file_id?: string;
      image_model?: string;
    }[];
    chapter_titles?: Record<string, string>;
    section_findings?: Record<string, string[]>;
    stage: string;
    analysis_name: string;
    brief: Brief;
    outline: Outline[];
    approvals: Record<string, unknown>;
    sections: Record<string, { content: Content; needs_review: boolean; review_status?: string; run_id?: string; origin?: string }>;
    recommendations: {
      paper_id: string;
      relevance: string;
      role: string;
      section: string;
      uncertainty: string;
    }[];
    findings: Finding[];
    advisory_findings?: string[];
  };
};
export type Job = {
  id: string;
  kind: string;
  status: string;
  progress: string;
  error?: string;
  base_revision: number;
  attempts: number;
  usage: Record<string, unknown>;
  result: {
    suggestion?: Content & {
      notes?: { statement: string }[];
      uncertainties?: string[];
    };
    file_id?: string;
    format?: "pdf" | "docx";
    revision?: number;
    decision?: string;
    findings?: Finding[];
    context?: { section?: string; passages?: Passage[] };
    fields?: string;
    count?: number;
    errors?: { source: string; error: string }[];
  };
};
export type AnalysisChoice = {
  id: string;
  name: string;
  recommendations: { topic: string; rationale: string }[];
};
export type ProjectSummary = {
  id: string;
  title: string;
  stage: string;
  revision: number;
  updated_at: string;
};

export async function reportRequest<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(`${API_BASE_URL}/report-projects${path}`, {
    method,
    headers: {
      ...(form ? {} : { "Content-Type": "application/json" }),
      ...(await authHeaders()),
    },
    ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
  });
  if (!response.ok) {
    const data = await response
      .json()
      .catch(() => ({ detail: response.statusText }));
    const detail = data.detail;
    throw new Error(
      typeof detail === "string"
        ? detail
        : detail?.message || JSON.stringify(detail),
    );
  }
  return response.json();
}

export async function reportFileBlob(projectId: string, fileId: string) {
  const response = await fetch(
    `${API_BASE_URL}/report-projects/${projectId}/files/${fileId}`,
    { headers: await authHeaders() },
  );
  if (!response.ok) throw new Error("The saved image could not be loaded.");
  return response.blob();
}

export async function downloadReport(projectId: string, fileId: string) {
  const response = await fetch(
    `${API_BASE_URL}/report-projects/${projectId}/files/${fileId}`,
    { headers: await authHeaders() },
  );
  if (!response.ok)
    throw new Error("Download failed. Sign in again or regenerate the export.");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download =
    response.headers
      .get("content-disposition")
      ?.match(/filename="([^"]+)"/)?.[1] || "report";
  a.click();
  URL.revokeObjectURL(url);
}

export type Conversation = {
  run: {
    id: string;
    status: string;
    revision: number;
    steps: number;
    active_job_id?: string | null;
    created_at?: string;
    updated_at?: string;
    first_section_at?: string;
    workflow_version?: string;
    graph?: { plan_revision: number; stage: string; tasks: Record<string, number>; blocked: { task: string; section: string; message: string }[]; peak_dispatched: number } | null;
    completed_sections?: number;
    planned_sections?: number;
    file_id?: string;
    export_revision?: number;
  } | null;
  messages: {
    id: string;
    sequence: number;
    role: string;
    text: string;
    run_id: string;
  }[];
  next_after: number;
  question: {
    id: string;
    run_id: string;
    revision: number;
    text: string;
    reason: string;
    optional: boolean;
    suggestions: string[];
  } | null;
};

export async function streamReport(
  projectId: string,
  signal: AbortSignal,
  onUpdate: (items: import("./report-stream").ReportPreview[]) => void,
) {
  const { readReportStream } = await import("./report-stream");
  const response = await fetch(`${API_BASE_URL}/report-projects/${projectId}/stream`, {
    headers: await authHeaders(), signal, cache: "no-store",
  });
  await readReportStream(response, onUpdate);
}
