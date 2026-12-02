export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\r\n]/.test(value)) {
    return "/analyze";
  }
  const parsed = new URL(value, "https://biblionova.local");
  if (parsed.origin !== "https://biblionova.local" ||
      (/^\/(login|signup|signin|auth)(\/|$)/.test(parsed.pathname) &&
       parsed.pathname !== "/auth/update-password")) return "/analyze";
  return parsed.pathname + parsed.search + parsed.hash;
}
