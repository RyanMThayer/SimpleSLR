"use client";

import { useEffect } from "react";
import { opApi } from "@/lib/openproject/clientApi";

/** Fired on window after a sync that did work, so schedule views can reload. */
export const OP_SYNCED_EVENT = "simpleslr:openproject-synced";

const EVERY_MS = 10 * 60 * 1000;

/**
 * Background refresh for reviews linked to OpenProject: on any project
 * page, at most every ten minutes per browser tab (and the server
 * throttles across the team), pull dates and assignees and push
 * progress. This is the fallback when no webhook is set up, and how
 * screening progress reaches OpenProject without anyone clicking Sync.
 */
export default function OpenProjectAutoSync({ projectId }: { projectId: string }) {
  useEffect(() => {
    const key = `op-sync:${projectId}`;
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(key) ?? 0);
    } catch {
      /* storage blocked: just sync */
    }
    if (Date.now() - last < EVERY_MS) return;
    try {
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      /* ignore */
    }
    opApi<{ ok?: boolean; skipped?: boolean }>("sync", projectId)
      .then((r) => {
        if (r.ok && !r.skipped) window.dispatchEvent(new Event(OP_SYNCED_EVENT));
      })
      .catch(() => {
        /* offline or not linked: nothing to do */
      });
  }, [projectId]);
  return null;
}
