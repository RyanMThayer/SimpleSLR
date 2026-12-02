/**
 * Browser side: look up open access status (OpenAlex, by DOI) for every
 * record in a project that has not been checked yet, or re-check all of
 * them with refresh. Loops over /api/open-access, which checks a batch
 * per call, and returns how many records were checked. Stops early
 * when OpenAlex is rate limiting; the rest are checked on a later run.
 */
export async function checkOpenAccess(
  projectId: string,
  {
    refresh = false,
    onProgress,
  }: { refresh?: boolean; onProgress?: (checked: number, remaining: number) => void } = {}
): Promise<number> {
  const since = new Date().toISOString();
  let total = 0;
  for (let guard = 0; guard < 100; guard++) {
    const res = await fetch("/api/open-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, refresh, since: refresh ? since : undefined }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.error) {
      throw new Error(data?.error ?? `The server responded ${res.status}.`);
    }
    total += data.checked;
    onProgress?.(total, data.remaining ?? 0);
    if (!data.remaining || data.checked === 0 || data.deferred) break;
  }
  return total;
}
