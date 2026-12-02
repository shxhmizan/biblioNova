import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  client ??= createClient(url, key, { auth: { flowType: "pkce" } });
  return client;
}

export async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  let guestToken = localStorage.getItem("biblionova-guest-token");
  if (!guestToken) {
    guestToken = Array.from(crypto.getRandomValues(new Uint8Array(32)),
      byte => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem("biblionova-guest-token", guestToken);
  }
  headers["X-Guest-Token"] = guestToken;
  const supabase = getSupabase();
  if (supabase) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  return headers;
}
