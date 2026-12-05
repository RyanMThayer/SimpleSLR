"use client";

import { useEffect } from "react";
import { mApi } from "@/lib/mendeley/clientApi";
import { ZOTERO_PULLED_EVENT } from "./ZoteroAutoSync";

const EVERY_MS = 10 * 60 * 1000;

/**
 * Background read from Mendeley for linked reviews, the same as
 * ZoteroAutoSync: on any project page, at most every ten minutes per
 * browser tab (the server also skips if a teammate read in the last
 * five), import new documents from watched folders and pick up tags,
 * notes and PDFs. Silent: it never shows anything and never writes to
 * Mendeley. Fires the same event as Zotero, so the record panels reload.
 */
export default function MendeleyAutoSync({ projectId }: { projectId: string }) {
  useEffect(() => {
    const key = `mendeley-pull:${projectId}`;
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
    mApi<{ ok?: boolean; skipped?: boolean; imported?: number; pdfs?: number; refreshed?: number }>("pull", projectId, {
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
