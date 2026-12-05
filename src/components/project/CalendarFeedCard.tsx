"use client";

import { useState } from "react";
import Link from "next/link";

/**
 * The signed-in user's personal calendar link, shown in Project
 * settings > Integrations: their review deadlines (their own stages and
 * each review's overall deadline, across all their reviews) as a
 * subscription in Google Calendar, Outlook or Apple Calendar. The link
 * is created the first time someone uses one of these buttons.
 */
export default function CalendarFeedCard({ projectId }: { projectId: string }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function link(action: "get" | "reset" = "get"): Promise<string | null> {
    setError(null);
    setNote(null);
    setBusy(true);
    const res = await fetch("/api/calendar-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { url?: string; error?: string } | null;
    setBusy(false);
    if (!data?.url) {
      setError(data?.error ?? "The calendar link could not be loaded.");
      return null;
    }
    return data.url;
  }

  const webcal = (url: string) => url.replace(/^https?:\/\//, "webcal://");

  async function open(target: "google" | "outlook" | "apple") {
    // Open the tab now, while the click still counts, then point it.
    const tab = target === "apple" ? null : window.open("", "_blank");
    const url = await link();
    if (!url) {
      tab?.close();
      return;
    }
    if (target === "google") {
      tab!.location.href = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal(url))}`;
    } else if (target === "outlook") {
      tab!.location.href = `https://outlook.office.com/calendar/addfromweb?url=${encodeURIComponent(url)}&name=${encodeURIComponent("SimpleSLR deadlines")}`;
    } else {
      window.location.href = webcal(url);
    }
  }

  async function copy() {
    const url = await link();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setNote("Link copied. Paste it where your calendar app asks for a calendar URL.");
    } catch {
      setNote(url);
    }
  }

  async function reset() {
    const url = await link("reset");
    if (url) setNote("New link created. The old link no longer works; subscribe again with the new one.");
  }

  const ghostBtn =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

  return (
    <div id="calendar" className="mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <h2 className="mb-1 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50">Calendar</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          Show your review deadlines in Google Calendar, Outlook or Apple Calendar. Subscribe once and changed
          dates appear by themselves. One link covers all your reviews.{" "}
          <Link
            href={`/guide/calendar?from=${projectId}`}
            className="text-teal-700 underline underline-offset-2 dark:text-teal-400"
          >
            How it works
          </Link>
        </p>
      </div>
      <p className="text-sm text-zinc-700 dark:text-zinc-300">
        A project owner sets a due date, and optionally a teammate, for each stage under{" "}
        <a href="#team" className="underline underline-offset-2">
          Team &gt; Schedule
        </a>
        . If the review is linked to OpenProject, the dates and assignees come from OpenProject instead. Your
        calendar shows each review&apos;s deadline and the stages assigned to you or to the whole team.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ghostBtn} disabled={busy} onClick={() => open("google")}>
          Google Calendar
        </button>
        <button type="button" className={ghostBtn} disabled={busy} onClick={() => open("outlook")}>
          Outlook
        </button>
        <button type="button" className={ghostBtn} disabled={busy} onClick={() => open("apple")}>
          Apple Calendar
        </button>
        <button type="button" className={ghostBtn} disabled={busy} onClick={copy}>
          Copy link
        </button>
      </div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        This link is personal. Keep it to yourself: anyone who has it can see your deadlines.{" "}
        <button
          type="button"
          onClick={reset}
          disabled={busy}
          className="underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          Reset link
        </button>
      </p>
      {note && <p className="break-all text-sm text-emerald-600 dark:text-emerald-400">{note}</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
