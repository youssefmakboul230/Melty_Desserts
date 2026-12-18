/** After a deploy, an open tab can ask for old script files that no longer exist. One automatic reload fixes it. */
export function recoverFromStaleAssets(error: unknown): boolean {
  if (typeof window === "undefined") return false;
  const msg = String((error as { message?: string } | null)?.message ?? error);
  if (!/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported|Importing a module script failed|error loading dynamically imported/i.test(msg)) return false;
  try {
    const last = Number(sessionStorage.getItem("melty.reload") ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem("melty.reload", String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
