"use client";

import { flushSync } from "react-dom";

let activeTransition: ViewTransition | undefined;

/** Capture layout before and after a state change; never delay the data request. */
export function morphTransition(update: () => void) {
  if (typeof document === "undefined" || !document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  activeTransition?.skipTransition();
  activeTransition = document.startViewTransition(() => flushSync(update));
  // Rapid interactions can legitimately skip an in-flight visual transition.
  void activeTransition.finished.catch(() => {});
}
