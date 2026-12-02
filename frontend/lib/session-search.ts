import type { SessionListItem } from "./types";

export type SessionFilter = "all" | "completed" | "active" | "drafts" | "attention";
export type SessionSort = "newest" | "oldest" | "name";

export function sessionHref(session: Pick<SessionListItem, "id" | "status">): string {
  if (["uploaded", "awaiting_selection"].includes(session.status)) return `/analyze/${session.id}/edit`;
  return session.status === "completed" ? `/analyze/${session.id}` : `/analyze/${session.id}/progress`;
}

export function matchesSessionFilter(session: SessionListItem, filter: SessionFilter) {
  if (filter === "all") return true;
  if (filter === "completed") return session.status === "completed";
  if (filter === "active") return ["running", "searching"].includes(session.status);
  if (filter === "drafts") return ["uploaded", "awaiting_selection"].includes(session.status);
  return ["failed", "needs_clarification"].includes(session.status);
}

export function findSessions(sessions: SessionListItem[], query: string, filter: SessionFilter, sort: SessionSort) {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return sessions.filter((session) => {
    const text = [session.name, session.filename, session.goal, session.id, session.status.replaceAll("_", " "), ["uploaded", "awaiting_selection"].includes(session.status) ? "draft" : ""].join(" ").toLowerCase();
    return matchesSessionFilter(session, filter) && tokens.every((token) => text.includes(token));
  }).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) :
    (sort === "oldest" ? 1 : -1) * (Date.parse(a.created_at) - Date.parse(b.created_at)));
}
