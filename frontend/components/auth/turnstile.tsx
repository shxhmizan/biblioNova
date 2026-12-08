"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

type TurnstileApi = {
  render: (element: HTMLElement, options: {
    sitekey: string; theme: "auto"; size: "flexible"; callback: (token: string) => void;
    "expired-callback": () => void; "error-callback": () => void;
  }) => string;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: TurnstileApi } }

export function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const render = useCallback(() => {
    if (!window.turnstile || !container.current || widget.current !== null) return;
    widget.current = window.turnstile.render(container.current, {
      sitekey: siteKey, theme: "auto", size: "flexible",
      callback: token => { setError(false); onToken(token); },
      "expired-callback": () => onToken(""),
      "error-callback": () => { onToken(""); setError(true); },
    });
  }, [siteKey, onToken]);
  useEffect(() => {
    render();
    return () => {
      if (widget.current !== null) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [render, attempt]);
  return <div className="space-y-2">
    <Script id="cloudflare-turnstile" src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={render} onError={() => { onToken(""); setError(true); }} />
    <div ref={container} aria-label="Cloudflare human verification" className="min-h-[65px]" />
    {error && <p role="alert" className="text-xs text-destructive">Human verification could not load. Check your connection, then <button type="button" className="underline" onClick={() => { setError(false); setAttempt(value => value + 1); }}>try again</button> or reload the page.</p>}
  </div>;
}
