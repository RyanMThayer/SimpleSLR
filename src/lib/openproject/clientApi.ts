/** Browser helper for the OpenProject API route. */
export async function opApi<T = Record<string, unknown>>(
  action: string,
  projectId: string,
  extra: Record<string, unknown> = {}
): Promise<T & { error?: string }> {
  const res = await fetch("/api/openproject", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, projectId, ...extra }),
  });
  try {
    return (await res.json()) as T & { error?: string };
  } catch {
    return { error: `Request failed (${res.status}).` } as T & { error?: string };
  }
}

