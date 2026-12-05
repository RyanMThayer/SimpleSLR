"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import { createClient } from "@/lib/supabase/client";
import SendAllRecordsToggle from "./SendAllRecordsToggle";
import { mApi } from "@/lib/mendeley/clientApi";
import { PARENT_COLLECTION_NAME, STAGE_COLLECTIONS } from "@/lib/zotero/map";

type LinkRow = {
  library_type: "user" | "group";
  group_id: string | null;
  library_name: string | null;
  account_name: string | null;
  last_pushed_at: string | null;
  last_push_count: number | null;
  last_pulled_at: string | null;
};

type Watch = { folder_id: string; folder_path: string | null; last_checked_at: string | null; last_imported: number };

type PushReply = {
  done?: boolean;
  included?: number;
  passedTa?: number;
  screened?: number | null;
  created?: number;
  updated?: number;
  notes?: number;
  pdfs?: number;
  remaining?: number;
};

type PullReply = { done?: boolean; imported?: number; refreshed?: number; pdfs?: number; remaining?: number };

type Library = { type: "user" | "group"; id: string | null; name: string };

const libKey = (l: { type: string; id: string | null }) => `${l.type}:${l.id ?? ""}`;

/** Messages after returning from Mendeley sign-in (?mendeley=...). */
const RETURN_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  connected: {
    ok: true,
    text: "Connected to Mendeley. Import a collection in Discovery (Import into ... > From Mendeley); new documents, PDFs, tags and notes then follow automatically.",
  },
  cancelled: { ok: false, text: "Mendeley sign-in was cancelled. Nothing was connected." },
  expired: { ok: false, text: "The Mendeley sign-in took too long or was started by another account. Click Connect Mendeley again." },
  owner: { ok: false, text: "Only a project owner can connect Mendeley." },
  zotero: { ok: false, text: "This review is linked to Zotero. Disconnect Zotero first to use Mendeley instead." },
  setup: { ok: false, text: "Mendeley is not set up on this deployment yet." },
  migration: { ok: false, text: "The Mendeley integration needs database migration 0040_mendeley.sql. Run it in the Supabase SQL Editor first." },
  failed: { ok: false, text: "Mendeley did not complete the sign-in. Try Connect Mendeley again." },
};

/**
 * Project settings card for Mendeley, the counterpart of ZoteroCard.
 * Owners connect with Mendeley sign-in (nothing to paste) and may pick
 * a private group; any member can send decisions to Mendeley. Reading
 * from Mendeley runs on its own in the background. A review links to
 * Zotero or Mendeley, not both.
 */
export default function MendeleyCard({ projectId, userId }: { projectId: string; userId: string }) {
  const [isOwner, setIsOwner] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [link, setLink] = useState<LinkRow | null>(null);
  const [zoteroLinked, setZoteroLinked] = useState(false);
  const [watches, setWatches] = useState<Watch[]>([]);
  const [missing, setMissing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [libraries, setLibraries] = useState<Library[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [l, m, i, w, z] = await Promise.all([
      supabase.from("mendeley_links").select("*").eq("project_id", projectId).maybeSingle(),
      supabase.from("project_members").select("role").eq("project_id", projectId).eq("user_id", userId).maybeSingle(),
      mApi<{ configured: boolean }>("info", projectId),
      supabase
        .from("mendeley_watches")
        .select("folder_id, folder_path, last_checked_at, last_imported")
        .eq("project_id", projectId)
        .order("created_at"),
      supabase.from("zotero_links").select("project_id").eq("project_id", projectId).maybeSingle(),
    ]);
    setMissing(Boolean(l.error && /does not exist|schema cache/i.test(l.error.message)));
    setLink((l.data as LinkRow | null) ?? null);
    setWatches((w.data as Watch[] | null) ?? []);
    setZoteroLinked(Boolean(z.data));
    setIsOwner(m.data?.role === "owner");
    if (!i.error) setConfigured(i.configured);
    setLoaded(true);
  }, [projectId, userId]);

  useEffect(() => {
    // Fetch-on-mount, plus the message from a return trip through Mendeley sign-in.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const url = new URL(window.location.href);
    const back = url.searchParams.get("mendeley");
    if (back && RETURN_MESSAGES[back]) {
      const r = RETURN_MESSAGES[back];
      if (r.ok) setMessage(r.text);
      else setError(r.text);
      url.searchParams.delete("mendeley");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }, [load]);

  function begin(name: string) {
    setBusy(name);
    setMessage(null);
    setError(null);
  }

  async function findLibraries() {
    begin("libraries");
    const r = await mApi<{ libraries?: Library[] }>("libraries", projectId);
    setBusy(null);
    if (r.error) {
      setError(r.error);
      return;
    }
    const libs = r.libraries ?? [];
    setLibraries(libs);
    const current = link ? libs.find((x) => x.type === link.library_type && (x.id ?? null) === (link.group_id ?? null)) : undefined;
    setChosen(libKey(current ?? libs[0]));
  }

  async function choose() {
    const lib = libraries?.find((l) => libKey(l) === chosen);
    if (!lib) return;
    begin("choose");
    const r = await mApi("choose", projectId, { library: lib });
    setBusy(null);
    if (r.error) {
      setError(r.error);
      return;
    }
    setLibraries(null);
    setMessage(`Now using ${lib.name}.`);
    load();
  }

  /** Repeat a sliced server action until it reports done (or 15 rounds). */
  async function rounds<T extends { done?: boolean; remaining?: number }>(
    action: string,
    label: string,
    each: (r: T) => void
  ): Promise<{ error?: string; last?: T }> {
    let last: T | undefined;
    for (let round = 0; round < 15; round++) {
      const r = await mApi<T>(action, projectId);
      if (r.error) return { error: r.error, last };
      last = r;
      each(r);
      if (r.done !== false) break;
      setMessage(`${label}: ${r.remaining ?? "some"} document${r.remaining === 1 ? "" : "s"} still to go...`);
    }
    return { last };
  }

  async function push() {
    begin("push");
    const sum = { created: 0, updated: 0, notes: 0, pdfs: 0 };
    const { error: e, last } = await rounds<PushReply>("push", "Sending", (r) => {
      sum.created += r.created ?? 0;
      sum.updated += r.updated ?? 0;
      sum.notes += r.notes ?? 0;
      sum.pdfs += r.pdfs ?? 0;
    });
    setBusy(null);
    if (e) setError(e);
    if (last) {
      const parts = [
        `${typeof last.screened === "number" ? `${last.screened} in "${STAGE_COLLECTIONS.screened}", ` : ""}${last.passedTa ?? 0} in "${STAGE_COLLECTIONS.passed_ta}" and ${last.included ?? 0} in "${STAGE_COLLECTIONS.included}" (inside "${PARENT_COLLECTION_NAME}")`,
        sum.created ? `${sum.created} new document${sum.created === 1 ? "" : "s"} created` : null,
        sum.updated ? `decision tags and collections updated on ${sum.updated} document${sum.updated === 1 ? "" : "s"}` : null,
        sum.notes ? `${sum.notes} note${sum.notes === 1 ? "" : "s"} written` : null,
        sum.pdfs ? `${sum.pdfs} PDF${sum.pdfs === 1 ? "" : "s"} attached` : null,
        !sum.created && !sum.updated && !sum.notes && !sum.pdfs ? "Mendeley was already up to date" : null,
      ].filter(Boolean);
      setMessage(`${parts.join("; ")}.${last.done === false ? " Some documents are still to go; click Send again." : ""}`);
    }
    load();
  }

  async function pull() {
    begin("pull");
    const sum = { imported: 0, refreshed: 0, pdfs: 0 };
    const { error: e, last } = await rounds<PullReply>("pull", "Reading Mendeley", (r) => {
      sum.imported += r.imported ?? 0;
      sum.refreshed += r.refreshed ?? 0;
      sum.pdfs += r.pdfs ?? 0;
    });
    setBusy(null);
    if (e) setError(e);
    if (last) {
      setMessage(
        [
          `${sum.imported} new document${sum.imported === 1 ? "" : "s"} imported`,
          `${sum.refreshed} document${sum.refreshed === 1 ? "" : "s"} re-read for tags, notes and PDFs`,
          `${sum.pdfs} PDF${sum.pdfs === 1 ? "" : "s"} added to the reading room`,
        ].join("; ") + (last.done === false ? ". More remains; it continues in the background." : ".")
      );
    }
    load();
  }

  async function unwatch(id: string) {
    begin(`unwatch-${id}`);
    const { error: e } = await createClient()
      .from("mendeley_watches")
      .delete()
      .eq("project_id", projectId)
      .eq("folder_id", id);
    setBusy(null);
    if (e) setError(e.message);
    load();
  }

  async function disconnect() {
    if (!window.confirm("Disconnect Mendeley? Nothing is deleted in Mendeley; SimpleSLR forgets the sign-in and which documents match which records.")) return;
    begin("disconnect");
    const r = await mApi("disconnect", projectId);
    setBusy(null);
    if (r.error) {
      setError(r.error);
      return;
    }
    setMessage("Disconnected from Mendeley.");
    load();
  }

  const card = "mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900";
  const inputCls =
    "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
  const labelCls = "flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300";
  const primary =
    "rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300";
  const secondary =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

  const header = (
    <div>
      <h2 className="mb-1 flex items-center gap-2 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50">
        <BrandMark name="mendeley" />
        Mendeley
      </h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        The same as Zotero, for teams that use Mendeley: import records from Mendeley collections and keep them in
        sync, get Mendeley PDFs, tags and notes in the review, and send decisions, codes and the included studies
        back. Use a private group so the whole team shares it.{" "}
        <Link href={`/guide/mendeley?from=${projectId}`} className="text-teal-700 underline underline-offset-2 dark:text-teal-400">
          Setup guide
        </Link>
      </p>
    </div>
  );

  if (!loaded) {
    return (
      <div className={card}>
        {header}
        <p className="text-sm text-zinc-500">Loading...</p>
      </div>
    );
  }

  if (missing) {
    return (
      <div className={card}>
        {header}
        <p className="text-sm text-amber-700 dark:text-amber-500">
          The Mendeley integration needs database migration 0040_mendeley.sql. Run it in the Supabase SQL Editor
          first.
        </p>
      </div>
    );
  }

  return (
    <div className={card}>
      {header}

      {!configured && !link && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Not available on this site yet.</p>
      )}

      {configured && !link && zoteroLinked && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          This review is linked to Zotero. Disconnect Zotero first to use Mendeley instead.
        </p>
      )}

      {configured && !link && !zoteroLinked && !isOwner && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Not connected. A project owner can connect Mendeley here.</p>
      )}

      {configured && !link && !zoteroLinked && isOwner && (
        <div className="flex flex-col gap-2">
          <a href={`/api/mendeley/connect?project=${projectId}`} className={`${primary} self-start`}>
            Connect Mendeley
          </a>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            You sign in at Mendeley and approve SimpleSLR. Your password never reaches SimpleSLR.
          </p>
        </div>
      )}

      {link && (
        <div className="flex flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
          <p>
            Connected to <span className="font-medium">{link.library_name ?? "My Library"}</span>
            {link.library_type === "group" ? " (private group)" : ""}
            {link.account_name ? ` as ${link.account_name}` : ""}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {link.last_pulled_at && <>Last read from Mendeley {new Date(link.last_pulled_at).toLocaleString()}</>}
            {link.last_pushed_at && (
              <>
                {link.last_pulled_at ? " · " : ""}last sent {new Date(link.last_pushed_at).toLocaleString()} (
                {link.last_push_count ?? 0} included)
              </>
            )}
          </p>

          <div className="mt-3 flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              From Mendeley (automatic)
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              New documents, tags, notes and PDFs come in on their own every few minutes.
            </p>
            {watches.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No collection kept in sync yet. Import one in Discovery (Import into ... &gt; From Mendeley) and leave
                &ldquo;Keep this collection in sync&rdquo; ticked.
              </p>
            ) : (
              <ul className="text-sm text-zinc-700 dark:text-zinc-300">
                {watches.map((w) => (
                  <li key={w.folder_id} className="flex flex-wrap items-center gap-2">
                    <span>{w.folder_path ?? w.folder_id}</span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      {w.last_imported > 0 ? `${w.last_imported} added automatically` : "no new documents yet"}
                      {w.last_checked_at ? ` · checked ${new Date(w.last_checked_at).toLocaleString()}` : ""}
                    </span>
                    <button
                      onClick={() => unwatch(w.folder_id)}
                      disabled={busy !== null}
                      className="text-xs text-zinc-500 underline underline-offset-2 hover:text-red-600 dark:text-zinc-400"
                    >
                      stop syncing
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-3 flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              To Mendeley
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Send to Mendeley sorts your studies into the &ldquo;{PARENT_COLLECTION_NAME}&rdquo; collection with your
              decisions and PDFs. Your own tags and notes stay as they are.
            </p>
            <details className="text-xs text-zinc-500 dark:text-zinc-400">
              <summary className="cursor-pointer select-none">Details</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                <li>
                  Sub-collections follow the PRISMA flow, and each holds the records of the next: 
                  {Object.values(STAGE_COLLECTIONS).join(", ")}. The first is left out when the option below is off.
                </li>
                <li>Records not in Mendeley yet (for example from snowballing) are added; with the option off, only those that passed title and abstract.</li>
                <li>Exclusion reasons stay as tags. Older &ldquo;Excluded at&rdquo; collections are no longer updated; you can delete them.</li>
                <li>Tags starting &ldquo;SLR&rdquo; hold the decision, exclusion reason and concept codes.</li>
                <li>Your PDFs are attached when Mendeley has none, and a note holds your extracted data, codes and excerpts.</li>
              </ul>
            </details>
            <SendAllRecordsToggle projectId={projectId} isOwner={isOwner} />
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            <button onClick={push} disabled={busy !== null || !configured} className={secondary}>
              {busy === "push" ? "Sending..." : "Send to Mendeley"}
            </button>
            <button onClick={pull} disabled={busy !== null || !configured} className={secondary}>
              {busy === "pull" ? "Reading..." : "Get updates from Mendeley now"}
            </button>
            {isOwner && (
              <>
                <button onClick={findLibraries} disabled={busy !== null || !configured} className={secondary}>
                  {busy === "libraries" ? "Loading..." : "Change library"}
                </button>
                <button onClick={disconnect} disabled={busy !== null} className={secondary}>
                  Disconnect
                </button>
              </>
            )}
          </div>

          {libraries && (
            <div className="mt-3 flex flex-col gap-3">
              <label className={labelCls}>
                Library
                <select className={inputCls} value={chosen} onChange={(e) => setChosen(e.target.value)}>
                  {libraries.map((l) => (
                    <option key={libKey(l)} value={libKey(l)}>
                      {l.type === "group" ? `${l.name} (group)` : l.name}
                    </option>
                  ))}
                </select>
                <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                  Changing the library forgets which documents match which records; nothing is deleted in Mendeley.
                </span>
              </label>
              <div className="flex gap-2">
                <button onClick={choose} disabled={busy !== null || !chosen} className={primary}>
                  {busy === "choose" ? "Saving..." : "Save"}
                </button>
                <button onClick={() => setLibraries(null)} className={secondary}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {message && <p className="text-sm text-teal-700 dark:text-teal-400">{message}</p>}
      {error && <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
