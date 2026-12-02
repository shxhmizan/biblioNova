import type { TrendPeriod, TrendingFeed } from "./trending-papers";

export type TrendingRefresh = {
  refreshing: boolean;
  feed?: TrendingFeed;
  error?: string;
};

/** Subscribe only while the library is mounted; hidden tabs do not poll. */
export function startTrendingRefresh(period: TrendPeriod, update: (result: TrendingRefresh) => void) {
  let disposed = false;
  let pending = false;
  let lastAttempt = 0;
  let activeController: AbortController | undefined;

  async function refresh(force = false) {
    if (disposed || pending || (!force && document.visibilityState !== "visible")) return;
    // Focus and visibilitychange often fire together when returning to a tab.
    if (!force && Date.now() - lastAttempt < 60_000) return;
    pending = true;
    lastAttempt = Date.now();
    const controller = new AbortController();
    activeController = controller;
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    update({ refreshing: true });
    try {
      const response = await fetch(`/api/trending?period=${period}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not load papers.");
      if (!disposed) update({ refreshing: false, feed: body as TrendingFeed });
    } catch (error) {
      if (!disposed) update({ refreshing: false, error: error instanceof Error ? error.message : "Could not refresh papers." });
    } finally {
      window.clearTimeout(timeout);
      pending = false;
    }
  }

  const onReturn = () => { void refresh(); };
  const interval = window.setInterval(onReturn, 30 * 60_000);
  window.addEventListener("focus", onReturn);
  document.addEventListener("visibilitychange", onReturn);
  void refresh(true);
  return () => {
    disposed = true;
    activeController?.abort();
    window.clearInterval(interval);
    window.removeEventListener("focus", onReturn);
    document.removeEventListener("visibilitychange", onReturn);
  };
}
