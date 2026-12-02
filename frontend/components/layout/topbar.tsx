"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ChevronRight, Pencil, X } from "lucide-react";
import { StatusBadge, type SessionStatus } from "@/components/status-badge";
import { cn } from "@/lib/utils";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function Topbar({
  breadcrumb,
  sessionName,
  onSessionNameChange,
  status,
  right,
}: {
  breadcrumb: BreadcrumbItem[];
  sessionName?: string;
  onSessionNameChange?: (name: string) => void | Promise<void>;
  status?: SessionStatus;
  right?: React.ReactNode;
}) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(sessionName ?? "");
  const [syncedName, setSyncedName] = React.useState(sessionName);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");

  // Reset the draft when sessionName changes externally (e.g. a fresh session
  // loads) — adjusting state during render instead of an effect, per React's
  // guidance for deriving state from a changed prop.
  if (sessionName !== syncedName) {
    setSyncedName(sessionName);
    setDraft(sessionName ?? "");
  }

  async function commit() {
    if (saving) return;
    const trimmed = draft.trim();
    if (!trimmed) { setError("Enter a session name."); return; }
    setSaving(true); setError("");
    try {
      if (trimmed !== sessionName) await onSessionNameChange?.(trimmed);
      setDraft(trimmed); setEditing(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save the name. Try again."); }
    finally { setSaving(false); }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/90 bg-card/45 px-4 py-3 shadow-[inset_0_-1px_0_var(--surface-highlight)] backdrop-blur-xl md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <nav className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {breadcrumb.map((item, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <ChevronRight className="size-3.5 shrink-0" />}
              {item.href ? (
                <Link href={item.href} className="hover:text-foreground transition-colors">
                  {item.label}
                </Link>
              ) : (
                <span className={cn(!sessionName && "text-foreground font-medium")}>
                  {item.label}
                </span>
              )}
            </span>
          ))}
        </nav>

        {sessionName !== undefined && (
          <>
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            {editing ? (
              <form onSubmit={(e) => { e.preventDefault(); void commit(); }} className="flex flex-wrap items-center gap-1.5">
              <input
                autoFocus
                aria-label="Session name"
                maxLength={255}
                disabled={saving}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setDraft(sessionName ?? "");
                    setEditing(false);
                  }
                }}
                className="min-w-0 rounded border border-input bg-transparent px-1.5 py-0.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button type="submit" disabled={saving} aria-label="Save session name" className="rounded-md p-1.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"><Check className="size-4" /></button>
              <button type="button" disabled={saving} aria-label="Cancel renaming" onClick={() => { setDraft(sessionName ?? ""); setEditing(false); setError(""); }} className="rounded-md p-1.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"><X className="size-4" /></button>
              {saving && <span role="status" className="text-xs text-muted-foreground">Saving…</span>}
              {error && <p role="alert" className="w-full text-xs text-destructive">{error}</p>}
              </form>
            ) : (
              <button
                aria-label={onSessionNameChange ? `Edit session name: ${sessionName}` : undefined}
                title={onSessionNameChange ? "Edit session name" : undefined}
                onClick={() => { if (onSessionNameChange) { setDraft(sessionName ?? ""); setError(""); setEditing(true); } }}
                className="group flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground"
                disabled={!onSessionNameChange}
              >
                <span className="truncate">{sessionName}</span>
                {onSessionNameChange && (
                  <Pencil className="size-3.5 shrink-0 text-muted-foreground" />
                )}
              </button>
            )}
          </>
        )}

        {status && <StatusBadge status={status} className="shrink-0" />}
      </div>

      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  );
}
