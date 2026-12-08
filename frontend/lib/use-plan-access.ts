"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { API_MODE, fetchApi } from "@/lib/api";

export function usePlanAccess() {
  const { user, ready } = useAuth();
  const [access, setAccess] = useState<{ owner: string; features: string[] } | null>(null);
  const [error, setError] = useState("");
  const owner = user?.id ?? "guest";
  useEffect(() => {
    if (!ready || API_MODE === "mock") return;
    let active = true;
    async function load() {
      try {
        const response = await fetchApi("/billing/status", { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "Could not verify your plan.");
        if (active) { setAccess({ owner, features: result.limits.features }); setError(""); }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Could not verify your plan."); }
    }
    void load();
    window.addEventListener("biblionova-plan-changed", load);
    return () => { active = false; window.removeEventListener("biblionova-plan-changed", load); };
  }, [owner, ready]);
  return {
    ready: API_MODE === "mock" || access?.owner === owner,
    has: (feature: string) => API_MODE === "mock" || (access?.owner === owner && access.features.includes(feature)),
    error,
  };
}
