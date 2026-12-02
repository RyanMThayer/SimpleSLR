"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { zApi } from "@/lib/zotero/clientApi";
import { INCLUDED_COLLECTION_NAME, libraryUrl } from "@/lib/zotero/map";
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
};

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
    const [l, m, i] = await Promise.all([
      supabase.from("zotero_links").select("*").eq("project_id", projectId).maybeSingle(),
      supabase.from("project_members").select("role").eq("project_id", projectId).eq("user_id", userId).maybeSingle(),
      zApi<{ configured: boolean }>("info", projectId),
    ]);
    setMissing(Boolean(l.error && /does not exist|schema cache/i.test(l.error.message)));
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
      `Connected to ${r.library}. Import from a collection in Discovery (Import into ... > From Zotero), and send included studies from here.`
    );
    if (r.warning) setError(r.warning);
    load();
  }

  async function push() {
    begin("push");
    const r = await zApi<{ included?: number; created?: number; added?: number; removed?: number; warnings?: string[] }>(
      "push",
      projectId
    );
    setBusy(null);
    if (r.error) {
      setError(r.error);
    } else {
      const parts = [
        `${r.included ?? 0} included ${r.included === 1 ? "study is" : "studies are"} in "${INCLUDED_COLLECTION_NAME}"`,
        r.added ? `${r.added} already in Zotero added to the collection` : null,
        r.created ? `${r.created} new item${r.created === 1 ? "" : "s"} created` : null,
        r.removed ? `${r.removed} no longer included taken out of the collection` : null,
      ].filter(Boolean);
      setMessage(`${parts.join("; ")}.`);
      if (r.warnings?.length) setError(`Some items did not save: ${r.warnings.slice(0, 3).join(" ")}`);
    }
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
      <h2 className="mb-1 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50">Zotero</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        Import records from a Zotero collection, and send the included studies to a &ldquo;
        {INCLUDED_COLLECTION_NAME}&rdquo; collection for citing while you write. Use a group library so the
        whole team shares it.{" "}
        <Link href={`/help/zotero?from=${projectId}`} className="text-teal-700 underline underline-offset-2 dark:text-teal-400">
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
          The Zotero integration needs database migration 0032_zotero.sql. Run it in the Supabase SQL Editor first.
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
              href={libraryUrl(link.library_type, link.library_id)}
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
          {link.last_error && <p className="mt-1 whitespace-pre-line text-xs text-red-600 dark:text-red-400">{link.last_error}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <button onClick={push} disabled={busy !== null || !configured} className={secondary}>
              {busy === "push" ? "Sending..." : "Send included studies to Zotero"}
            </button>
            {link.included_collection_key && (
              <a
                href={libraryUrl(link.library_type, link.library_id, link.included_collection_key)}
                target="_blank"
                rel="noreferrer"
                className={secondary}
              >
                Open the collection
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
