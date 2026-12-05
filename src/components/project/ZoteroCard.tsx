"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import { createClient } from "@/lib/supabase/client";
import SendAllRecordsToggle from "./SendAllRecordsToggle";
import { zApi } from "@/lib/zotero/clientApi";
import { PARENT_COLLECTION_NAME, STAGE_COLLECTIONS, libraryUrl } from "@/lib/zotero/map";
import { noAutofillSecret } from "@/lib/ui";

type LinkRow = {
  library_type: "user" | "group";
  library_id: string;
  library_name: string | null;
  key_hint: string | null;
  included_collection_key: string | null;
  last_pushed_at: string | null;
  last_push_count: number | null;
  last_error: string | null;
  parent_collection_key?: string | null;
  last_pulled_at?: string | null;
  last_pull_error?: string | null;
};

type Watch = {
  collection_key: string;
  collection_path: string | null;
  last_checked_at: string | null;
  last_imported: number;
};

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
  warnings?: string[];
};

type PullReply = { done?: boolean; imported?: number; refreshed?: number; pdfs?: number; remaining?: number; skipped?: boolean };

type Library = { type: "user" | "group"; id: string; name: string; write: boolean };

const libKey = (l: { type: string; id: string }) => `${l.type}:${l.id}`;

/**
 * Project settings card for Zotero. Owners connect a library (their own
 * or a group the team shares); any member can send the included
 * studies to the "SimpleSLR – Included" collection. Importing from a
 * collection happens in Discovery, next to the database it counts for.
 */
export default function ZoteroCard({ projectId, userId }: { projectId: string; userId: string }) {
  const [isOwner, setIsOwner] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [link, setLink] = useState<LinkRow | null>(null);
  const [watches, setWatches] = useState<Watch[]>([]);
  const [stats, setStats] = useState<{ linked: number; pdfs: number; notes: number } | null>(null);
  const [missing, setMissing] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [editing, setEditing] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [libraries, setLibraries] = useState<Library[] | null>(null);
  const [chosen, setChosen] = useState("");

  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [l, m, i, w, it] = await Promise.all([
      supabase.from("zotero_links").select("*").eq("project_id", projectId).maybeSingle(),
      supabase.from("project_members").select("role").eq("project_id", projectId).eq("user_id", userId).maybeSingle(),
      zApi<{ configured: boolean }>("info", projectId),
      supabase
        .from("zotero_watches")
        .select("collection_key, collection_path, last_checked_at, last_imported")
        .eq("project_id", projectId)
        .order("created_at"),
      supabase.from("zotero_items").select("pdf_key, zotero_notes").eq("project_id", projectId).limit(5000),
    ]);
    setWatches((w.data as Watch[] | null) ?? []);
    const items = (it.data as { pdf_key: string | null; zotero_notes: unknown[] | null }[] | null) ?? null;
    setStats(
      items
        ? {
            linked: items.length,
            pdfs: items.filter((x) => x.pdf_key).length,
            notes: items.filter((x) => (x.zotero_notes ?? []).length > 0).length,
          }
        : null
    );
    setMissing(
      Boolean(
        (l.error && /does not exist|schema cache/i.test(l.error.message)) ||
          (w.error && /does not exist|schema cache/i.test(w.error.message))
      )
    );
    setLink((l.data as LinkRow | null) ?? null);
    setIsOwner(m.data?.role === "owner");
    if (!i.error) setConfigured(i.configured);
    setLoaded(true);
  }, [projectId, userId]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  function begin(name: string) {
    setBusy(name);
    setMessage(null);
    setError(null);
  }

  async function findLibraries() {
    begin("libraries");
    const r = await zApi<{ libraries?: Library[]; username?: string | null }>("libraries", projectId, { apiKey });
    setBusy(null);
    if (r.error) {
      setError(r.error);
      return;
    }
    const libs = r.libraries ?? [];
    if (libs.length === 0) {
      setError("This key has no library access. Edit it on zotero.org and tick \"Allow library access\", or give it access to your group.");
      return;
    }
    setLibraries(libs);
    // A group is the usual choice for a team review; otherwise My Library.
    const current = link ? libs.find((x) => x.type === link.library_type && x.id === link.library_id) : undefined;
    setChosen(libKey(current ?? libs.find((x) => x.type === "group") ?? libs[0]));
  }

  async function connect() {
    const lib = libraries?.find((l) => libKey(l) === chosen);
    if (!lib) return;
    begin("connect");
    const r = await zApi<{ library?: string; warning?: string | null }>("connect", projectId, {
      apiKey,
      library: { type: lib.type, id: lib.id, name: lib.name },
    });
    setBusy(null);
    if (r.error) {
      setError(r.error);
      return;
    }
    setApiKey("");
    setLibraries(null);
    setEditing(false);
    setMessage(
      `Connected to ${r.library}. Import a collection in Discovery (Import into ... > From Zotero); new items, PDFs, tags and notes then follow automatically.`
    );
    if (r.warning) setError(r.warning);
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
      const r = await zApi<T>(action, projectId);
      if (r.error) return { error: r.error, last };
      last = r;
      each(r);
      if (r.done !== false) break;
      setMessage(`${label}: ${r.remaining ?? "some"} item${r.remaining === 1 ? "" : "s"} still to go...`);
    }
    return { last };
  }

  async function push() {
    begin("push");
    const sum = { created: 0, updated: 0, notes: 0, pdfs: 0 };
    const warn: string[] = [];
    const { error: e, last } = await rounds<PushReply>("push", "Sending", (r) => {
      sum.created += r.created ?? 0;
      sum.updated += r.updated ?? 0;
      sum.notes += r.notes ?? 0;
      sum.pdfs += r.pdfs ?? 0;
      warn.push(...(r.warnings ?? []));
    });
    setBusy(null);
    if (e) setError(e);
    if (last) {
      const parts = [
        `${typeof last.screened === "number" ? `${last.screened} in "${STAGE_COLLECTIONS.screened}", ` : ""}${last.passedTa ?? 0} in "${STAGE_COLLECTIONS.passed_ta}" and ${last.included ?? 0} in "${STAGE_COLLECTIONS.included}" (inside "${PARENT_COLLECTION_NAME}")`,
        sum.created ? `${sum.created} new item${sum.created === 1 ? "" : "s"} created` : null,
        sum.updated ? `decision tags and collections updated on ${sum.updated} item${sum.updated === 1 ? "" : "s"}` : null,
        sum.notes ? `${sum.notes} note${sum.notes === 1 ? "" : "s"} written` : null,
        sum.pdfs ? `${sum.pdfs} PDF${sum.pdfs === 1 ? "" : "s"} attached` : null,
        !sum.created && !sum.updated && !sum.notes && !sum.pdfs ? "Zotero was already up to date" : null,
      ].filter(Boolean);
      setMessage(`${parts.join("; ")}.${last.done === false ? " Some items are still to go; click Send again." : ""}`);
      if (warn.length) setError(`Some items did not save: ${warn.slice(0, 3).join(" ")}`);
    }
    load();
  }

  async function pull() {
    begin("pull");
    const sum = { imported: 0, refreshed: 0, pdfs: 0 };
    const { error: e, last } = await rounds<PullReply>("pull", "Reading Zotero", (r) => {
      sum.imported += r.imported ?? 0;
      sum.refreshed += r.refreshed ?? 0;
      sum.pdfs += r.pdfs ?? 0;
    });
    setBusy(null);
    if (e) setError(e);
    if (last) {
      setMessage(
        [
          `${sum.imported} new item${sum.imported === 1 ? "" : "s"} imported`,
          `${sum.refreshed} item${sum.refreshed === 1 ? "" : "s"} re-read for tags, notes and PDFs`,
          `${sum.pdfs} PDF${sum.pdfs === 1 ? "" : "s"} added to the reading room`,
        ].join("; ") + (last.done === false ? ". More remains; it continues in the background." : ".")
      );
    }
    load();
  }

  async function unwatch(key: string) {
    begin(`unwatch-${key}`);
    const { error: e } = await createClient()
      .from("zotero_watches")
      .delete()
      .eq("project_id", projectId)
      .eq("collection_key", key);
    setBusy(null);
    if (e) setError(e.message);
    load();
  }

  async function disconnect() {
    if (!window.confirm("Disconnect Zotero? Nothing is deleted in Zotero; SimpleSLR forgets the key and which items match which records.")) return;
    begin("disconnect");
    const r = await zApi("disconnect", projectId);
    setBusy(null);
    if (r.error) {
      setError(r.error);
      return;
    }
    setMessage("Disconnected from Zotero.");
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
        <BrandMark name="zotero" />
        Zotero
      </h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        Import records from Zotero collections and keep them in sync, get Zotero PDFs, tags and notes in the
        review, and send decisions, codes and the included studies back to Zotero. Use a group library so the
        whole team shares it.{" "}
        <Link href={`/guide/zotero?from=${projectId}`} className="text-teal-700 underline underline-offset-2 dark:text-teal-400">
          3-step setup guide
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
          The Zotero integration needs database migrations 0032_zotero.sql and 0033_zotero_sync.sql. Run them in the
          Supabase SQL Editor first.
        </p>
      </div>
    );
  }

  const showForm = isOwner && (!link || editing);

  return (
    <div className={card}>
      {header}

      {!configured && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          Not available on this deployment yet: the site needs an OPENPROJECT_SECRET_KEY environment variable (a
          long random string that encrypts saved keys).
        </p>
      )}

      {!link && !isOwner && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Not connected. A project owner can connect Zotero here.</p>
      )}

      {link && !editing && (
        <div className="flex flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
          <p>
            Connected to{" "}
            <a
              href={libraryUrl(link.library_type, link.library_id, null, link.library_name)}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-teal-700 underline underline-offset-2 dark:text-teal-400"
            >
              {link.library_name ?? "Zotero library"}
            </a>
            {link.library_type === "group" ? " (group library)" : ""}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {link.key_hint && <>key ending in …{link.key_hint}</>}
            {link.last_pushed_at && (
              <>
                {" "}
                · last sent {new Date(link.last_pushed_at).toLocaleString()} ({link.last_push_count ?? 0} included)
              </>
            )}
          </p>
          {link.last_pulled_at && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Last read from Zotero {new Date(link.last_pulled_at).toLocaleString()}
              {stats && stats.linked > 0 && (
                <>
                  {" "}
                  · {stats.linked} records linked to Zotero items, {stats.pdfs} with a PDF in Zotero, {stats.notes} with
                  Zotero notes
                </>
              )}
            </p>
          )}
          {link.last_error && <p className="mt-1 whitespace-pre-line text-xs text-red-600 dark:text-red-400">{link.last_error}</p>}
          {link.last_pull_error && (
            <p className="mt-1 whitespace-pre-line text-xs text-red-600 dark:text-red-400">{link.last_pull_error}</p>
          )}

          <div className="mt-3 flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              From Zotero (automatic)
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              New items, tags, notes and PDFs come in on their own every few minutes.
            </p>
            {watches.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No collection kept in sync yet. Import one in Discovery (Import into ... &gt; From Zotero) and leave
                &ldquo;Keep this collection in sync&rdquo; ticked.
              </p>
            ) : (
              <ul className="text-sm text-zinc-700 dark:text-zinc-300">
                {watches.map((w) => (
                  <li key={w.collection_key} className="flex flex-wrap items-center gap-2">
                    <span>{w.collection_path ?? w.collection_key}</span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      {w.last_imported > 0 ? `${w.last_imported} added automatically` : "no new items yet"}
                      {w.last_checked_at ? ` · checked ${new Date(w.last_checked_at).toLocaleString()}` : ""}
                    </span>
                    <button
                      onClick={() => unwatch(w.collection_key)}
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
              To Zotero
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Send to Zotero sorts your studies into the &ldquo;{PARENT_COLLECTION_NAME}&rdquo; collection with your
              decisions and PDFs. Your own tags and notes stay as they are.
            </p>
            <details className="text-xs text-zinc-500 dark:text-zinc-400">
              <summary className="cursor-pointer select-none">Details</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                <li>
                  Subcollections follow the PRISMA flow, and each holds the records of the next: 
                  {Object.values(STAGE_COLLECTIONS).join(", ")}. The first is left out when the option below is off.
                </li>
                <li>Records not in Zotero yet (for example from snowballing) are added; with the option off, only those that passed title and abstract.</li>
                <li>Exclusion reasons stay as tags. Older &ldquo;Excluded at&rdquo; collections are no longer updated; you can delete them.</li>
                <li>Tags starting &ldquo;SLR&rdquo; hold the decision, exclusion reason and concept codes.</li>
                <li>Your PDFs are attached when Zotero has none, and a note holds your extracted data, codes and excerpts.</li>
              </ul>
            </details>
            <SendAllRecordsToggle projectId={projectId} isOwner={isOwner} />
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            <button onClick={push} disabled={busy !== null || !configured} className={secondary}>
              {busy === "push" ? "Sending..." : "Send to Zotero"}
            </button>
            <button onClick={pull} disabled={busy !== null || !configured} className={secondary}>
              {busy === "pull" ? "Reading..." : "Get updates from Zotero now"}
            </button>
            {(link.parent_collection_key || link.included_collection_key) && (
              <a
                href={libraryUrl(
                  link.library_type,
                  link.library_id,
                  link.parent_collection_key ?? link.included_collection_key,
                  link.library_name
                )}
                target="_blank"
                rel="noreferrer"
                className={secondary}
              >
                Open in Zotero
              </a>
            )}
            {isOwner && (
              <>
                <button onClick={() => setEditing(true)} disabled={busy !== null} className={secondary}>
                  Change library
                </button>
                <button onClick={disconnect} disabled={busy !== null} className={secondary}>
                  Disconnect
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {showForm && (
        <div className="flex flex-col gap-3">
          <label className={labelCls}>
            Zotero API key
            <input
              className={inputCls}
              {...noAutofillSecret}
              type="password"
              name="slr-zotero-key"
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setLibraries(null);
              }}
              placeholder={link ? "Leave empty to keep the saved key" : "From zotero.org > Settings > Security > Applications"}
            />
            <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
              Encrypted and kept on the server. Nobody, including owners, can read it back.
            </span>
          </label>

          {libraries && (
            <label className={labelCls}>
              Library
              <select className={inputCls} value={chosen} onChange={(e) => setChosen(e.target.value)}>
                {libraries.map((l) => (
                  <option key={libKey(l)} value={libKey(l)}>
                    {l.type === "group" ? `${l.name} (group)` : l.name}
                    {l.write ? "" : " (read only)"}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="flex gap-2">
            {!libraries ? (
              <button
                onClick={findLibraries}
                disabled={busy !== null || (!link && !apiKey.trim()) || !configured}
                className={primary}
              >
                {busy === "libraries" ? "Checking..." : "Next: choose library"}
              </button>
            ) : (
              <button onClick={connect} disabled={busy !== null || !chosen} className={primary}>
                {busy === "connect" ? "Connecting..." : link ? "Save" : "Connect"}
              </button>
            )}
            {editing && (
              <button
                onClick={() => {
                  setEditing(false);
                  setLibraries(null);
                  setApiKey("");
                }}
                className={secondary}
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {message && <p className="text-sm text-teal-700 dark:text-teal-400">{message}</p>}
      {error && <p className="whitespace-pre-line text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
