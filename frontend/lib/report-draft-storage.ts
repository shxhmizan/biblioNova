const PREFIX = "biblionova-report-draft:";

export function hasUnsavedReportDrafts(): boolean {
  try {
    return Object.keys(localStorage).some((key) => key.startsWith(PREFIX));
  } catch {
    return false;
  }
}

/** Account changes must not leave private recovery text for the next signed-in user. */
export function clearReportDraftCache(projectId?: string): void {
  const prefix = projectId ? `${PREFIX}${projectId}:` : PREFIX;
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(prefix)) localStorage.removeItem(key);
  } catch {
    /* Restricted browser storage must not prevent sign-out. */
  }
}
