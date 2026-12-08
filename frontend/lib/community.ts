import { API_BASE_URL } from "@/lib/api";
import { authHeaders } from "@/lib/supabase";

export async function communityRequest(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    cache: "no-store",
    headers: { ...await authHeaders(), ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : `Request failed (${response.status}). Please try again.`);
  }
  return response;
}

export type HubPost = {
  id: string; title: string; summary: string; workflow: string;
  created_at: string; is_owner: boolean; filename: string | null; file_type: string | null;
};
