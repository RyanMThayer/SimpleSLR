"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps every view of the review protocol in step. The research
 * questions, search setup, criteria and exclusion reasons can be edited
 * in two places (where they are used, and in Settings > Review
 * protocol), but there is only one copy of the data. Highlight keywords
 * live only in the screening room and use the same sync between tabs.
 * After a save, the editor announces which part changed; every other
 * open view of that part, in this tab or another tab, reloads it from
 * the database. Views also reload when the window regains focus, which
 * picks up a teammate's edits. A view never reloads over unsaved input.
 */

export type ProtocolPart =
  | "research"
  | "search"
  | "criteria"
  | "reasons"
  | "keywords";

type Msg = { projectId: string; part: ProtocolPart; from: string };

const EVENT = "slr-protocol-change";
const CHANNEL = "slr-protocol";

let channel: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || !("BroadcastChannel" in window)) {
    return null;
  }
  channel ??= new BroadcastChannel(CHANNEL);
  return channel;
}

/** Tell other views that this part of the protocol was saved. */
export function announceProtocolChange(
  projectId: string,
  part: ProtocolPart,
  from = ""
) {
  if (typeof window === "undefined") return;
  const msg: Msg = { projectId, part, from };
  window.dispatchEvent(new CustomEvent<Msg>(EVENT, { detail: msg }));
  getChannel()?.postMessage(msg);
}

/**
 * Calls `reload` when another view saves one of `parts`, and when the
 * window regains focus. `from` identifies the caller so its own
 * announcements are ignored. `reload` should do nothing while the view
 * holds unsaved input.
 */
export function useProtocolRefresh(
  projectId: string,
  parts: ProtocolPart[],
  reload: () => void,
  from = ""
) {
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  });
  const key = parts.join(",");

  useEffect(() => {
    const wanted = new Set(key.split(","));
    const onMsg = (m: Msg | undefined) => {
      if (!m || m.projectId !== projectId) return;
      if (from && m.from === from) return;
      if (wanted.has(m.part)) reloadRef.current();
    };
    const onLocal = (e: Event) => onMsg((e as CustomEvent<Msg>).detail);
    const onRemote = (e: MessageEvent<Msg>) => onMsg(e.data);
    const onFocus = () => {
      if (document.visibilityState === "visible") reloadRef.current();
    };
    const ch = getChannel();
    window.addEventListener(EVENT, onLocal);
    ch?.addEventListener("message", onRemote);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener(EVENT, onLocal);
      ch?.removeEventListener("message", onRemote);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [projectId, key, from]);
}
