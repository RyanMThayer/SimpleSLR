"use client";

import { useEffect } from "react";
import { zApi } from "@/lib/zotero/clientApi";

/** Fired on window after a background Zotero read that brought something in. */
export const ZOTERO_PULLED_EVENT = "simpleslr:zotero-pulled";

const EVERY_MS = 10 * 60 * 1000;

/**
 * Background read from Zotero for linked reviews: on any project page,
 * at most every ten minutes per browser tab (the server also skips if a
 * teammate read in the last five), import new items from watched
 * collections and pick up tags, notes and PDFs. It never writes to
 * Zotero; sending stays a deliberate click in Project settings.
 */
export default function ZoteroAutoSync({ projectId }: { projectId: string }) {
  useEffect(() => {
    const key = `zotero-pull:${projectId}`;
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(key) ?? 0);
    } catch {
      /* storage blocked: just pull */
    }
    if (Date.now() - last < EVERY_MS) return;
    try {
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      /* ignore */
    }
    zApi<{ ok?: boolean; skipped?: boolean; imported?: number; pdfs?: number; refreshed?: number }>("pull", projectId, {
      auto: true,
    })
      .then((r) => {
        if (r.ok && !r.skipped && ((r.imported ?? 0) > 0 || (r.pdfs ?? 0) > 0 || (r.refreshed ?? 0) > 0)) {
          window.dispatchEvent(new Event(ZOTERO_PULLED_EVENT));
        }
      })
      .catch(() => {
        /* offline or not linked: nothing to do */
      });
  }, [projectId]);
  return null;
}
