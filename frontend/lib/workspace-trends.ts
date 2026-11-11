import type { SessionListItem } from "./types";

/** Workspace activity, not a claim about popularity across the literature. */
export function workspaceTrends(sessions: SessionListItem[]) {
  const groups = new Map<string, { name: string; count: number; latest: string }>();
  for (const session of sessions) {
    const name = session.name.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const key = name.toLowerCase();
    const group = groups.get(key) ?? { name, count: 0, latest: session.created_at };
    group.count++;
    if (session.created_at > group.latest) { group.latest = session.created_at; group.name = name; }
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest)).slice(0, 5);
}
