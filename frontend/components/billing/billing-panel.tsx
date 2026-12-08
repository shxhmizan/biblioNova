"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchApi } from "@/lib/api";
import { PLANS } from "@/lib/plans";

type PlanId = typeof PLANS[number]["id"];
type BillingStatus = {
  plan: PlanId; source: "free" | "voucher" | "stripe"; expires_at: string | null;
  week: string; resets_at: string; used: { analyses: number; reports: number };
  limits: { analyses: number; reports: number; papers: number };
  has_subscription: boolean; subscription_status: string | null;
  subscription_expires_at: string | null; cancel_at_period_end: boolean;
};
type Availability = { checkout_available: Record<"researcher" | "lab", boolean>; test_mode: boolean };

async function billingRequest<T>(path: string, body?: object): Promise<T> {
  const response = await fetchApi(`/billing/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Unable to update billing. Please try again.");
  return data;
}

export function BillingPanel() {
  const { user, ready } = useAuth();
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    if (!user) return;
    Promise.all([billingRequest<BillingStatus>("status"), billingRequest<Availability>("plans")])
      .then(([next, plans]) => { if (active) { setStatus(next); setAvailability(plans); setSelectedPlan(new URLSearchParams(window.location.search).get("plan")); setError(""); } })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [user, reload]);

  async function navigate(action: "checkout" | "portal", plan?: "researcher" | "lab") {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { url } = await billingRequest<{ url: string }>(action, plan ? { plan } : {});
      const target = new URL(url);
      if (target.protocol !== "https:" || !["checkout.stripe.com", "billing.stripe.com"].includes(target.hostname)) throw new Error("Unexpected billing redirect. Please contact support.");
      window.location.assign(target.href);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to open billing."); }
    finally { setBusy(false); }
  }

  const date = (value: string) => new Date(value).toLocaleString();
  return <section id="billing" aria-labelledby="billing-heading" className="surface-raised space-y-5 rounded-2xl p-6">
    <div><h2 id="billing-heading" className="text-base font-semibold">Plan and billing</h2><p className="mt-1 text-sm text-muted-foreground">Choose your research allowance or activate a voucher without a card.</p></div>
    {!ready ? <p role="status">Loading account…</p> : !user ? <Button onClick={() => { window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)}`); }}>Sign in to get your plan</Button> : <>
      {status ? <div className="rounded-xl border p-4 text-sm">
        <p className="font-semibold">{PLANS.find(plan => plan.id === status.plan)?.name} <span className="font-normal text-muted-foreground">· {status.source === "voucher" ? "Voucher access" : status.source === "stripe" ? "Subscription" : "Free plan"}</span></p>
        {status.expires_at && <p className="mt-1 text-muted-foreground">{status.source === "voucher" ? "Voucher expires" : status.cancel_at_period_end ? "Subscription ends" : "Current subscription period ends"} {date(status.expires_at)}</p>}
        <p className="mt-3">{status.used.analyses} / {status.limits.analyses} analysis runs / week · {status.used.reports} / {status.limits.reports} report projects / week</p>
        <p className="mt-1 text-xs text-muted-foreground">Weekly allowances · Next reset {date(status.resets_at)} (Monday, 00:00 UTC). Failed analysis attempts count; deleting work does not restore allowances.</p>
        {status.subscription_status && <p className="mt-2 text-xs">Subscription status: {status.subscription_status.replaceAll("_", " ")}. {status.source === "voucher" && "Your voucher does not cancel existing subscription charges."}</p>}
      </div> : !error && <p role="status" className="text-sm">Loading plan…</p>}
      {selectedPlan && <div role="status" className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">Get {PLANS.find(plan => plan.id === selectedPlan)?.name ?? "your plan"}: {availability?.checkout_available[selectedPlan as "researcher" | "lab"] ? "choose Subscribe below to continue to secure checkout." : "paid checkout is not open yet. Activate your plan with a voucher below."}</div>}
      <div className="grid gap-3 sm:grid-cols-3">{PLANS.map(plan => <div key={plan.id} className={`rounded-xl border p-4 ${status?.plan === plan.id || selectedPlan === plan.id ? "border-primary bg-primary/5" : ""}`}>
        <h3 className="font-semibold">{plan.name}{status?.plan === plan.id && <span className="ml-2 text-xs font-normal text-primary">Current plan</span>}</h3><p className="mt-1 text-lg">{plan.price ? `RM${plan.price}/month` : "Free"}</p>
        <ul className="my-3 space-y-1 text-xs text-muted-foreground"><li>{plan.analyses} analysis runs / week</li><li>{plan.reports ? `${plan.reports} report projects / week` : "Report generation locked"}</li><li>{plan.papers.toLocaleString("en-MY")} papers / analysis</li>{plan.features.map(feature => <li key={feature}>✓ {feature}</li>)}{plan.locked.map(feature => <li key={feature}>Locked: {feature}</li>)}</ul>
        {plan.id === "explorer" ? <p className="text-xs text-muted-foreground">Default after paid or voucher access ends.</p> : <Button className="w-full" variant="outline" disabled={busy || !status || status.plan === plan.id} onClick={() => { setSelectedPlan(plan.id); if (status?.has_subscription && !["canceled", "incomplete_expired"].includes(status.subscription_status ?? "")) void navigate("portal"); else if (availability?.checkout_available[plan.id] && status?.source !== "voucher") void navigate("checkout", plan.id); else document.getElementById("plan-voucher")?.focus(); }}>{status?.plan === plan.id ? "Current plan" : status?.has_subscription && !["canceled", "incomplete_expired"].includes(status.subscription_status ?? "") ? "Manage subscription" : !availability?.checkout_available[plan.id] || status?.source === "voucher" ? `Get ${plan.name} with voucher` : availability.test_mode ? "Try test checkout" : `Subscribe to ${plan.name}`}</Button>}
      </div>)}</div>
      <p className="text-xs text-muted-foreground">Each plan covers one account. Lab adds capacity; shared workspaces and team seats are not included. Existing report generation safety limits still apply. {availability?.test_mode && "Live payments are not enabled."} {status?.source === "voucher" && "Subscribe after your voucher expires to avoid overlapping charges."}</p>
      {status?.has_subscription && <Button variant="outline" disabled={busy} onClick={() => void navigate("portal")}>Manage billing, invoices or cancellation</Button>}
      <form className="space-y-3 border-t pt-5" onSubmit={async event => {
        event.preventDefault(); if (busy || !code.trim()) return;
        setBusy(true); setError(""); setMessage("");
        try {
          const next = await billingRequest<BillingStatus>("redeem", { code: code.trim() });
          setStatus(next); setCode(""); window.dispatchEvent(new Event("biblionova-plan-changed"));
          setMessage(`${PLANS.find(plan => plan.id === next.plan)?.name} activated${next.expires_at ? ` until ${date(next.expires_at)}` : ""}. No payment or automatic renewal.`);
        } catch (e) { setError(e instanceof Error ? e.message : "Could not redeem voucher."); }
        finally { setBusy(false); }
      }}>
        <label htmlFor="plan-voucher" className="text-sm font-medium">Redeem voucher</label>
        <div className="flex flex-wrap gap-2"><Input id="plan-voucher" className="min-w-0 flex-1" placeholder="BN-RES-… or BN-LAB-…" value={code} onChange={event => setCode(event.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} minLength={8} maxLength={100} required disabled={busy} /><Button type="submit" disabled={busy || !code.trim()}>{busy ? "Please wait…" : "Activate plan"}</Button></div>
        <p className="text-xs text-muted-foreground">Single use · 30 days from activation · No card · No automatic renewal. Vouchers cannot be stacked or used to downgrade an active plan.</p>
      </form>
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setReload(value => value + 1)}>Refresh plan status</Button>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm text-primary">{message}</p>}
  </section>;
}
