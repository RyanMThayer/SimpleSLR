import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { secretKeyConfigured } from "@/lib/openproject/crypto";
import { appConfig, listFolders, listGroups } from "@/lib/mendeley/api";
import { folderPaths } from "@/lib/mendeley/map";
import {
  MISSING_TABLES,
  clientFor,
  folderRefs,
  isMissingTables,
  loadLink,
  pullFromMendeley,
  pushToMendeley,
} from "@/lib/mendeley/sync";

/**
 * Mendeley integration API. One route, several actions:
 *   info, folders, items, pull, push     any project member
 *   libraries, choose, disconnect        project owners
 * Connecting itself goes through Mendeley sign-in
 * (/api/mendeley/connect and /api/mendeley/callback). Every Mendeley
 * call happens here on the server; tokens never reach the browser.
 */

export const maxDuration = 60;

type Body = {
  action?: string;
  projectId?: string;
  library?: { type?: string; id?: string | null; name?: string };
  folderId?: string;
  auto?: boolean;
};

function errMsg(e: unknown): string {
  if (e instanceof Error) return isMissingTables(e.message) ? MISSING_TABLES : e.message;
  return String(e);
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
  const ownerOnly = () => NextResponse.json({ error: "Only a project owner can change the Mendeley connection." });
  const origin = new URL(req.url).origin;
  const configured = secretKeyConfigured() && appConfig(origin) !== null;

  if (body.action === "info") return NextResponse.json({ configured });
  if (!configured) return NextResponse.json({ error: "Mendeley is not set up on this deployment yet." });

  try {
    switch (body.action) {
      // The personal library and the private groups the signed-in account can use.
      case "libraries": {
        if (!owner) return ownerOnly();
        const link = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ error: "Mendeley is not connected for this review." });
        const m = await clientFor(supabase, projectId, { library_type: "user", group_id: null }, origin);
        const groups = await listGroups(m).catch(() => []);
        return NextResponse.json({
          libraries: [
            { type: "user", id: null, name: "My Library" },
            ...groups.map((g) => ({ type: "group", id: g.id, name: g.name })),
          ],
        });
      }

      case "choose": {
        if (!owner) return ownerOnly();
        const lib = body.library;
        const isGroup = lib?.type === "group";
        if (!lib || (lib.type !== "user" && !isGroup) || (isGroup && !/^[0-9a-f-]{36}$/i.test(lib.id ?? ""))) {
          return NextResponse.json({ error: "Choose a library." });
        }
        const link = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ error: "Mendeley is not connected for this review." });
        const same = link.library_type === lib.type && (link.group_id ?? null) === (isGroup ? lib.id : null);
        if (same) return NextResponse.json({ ok: true });
        // The account must really reach this library.
        const m = await clientFor(supabase, projectId, { library_type: lib.type as "user" | "group", group_id: isGroup ? lib.id! : null }, origin);
        await listFolders(m);
        const { error } = await supabase
          .from("mendeley_links")
          .update({
            library_type: lib.type,
            group_id: isGroup ? lib.id : null,
            library_name: isGroup ? (lib.name ?? "Group") : "My Library",
            parent_folder_id: null,
            stage_folders: {},
            synced_since: null,
            capabilities: {},
            last_pushed_at: null,
            last_push_count: null,
            last_error: null,
          })
          .eq("project_id", projectId);
        if (error) throw new Error(error.message);
        // Document ids belong to the old library.
        await supabase.from("mendeley_items").delete().eq("project_id", projectId);
        await supabase.from("mendeley_watches").delete().eq("project_id", projectId);
        return NextResponse.json({ ok: true });
      }

      case "folders": {
        const link = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ error: "Mendeley is not connected for this review." });
        const m = await clientFor(supabase, projectId, link, origin);
        const folders = folderPaths(await listFolders(m)).map((f) => ({ key: f.id, path: f.path, numItems: null }));
        return NextResponse.json({ collections: folders });
      }

      case "items": {
        const id = body.folderId ?? "";
        if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Choose a collection." });
        const link = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ error: "Mendeley is not connected for this review." });
        const m = await clientFor(supabase, projectId, link, origin);
        return NextResponse.json(await folderRefs(m, id));
      }

      // Mendeley -> SimpleSLR. The background run skips if a teammate
      // pulled in the last five minutes.
      case "pull": {
        const link = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ ok: true, skipped: true });
        if (body.auto && link.last_pulled_at && Date.now() - Date.parse(link.last_pulled_at) < 5 * 60 * 1000) {
          return NextResponse.json({ ok: true, skipped: true });
        }
        return NextResponse.json({ ok: true, ...(await pullFromMendeley(supabase, projectId, user.id, origin)) });
      }

      // SimpleSLR -> Mendeley.
      case "push":
        return NextResponse.json({ ok: true, ...(await pushToMendeley(supabase, projectId, origin)) });

      case "disconnect": {
        if (!owner) return ownerOnly();
        const { error } = await supabase.rpc("mendeley_disconnect", { p_project: projectId });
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
