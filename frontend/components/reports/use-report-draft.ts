"use client";
import * as React from "react";

type Draft<T> = { value: T; revision: number; dirty: boolean; version: number };

/** Keep the base revision of the text being edited, rather than the newest polled revision. */
export function useReportDraft<T>(
  initial: T,
  revision: number,
  cacheKey: string,
  save: (value: T, revision: number) => Promise<number>,
  valid: (value: T) => boolean,
  onPending: (pending: boolean) => void,
) {
  const [draft, setDraft] = React.useState<Draft<T>>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached && cached.value && Number.isInteger(cached.revision))
        return {
          value: cached.value,
          revision: cached.revision,
          dirty: true,
          version: 0,
        };
    } catch {
      /* Browser storage is optional. */
    }
    return { value: initial, revision, dirty: false, version: 0 };
  });
  const [status, setStatus] = React.useState(
    draft.dirty ? "Recovered unsaved browser draft" : "Saved",
  );
  const inFlight = React.useRef(false);
  const saveRef = React.useRef(save);
  React.useEffect(() => {
    saveRef.current = save;
  }, [save]);
  React.useEffect(() => {
    void Promise.resolve().then(() =>
      setDraft((previous) =>
        previous.dirty ? previous : { ...previous, value: initial, revision },
      ),
    );
  }, [initial, revision]);
  React.useEffect(() => {
    onPending(draft.dirty);
    return () => onPending(false);
  }, [draft.dirty, onPending]);
  React.useEffect(() => {
    try {
      if (draft.dirty)
        localStorage.setItem(
          cacheKey,
          JSON.stringify({ value: draft.value, revision: draft.revision }),
        );
      else localStorage.removeItem(cacheKey);
    } catch {
      /* Server persistence still works without browser storage. */
    }
  }, [draft, cacheKey]);
  const saveNow = React.useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setStatus("Saving…");
    try {
      const nextRevision = await saveRef.current(draft.value, draft.revision);
      setDraft((previous) => ({
        ...previous,
        revision: nextRevision,
        dirty: previous.version !== draft.version,
      }));
      setStatus("Saved");
    } catch (error) {
      setStatus(
        `Save failed: ${(error as Error).message}. Browser draft retained.`,
      );
    } finally {
      inFlight.current = false;
    }
  }, [draft]);
  React.useEffect(() => {
    if (!draft.dirty || !valid(draft.value)) return;
    const timer = setTimeout(() => void saveNow(), 1500);
    return () => clearTimeout(timer);
  }, [draft, saveNow, valid]);
  const setValue: React.Dispatch<React.SetStateAction<T>> = (update) => {
    setDraft((previous) => ({
      ...previous,
      value:
        typeof update === "function"
          ? (update as (p: T) => T)(previous.value)
          : update,
      dirty: true,
      version: previous.version + 1,
    }));
    setStatus("Unsaved changes");
  };
  return { value: draft.value, setValue, dirty: draft.dirty, status, saveNow };
}
