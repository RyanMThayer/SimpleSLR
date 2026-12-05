import { nextLink, type MendeleyAnnotation, type MendeleyDocument, type MendeleyFile, type MendeleyFolder } from "./map";

/**
 * SERVER ONLY. A small Mendeley API client (https://dev.mendeley.com).
 * Tokens never reach the browser. Media types follow Mendeley's own
 * JavaScript SDK (@mendeley/api).
 */

export const API = "https://api.mendeley.com";

export const MT = {
  annotation: "application/vnd.mendeley-annotation.1+json",
  document: "application/vnd.mendeley-document.1+json",
  file: "application/vnd.mendeley-file.1+json",
  folder: "application/vnd.mendeley-folder.1+json",
  groupList: "application/vnd.mendeley-group-list+json",
  profile: "application/vnd.mendeley-profiles.1+json",
} as const;

export class MendeleyError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Mendeley app credentials, set in the Vercel environment. */
export function appConfig(origin: string): { clientId: string; clientSecret: string; redirectUri: string } | null {
  const clientId = process.env.MENDELEY_CLIENT_ID?.trim();
  const clientSecret = process.env.MENDELEY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const redirectUri = process.env.MENDELEY_REDIRECT_URI?.trim() || `${origin}/api/mendeley/callback`;
  return { clientId, clientSecret, redirectUri };
}

export type TokenSet = { access: string; refresh: string | null; expiresAt: string };

async function tokenRequest(form: Record<string, string>, clientId: string, clientSecret: string): Promise<TokenSet> {
  const res = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
    },
    body: new URLSearchParams(form).toString(),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new MendeleyError(
      res.status === 400 || res.status === 401
        ? "Mendeley sign-in expired. A project owner can connect Mendeley again in Project settings."
        : `Mendeley returned ${res.status} on sign-in.`,
      res.status
    );
  }
  const j = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  const ttl = Math.max(60, Number(j.expires_in) || 3600);
  return {
    access: j.access_token,
    refresh: j.refresh_token ?? null,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

export function exchangeCode(code: string, cfg: { clientId: string; clientSecret: string; redirectUri: string }) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri }, cfg.clientId, cfg.clientSecret);
}

export function refreshAccess(refresh: string, cfg: { clientId: string; clientSecret: string; redirectUri: string }) {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refresh, redirect_uri: cfg.redirectUri }, cfg.clientId, cfg.clientSecret);
}

export function authorizeUrl(cfg: { clientId: string; redirectUri: string }, state: string): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: "all",
    state,
  });
  return `${API}/oauth/authorize?${q.toString()}`;
}

function friendly(status: number, what: string): string {
  if (status === 401) return "Mendeley sign-in expired. A project owner can connect Mendeley again in Project settings.";
  if (status === 403) return `Mendeley did not allow ${what}.`;
  if (status === 404) return `Mendeley could not find ${what}.`;
  if (status === 429) return "Mendeley is rate limiting requests. Try again in a minute.";
  return `Mendeley returned ${status} for ${what}.`;
}

export type MClient = {
  groupId: string | null;
  /** Every page of a list endpoint (Link rel="next"), up to maxPages. */
  list<T>(path: string, accept: string, maxPages?: number): Promise<T[]>;
  get<T>(path: string, accept: string): Promise<T>;
  send<T>(method: "POST" | "PATCH" | "DELETE", path: string, contentType: string, body?: unknown, accept?: string): Promise<T | null>;
  /** A file's bytes (Mendeley answers with a signed download link). */
  file(fileId: string, maxBytes: number): Promise<ArrayBuffer | null>;
  upload(documentId: string, pdf: ArrayBuffer, filename: string): Promise<void>;
};

export function mendeleyClient(accessToken: string, groupId: string | null): MClient {
  async function call(method: string, url: string, headers: Record<string, string>, body?: BodyInit, what = "the request") {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url.startsWith("http") ? url : `${API}${url}`, {
        method,
        headers: { Authorization: `Bearer ${accessToken}`, ...headers },
        body,
        cache: "no-store",
        redirect: "manual",
      });
      if ((res.status === 429 || res.status === 503) && attempt < 2) {
        const wait = Math.min(Number(res.headers.get("Retry-After")) || 2, 10);
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      if (res.status >= 400) {
        await res.text().catch(() => "");
        throw new MendeleyError(friendly(res.status, what), res.status);
      }
      return res;
    }
  }

  return {
    groupId,
    async list<T>(path: string, accept: string, maxPages = 40) {
      const out: T[] = [];
      let url: string | null = path;
      for (let page = 0; url && page < maxPages; page++) {
        const res = await call("GET", url, { Accept: accept }, undefined, "a list");
        out.push(...((await res.json()) as T[]));
        url = nextLink(res.headers.get("Link"));
      }
      return out;
    },
    async get<T>(path: string, accept: string) {
      const res = await call("GET", path, { Accept: accept }, undefined, "an item");
      return (await res.json()) as T;
    },
    async send<T>(method: "POST" | "PATCH" | "DELETE", path: string, contentType: string, body?: unknown, accept?: string) {
      const headers: Record<string, string> = {};
      if (body !== undefined) headers["Content-Type"] = contentType;
      if (accept) headers.Accept = accept;
      const res = await call(method, path, headers, body === undefined ? undefined : JSON.stringify(body), "a change");
      if (res.status === 204) return null;
      const text = await res.text().catch(() => "");
      if (!text) {
        // Some creates answer 201 with only a Location header.
        const location = res.headers.get("Location");
        if (!location || !accept) return null;
        const got = await call("GET", location, { Accept: accept }, undefined, "the new item");
        return (await got.json().catch(() => null)) as T | null;
      }
      try {
        return JSON.parse(text) as T;
      } catch {
        return null;
      }
    },
    async file(fileId: string, maxBytes: number) {
      const res = await call("GET", `/files/${encodeURIComponent(fileId)}`, {}, undefined, "a file");
      const location = res.headers.get("Location");
      const dl = location ? await fetch(location, { cache: "no-store" }) : res;
      if (!dl.ok) return null;
      const size = Number(dl.headers.get("Content-Length"));
      if (size && size > maxBytes) return null;
      const buf = await dl.arrayBuffer();
      return buf.byteLength > maxBytes ? null : buf;
    },
    async upload(documentId: string, pdf: ArrayBuffer, filename: string) {
      await call(
        "POST",
        "/files",
        {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"`,
          Link: `<${API}/documents/${documentId}>; rel="document"`,
          Accept: MT.file,
        },
        new Uint8Array(pdf),
        "the PDF upload"
      );
    },
  };
}

// ----------------------------------------------------------------
// Typed helpers
// ----------------------------------------------------------------

function scope(m: MClient, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ limit: "500", ...extra });
  if (m.groupId) q.set("group_id", m.groupId);
  return q.toString();
}

export async function myProfile(m: MClient): Promise<{ display_name?: string }> {
  return m.get<{ display_name?: string }>("/profiles/me", MT.profile);
}

export async function listGroups(m: MClient): Promise<{ id: string; name: string }[]> {
  const groups = await m.list<{ id: string; name: string }>("/groups/v2?limit=500", MT.groupList);
  return groups.map((g) => ({ id: g.id, name: g.name }));
}

export function listFolders(m: MClient): Promise<MendeleyFolder[]> {
  return m.list<MendeleyFolder>(`/folders?${scope(m)}`, MT.folder);
}

export async function folderDocumentIds(m: MClient, folderId: string): Promise<string[]> {
  const rows = await m.list<{ id: string }>(`/folders/${encodeURIComponent(folderId)}/documents?limit=500`, MT.document);
  return rows.map((r) => r.id);
}

/** Documents of the library, optionally only those changed since a time. */
export function libraryDocuments(m: MClient, modifiedSince?: string | null): Promise<MendeleyDocument[]> {
  const extra: Record<string, string> = { view: "all" };
  if (modifiedSince) extra.modified_since = modifiedSince;
  return m.list<MendeleyDocument>(`/documents?${scope(m, extra)}`, MT.document);
}

export function getDocument(m: MClient, id: string): Promise<MendeleyDocument> {
  return m.get<MendeleyDocument>(`/documents/${encodeURIComponent(id)}?view=all`, MT.document);
}

export async function createDocument(m: MClient, doc: Record<string, unknown>): Promise<string | null> {
  const created = await m.send<MendeleyDocument>("POST", "/documents", MT.document, doc, MT.document);
  return created?.id ?? null;
}

export async function setTags(m: MClient, id: string, tags: string[]): Promise<void> {
  await m.send("PATCH", `/documents/${encodeURIComponent(id)}`, MT.document, { tags }, MT.document);
}

export async function createFolder(m: MClient, name: string, parentId?: string): Promise<string> {
  const body: Record<string, string> = { name };
  if (parentId) body.parent_id = parentId;
  if (m.groupId) body.group_id = m.groupId;
  const f = await m.send<MendeleyFolder>("POST", "/folders", MT.folder, body, MT.folder);
  if (!f?.id) throw new MendeleyError("Mendeley did not return the new folder.", 500);
  return f.id;
}

/** Renames a folder in place; its documents stay in it. */
export async function renameFolder(m: MClient, folderId: string, name: string): Promise<void> {
  await m.send(
    "PATCH",
    `/folders/${encodeURIComponent(folderId)}`,
    "application/vnd.mendeley-folder-update.1+json",
    { name },
    MT.folder
  );
}

export async function addToFolder(m: MClient, folderId: string, documentId: string): Promise<void> {
  await m.send("POST", `/folders/${encodeURIComponent(folderId)}/documents`, MT.document, { id: documentId });
}

export async function removeFromFolder(m: MClient, folderId: string, documentId: string): Promise<void> {
  await m.send("DELETE", `/folders/${encodeURIComponent(folderId)}/documents/${encodeURIComponent(documentId)}`, MT.document);
}

export function documentFiles(m: MClient, documentId: string): Promise<MendeleyFile[]> {
  return m.list<MendeleyFile>(`/files?document_id=${encodeURIComponent(documentId)}`, MT.file, 2);
}

export function documentAnnotations(m: MClient, documentId: string): Promise<MendeleyAnnotation[]> {
  return m.list<MendeleyAnnotation>(`/annotations?document_id=${encodeURIComponent(documentId)}&limit=200`, MT.annotation, 2);
}

/** Documents whose annotations changed since a time (notes added or edited). */
export async function annotatedSince(m: MClient, since: string): Promise<Set<string>> {
  const rows = await m.list<MendeleyAnnotation>(
    `/annotations?${scope(m, { modified_since: since })}`,
    MT.annotation,
    10
  );
  return new Set(rows.map((a) => a.document_id).filter((d): d is string => Boolean(d)));
}

export async function createNote(m: MClient, documentId: string, text: string): Promise<string | null> {
  const a = await m.send<MendeleyAnnotation>(
    "POST",
    "/annotations",
    MT.annotation,
    { document_id: documentId, type: "note", text },
    MT.annotation
  );
  return a?.id ?? null;
}

export async function updateNote(m: MClient, annotationId: string, text: string): Promise<void> {
  await m.send("PATCH", `/annotations/${encodeURIComponent(annotationId)}`, MT.annotation, { text }, MT.annotation);
}
