"use client";
import Link from "next/link";
import { usePlanAccess } from "@/lib/use-plan-access";

export function AnalysisPlanNotice() {
  const access = usePlanAccess();
  if (access.error) return <p role="alert" className="rounded-xl border p-4 text-sm">{access.error} Reload to verify your plan before starting.</p>;
  if (!access.ready) return <p role="status" className="text-xs text-muted-foreground">Checking plan access…</p>;
  return <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
    {access.has("science_mapping") ? "Your plan unlocks all analysis agents. The coordinator selects the agents relevant to your goal." : <>
      Explorer includes basic bibliometric analysis only. Science mapping, semantic clustering, research gaps, recommendations, AI chat and reports require a paid plan. <Link href="/settings?plan=researcher#billing" className="font-medium text-primary underline">Get Researcher</Link>
    </>}
    <p className="mt-1 text-xs text-muted-foreground">Allowances reset every Monday at 00:00 UTC.</p>
  </div>;
}
