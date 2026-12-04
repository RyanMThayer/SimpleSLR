import type { ExclusionReason } from "@/lib/types";

/** Keys the screening room uses for its own actions. */
export const RESERVED_SCREEN_KEYS = ["i", "e", "n", "u", "m"];

/**
 * Effective hotkey per exclusion reason: a stored custom key wins;
 * reasons without one pick up the free digits 1-9 in list order.
 */
export function reasonKeyMap(reasons: ExclusionReason[]): Map<string, string> {
  const claimed = new Set(
    reasons.map((r) => r.hotkey || "").filter(Boolean)
  );
  const map = new Map<string, string>();
  let d = 1;
  for (const r of reasons) {
    if (r.hotkey) {
      map.set(r.id, r.hotkey);
      continue;
    }
    while (d <= 9 && claimed.has(String(d))) d++;
    if (d <= 9) {
      map.set(r.id, String(d));
      claimed.add(String(d));
      d++;
    } else {
      map.set(r.id, "");
    }
  }
  return map;
}

/**
 * A reason hotkey may be any free digit or letter: not one of the
 * screening room's own keys, not an inclusion code's key, and not
 * another reason's key. Returns the key, or null when it is not free.
 */
export function validReasonKey(
  raw: string,
  ignoreId: string | null,
  reasons: ExclusionReason[],
  inclusionKeys: string[]
): string | null {
  const k = raw.trim().toLowerCase();
  if (!/^[a-z0-9]$/.test(k)) return null;
  if (RESERVED_SCREEN_KEYS.includes(k)) return null;
  if (inclusionKeys.includes(k)) return null;
  if (reasons.some((r) => r.hotkey === k && r.id !== ignoreId)) return null;
  return k;
}
