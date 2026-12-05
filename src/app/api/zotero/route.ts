import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { decryptToken, encryptToken, secretKeyConfigured, tokenHint } from "@/lib/openproject/crypto";
import { collectionItemsSince, librariesForKey, listCollections, zoteroClient } from "@/lib/zotero/api";
import { itemToRef, libraryPrefix, type ZoteroRef } from "@/lib/zotero/map";
import { MISSING_TABLES, clientFor, isMissingTables, loadLink, pullFromZotero, pushToZotero } from "@/lib/zotero/sync";

/**
 * Zotero integration API. One route, several actions:
 *   info, collections, items,
 *   pull, push                       any project member
 *   libraries, connect, disconnect   project owners
 * Every Zotero call happens here on the server; the browser never
 * holds the API key once it is saved.
 */

export const maxDuration = 60;

type Body = {
  action?: string;
  projectId?: string;
  apiKey?: string;
  library?: { type?: string; id?: string; name?: string };
  collectionKey?: string;
  auto?: boolean;
};

function errMsg(e: unknown): string {
  if (e instanceof Error) return isMissingTables(e.message) ? MISSING_TABLES : e.message;
  return String(e);
}

function cleanKey(k: string | undefined): string {
  return (k ?? "").trim();
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = ((await req.json().catch(() => null)) ?? {}) as Body;
  const projectId = body.projectId;
  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const { data: me } = await supabase
    .from("project_members")
    .select("role")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!me) return NextResponse.json({ error: "Not a member of this review." }, { status: 403 });
  const owner = me.role === "owner";
  const ownerOnly = () => NextResponse.json({ error: "Only a project owner can change the Zotero connection." });

  const configured = secretKeyConfigured();
  if (!configured && body.action !== "info") {
    return NextResponse.json({
      error:
        "Zotero is not set up on this deployment yet: add OPENPROJECT_SECRET_KEY (a long random string that encrypts saved keys) to the Vercel environment variables and redeploy.",
    });
  }

  try {
    switch (body.action) {
      case "info":
        return NextResponse.json({ configured });

      // Which libraries a pasted key (or the saved one) can reach.
      case "libraries": {
        if (!owner) return ownerOnly();
        let key = cleanKey(body.apiKey);
        if (!key) {
          const { data } = await supabase.rpc("zotero_key", { p_project: projectId });
          if (!data) return NextResponse.json({ error: "Paste your Zotero API key." });
          key = decryptToken(data as string);
        }
        if (!/^[A-Za-z0-9]{16,64}$/.test(key)) {
          return NextResponse.json({ error: "That does not look like a Zotero API key (24 letters and digits)." });
        }
        return NextResponse.json(await librariesForKey(key));
      }

      case "connect": {
        if (!owner) return ownerOnly();
        // A review links to Zotero or Mendeley, not both.
        const { data: mendeley } = await supabase
          .from("mendeley_links")
          .select("project_id")
          .eq("project_id", projectId)
          .maybeSingle();
        if (mendeley) return NextResponse.json({ error: "This review is linked to Mendeley. Disconnect Mendeley first to use Zotero instead." });
        const lib = body.library;
        if (!lib || (lib.type !== "user" && lib.type !== "group") || !/^\d+$/.test(lib.id ?? "")) {
          return NextResponse.json({ error: "Choose a library." });
        }
        const link = await loadLink(supabase, projectId);
        let key = cleanKey(body.apiKey);
        const newKey = key !== "";
        if (!newKey) {
          const { data } = await supabase.rpc("zotero_key", { p_project: projectId });
          if (!data) return NextResponse.json({ error: "Paste your Zotero API key." });
          key = decryptToken(data as string);
        }
        // The key must really reach this library, with write access.
        const { libraries } = await librariesForKey(key);
        const match = libraries.find((l) => l.type === lib.type && l.id === lib.id);
        if (!match) return NextResponse.json({ error: "This key cannot open that library." });
        await zoteroClient(key, libraryPrefix(match.type, match.id)).get(`/${libraryPrefix(match.type, match.id)}/collections?limit=1`);

        const sameLibrary = link && link.library_type === match.type && link.library_id === match.id;
        const row = {
          project_id: projectId,
          library_type: match.type,
          library_id: match.id,
          library_name: match.type === "user" ? "My Library" : match.name,
          last_error: null,
          ...(newKey ? { key_hint: tokenHint(key) } : {}),
          ...(sameLibrary ? {} : { included_collection_key: null, last_pushed_at: null, last_push_count: null }),
          ...(link ? {} : { created_by: user.id }),
        };
        const { error: upErr } = link
          ? await supabase.from("zotero_links").update(row).eq("project_id", projectId)
          : await supabase.from("zotero_links").insert(row);
        if (upErr) throw new Error(upErr.message);
        if (newKey) {
          const { error: kErr } = await supabase.rpc("zotero_set_key", {
            p_project: projectId,
            p_ciphertext: encryptToken(key),
          });
          if (kErr) throw new Error(kErr.message);
        }
        if (link && !sameLibrary) {
          // Item keys belong to the old library.
          await supabase.from("zotero_items").delete().eq("project_id", projectId);
        }
        return NextResponse.json({
          ok: true,
          library: row.library_name,
          warning: match.write
            ? null
            : "This key can read the library but not write to it, so importing works but sending included studies will not. Edit the key on zotero.org to allow write access.",
        });
      }

      case "collections": {
        const link = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ error: "Zotero is not connected for this review." });
        const z = await clientFor(supabase, projectId, link);
        return NextResponse.json({ collections: await listCollections(z) });
      }

      case "items": {
        const key = body.collectionKey ?? "";
        if (!/^[A-Z0-9]{8}$/.test(key)) return NextResponse.json({ error: "Choose a collection." });
        const link = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ error: "Zotero is not connected for this review." });
        const z = await clientFor(supabase, projectId, link);
        const { items, version } = await collectionItemsSince(z, key, 0);
        const refs = items.map(itemToRef).filter((r): r is ZoteroRef => r !== null);
        return NextResponse.json({ refs, skipped: items.length - refs.length, version });
      }

      // Zotero -> SimpleSLR. The background run skips if a teammate
      // pulled in the last five minutes.
      case "pull": {
        const link = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ ok: true, skipped: true });
        if (body.auto && link.last_pulled_at && Date.now() - Date.parse(link.last_pulled_at) < 5 * 60 * 1000) {
          return NextResponse.json({ ok: true, skipped: true });
        }
        return NextResponse.json({ ok: true, ...(await pullFromZotero(supabase, projectId, user.id)) });
      }

      // SimpleSLR -> Zotero.
      case "push":
        return NextResponse.json({ ok: true, ...(await pushToZotero(supabase, projectId)) });

      case "disconnect": {
        if (!owner) return ownerOnly();
        const { error } = await supabase.rpc("zotero_disconnect", { p_project: projectId });
        if (error) throw new Error(error.message);
        return NextResponse.json({ ok: true });
      }

      default:
        return NextResponse.json({ error: "unknown action" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) });
  }
}
