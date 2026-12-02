import { createHash, randomBytes } from "node:crypto";
import {
  collectionPaths,
  type ZoteroCollection,
  type ZoteroItem,
  type ZoteroItemData,
} from "./map";

/**
 * SERVER ONLY. A small Zotero Web API v3 client. The key goes in the
 * Zotero-API-Key header; it never reaches the browser.
 */

const BASE = "https://api.zotero.org";

export class ZoteroError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function friendly(status: number, path: string, body: string): string {
  if (status === 403) {
    return /write/i.test(body) || /POST|PATCH/.test(path)
      ? "The Zotero key cannot write to this library. Edit the key on zotero.org and tick \"Allow write access\" (and Read/Write for the group)."
      : "Zotero refused the key. Check it on zotero.org under Settings > Security > Applications, or create a new one.";
  }
  if (status === 404) return "Zotero could not find that library or collection, or the key cannot see it.";
  if (status === 409) return "The Zotero library is locked by another sync right now. Try again in a minute.";
  if (status === 412) return "The library changed in Zotero while SimpleSLR was working. Try again.";
  if (status === 413) return "Zotero rejected a request as too large.";
  if (status === 429) return "Zotero is rate limiting requests. Try again in a minute.";
  return `Zotero returned ${status}${body ? `: ${body.slice(0, 200)}` : ""}.`;
}

export type ZClient = {
  prefix: string;
  get<T>(path: string): Promise<{ data: T; total: number | null; version: number | null }>;
  /** A stored attachment's file, or null when Zotero has no file for it. */
  file(attachmentKey: string, maxBytes: number): Promise<ArrayBuffer | null>;
  post<T>(path: string, body: unknown, opts?: { writeToken?: boolean }): Promise<T>;
  /** Upload a PDF as a new stored attachment under an item; returns its key. */
  attachPdf(parentKey: string, pdf: ArrayBuffer, filename: string): Promise<string>;
};

export function zoteroClient(apiKey: string, prefix: string): ZClient {
  async function call(method: string, path: string, body?: unknown, writeToken = false): Promise<Response> {
    const headers: Record<string, string> = {
      "Zotero-API-Version": "3",
      "Zotero-API-Key": apiKey,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (writeToken) headers["Zotero-Write-Token"] = randomBytes(16).toString("hex");
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
      // Zotero asks clients to wait on 429 and 503 (Retry-After seconds).
      if ((res.status === 429 || res.status === 503) && attempt < 2) {
        const wait = Math.min(Number(res.headers.get("Retry-After")) || 2, 10);
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new ZoteroError(friendly(res.status, `${method} ${path}`, text), res.status);
      }
      // Backoff asks for a pause before the next request.
      const backoff = Number(res.headers.get("Backoff"));
      if (backoff > 0) await new Promise((r) => setTimeout(r, Math.min(backoff, 10) * 1000));
      return res;
    }
  }
  return {
    prefix,
    async get<T>(path: string) {
      const res = await call("GET", path);
      const total = res.headers.get("Total-Results");
      const version = res.headers.get("Last-Modified-Version");
      return {
        data: (await res.json()) as T,
        total: total === null ? null : Number(total),
        version: version === null ? null : Number(version),
      };
    },
    async attachPdf(parentKey: string, pdf: ArrayBuffer, filename: string) {
      // Zotero's file upload: create the attachment item, ask for an
      // upload slot, send the bytes to storage, then register them.
      const created = await call(
        "POST",
        `/${prefix}/items`,
        [
          {
            itemType: "attachment",
            parentItem: parentKey,
            linkMode: "imported_file",
            title: "Full Text PDF",
            contentType: "application/pdf",
            filename,
            tags: [{ tag: "SimpleSLR" }],
          },
        ],
        true
      );
      const r = (await created.json()) as { successful?: Record<string, { key: string } | string>; failed?: Record<string, { message?: string }> };
      const first = r.successful?.["0"];
      const key = typeof first === "string" ? first : first?.key;
      if (!key) throw new ZoteroError(r.failed?.["0"]?.message ?? "Zotero did not create the attachment.", 500);

      const bytes = Buffer.from(pdf);
      const form = new URLSearchParams({
        md5: createHash("md5").update(bytes).digest("hex"),
        filename,
        filesize: String(bytes.length),
        mtime: String(Date.now()),
      });
      const authRes = await fetch(`${BASE}/${prefix}/items/${key}/file`, {
        method: "POST",
        headers: {
          "Zotero-API-Version": "3",
          "Zotero-API-Key": apiKey,
          "Content-Type": "application/x-www-form-urlencoded",
          "If-None-Match": "*",
        },
        body: form.toString(),
        cache: "no-store",
      });
      if (!authRes.ok) {
        const text = await authRes.text().catch(() => "");
        throw new ZoteroError(
          authRes.status === 413
            ? "Zotero storage is full for this library, so PDFs cannot be added. Free up space or upgrade storage on zotero.org."
            : friendly(authRes.status, `POST file ${key}`, text),
          authRes.status
        );
      }
      const auth = (await authRes.json()) as { exists?: number; url?: string; contentType?: string; prefix?: string; suffix?: string; uploadKey?: string };
      if (auth.exists) return key;
      if (!auth.url || !auth.uploadKey) throw new ZoteroError("Zotero did not offer an upload slot.", 500);

      const up = await fetch(auth.url, {
        method: "POST",
        headers: { "Content-Type": auth.contentType ?? "application/octet-stream" },
        body: Buffer.concat([Buffer.from(auth.prefix ?? "", "utf8"), bytes, Buffer.from(auth.suffix ?? "", "utf8")]),
        cache: "no-store",
      });
      if (up.status !== 201 && !up.ok) throw new ZoteroError(`Zotero file storage refused the upload (${up.status}).`, up.status);

      const reg = await fetch(`${BASE}/${prefix}/items/${key}/file`, {
        method: "POST",
        headers: {
          "Zotero-API-Version": "3",
          "Zotero-API-Key": apiKey,
          "Content-Type": "application/x-www-form-urlencoded",
          "If-None-Match": "*",
        },
        body: new URLSearchParams({ upload: auth.uploadKey }).toString(),
        cache: "no-store",
      });
      if (!reg.ok) throw new ZoteroError(friendly(reg.status, `register file ${key}`, await reg.text().catch(() => "")), reg.status);
      return key;
    },
    async file(attachmentKey: string, maxBytes: number) {
      // Zotero answers with a redirect to its file storage. Follow it by
      // hand so the API key is never sent to the storage host.
      const res = await fetch(`${BASE}/${prefix}/items/${encodeURIComponent(attachmentKey)}/file`, {
        headers: { "Zotero-API-Version": "3", "Zotero-API-Key": apiKey },
        redirect: "manual",
        cache: "no-store",
      });
      if (res.status === 404) return null;
      let target: Response = res;
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("Location");
        if (!loc) return null;
        target = await fetch(loc, { cache: "no-store" });
      }
      if (!target.ok) {
        if (target.status === 404) return null;
        throw new ZoteroError(friendly(target.status, `GET file ${attachmentKey}`, ""), target.status);
      }
      const len = Number(target.headers.get("content-length") ?? 0);
      if (len > maxBytes) return null;
      const buf = await target.arrayBuffer();
      return buf.byteLength > maxBytes ? null : buf;
    },
    async post<T>(path: string, body: unknown, opts?: { writeToken?: boolean }) {
      const res = await call("POST", path, body, opts?.writeToken);
      return (await res.json()) as T;
    },
  };
}

// ----------------------------------------------------------------
// Key and libraries
// ----------------------------------------------------------------

type KeyInfo = {
  userID: number;
  username?: string;
  access?: {
    user?: { library?: boolean; write?: boolean };
    groups?: Record<string, { library?: boolean; write?: boolean }>;
  };
};

export type Library = {
  type: "user" | "group";
  id: string;
  name: string;
  write: boolean;
};

/** Every library the key can read: My Library plus the user's groups. */
export async function librariesForKey(apiKey: string): Promise<{ username: string | null; libraries: Library[] }> {
  const anon = zoteroClient(apiKey, "");
  let info: KeyInfo;
  try {
    info = (await anon.get<KeyInfo>(`/keys/${encodeURIComponent(apiKey)}`)).data;
  } catch (e) {
    if (e instanceof ZoteroError && (e.status === 403 || e.status === 404)) {
      throw new ZoteroError("Zotero does not recognise this key. Copy it again from zotero.org, or create a new one.", 403);
    }
    throw e;
  }
  const libraries: Library[] = [];
  const access = info.access ?? {};
  if (access.user?.library) {
    libraries.push({ type: "user", id: String(info.userID), name: "My Library", write: access.user.write === true });
  }
  const groupAccess = access.groups ?? {};
  if (Object.keys(groupAccess).length > 0) {
    const groups: { id: number; data: { name: string } }[] = [];
    for (let start = 0; start < 1000; start += 100) {
      const page = await anon.get<{ id: number; data: { name: string } }[]>(
        `/users/${info.userID}/groups?limit=100&start=${start}`
      );
      groups.push(...page.data);
      if (page.data.length < 100) break;
    }
    for (const g of groups) {
      const a = groupAccess[String(g.id)] ?? groupAccess.all;
      if (!a?.library) continue;
      libraries.push({ type: "group", id: String(g.id), name: g.data.name, write: a.write === true });
    }
  }
  return { username: info.username ?? null, libraries };
}

// ----------------------------------------------------------------
// Collections and items
// ----------------------------------------------------------------

async function allPages<T>(z: ZClient, path: string, max = 10000): Promise<T[]> {
  const out: T[] = [];
  const sep = path.includes("?") ? "&" : "?";
  for (let start = 0; start < max; start += 100) {
    const page = await z.get<T[]>(`/${z.prefix}${path}${sep}limit=100&start=${start}`);
    out.push(...page.data);
    if (page.data.length < 100 || (page.total !== null && out.length >= page.total)) break;
  }
  return out;
}

export async function listCollections(z: ZClient) {
  return collectionPaths(await rawCollections(z));
}

export async function rawCollections(z: ZClient) {
  return allPages<ZoteroCollection>(z, "/collections");
}

/** Top-level items of a collection (child notes and PDFs excluded). */
export async function collectionItems(z: ZClient, collectionKey: string): Promise<ZoteroItem[]> {
  return allPages<ZoteroItem>(z, `/collections/${encodeURIComponent(collectionKey)}/items/top?format=json`);
}

/** An item's child notes and attachments. */
export async function childrenOf(z: ZClient, itemKey: string): Promise<ZoteroItem[]> {
  return allPages<ZoteroItem>(z, `/items/${encodeURIComponent(itemKey)}/children?format=json`, 500);
}

/**
 * Items (any type) changed in the library since a version, and the
 * library's current version. Children carry data.parentItem.
 */
export async function changedSince(
  z: ZClient,
  since: number,
  max = 2000
): Promise<{ items: ZoteroItem[]; version: number | null; complete: boolean }> {
  const items: ZoteroItem[] = [];
  let version: number | null = null;
  for (let start = 0; start < max; start += 100) {
    const page = await z.get<ZoteroItem[]>(`/${z.prefix}/items?format=json&since=${since}&limit=100&start=${start}`);
    if (version === null) version = page.version;
    items.push(...page.data);
    if (page.data.length < 100) return { items, version, complete: true };
  }
  return { items, version, complete: false };
}

/** Keys of items deleted since a version. */
export async function deletedSince(z: ZClient, since: number): Promise<string[]> {
  const r = await z.get<{ items?: string[] }>(`/${z.prefix}/deleted?since=${since}`);
  return r.data.items ?? [];
}

/** Top-level items of a collection changed since a version. */
export async function collectionItemsSince(
  z: ZClient,
  collectionKey: string,
  since: number
): Promise<{ items: ZoteroItem[]; version: number | null }> {
  const items: ZoteroItem[] = [];
  let version: number | null = null;
  for (let start = 0; start < 10000; start += 100) {
    const page = await z.get<ZoteroItem[]>(
      `/${z.prefix}/collections/${encodeURIComponent(collectionKey)}/items/top?format=json&since=${since}&limit=100&start=${start}`
    );
    if (version === null) version = page.version;
    items.push(...page.data);
    if (page.data.length < 100) break;
  }
  return { items, version };
}

/** Items by key, 50 per request (the API limit for itemKey lists). */
export async function itemsByKey(z: ZClient, keys: string[]): Promise<ZoteroItem[]> {
  const out: ZoteroItem[] = [];
  for (let i = 0; i < keys.length; i += 50) {
    const chunk = keys.slice(i, i + 50);
    const page = await z.get<ZoteroItem[]>(
      `/${z.prefix}/items?format=json&limit=50&itemKey=${chunk.map(encodeURIComponent).join(",")}`
    );
    out.push(...page.data);
  }
  return out;
}

export type WriteResult = {
  successful?: Record<string, { key: string } | string>;
  success?: Record<string, string>;
  unchanged?: Record<string, string>;
  failed?: Record<string, { key?: string; code?: number; message?: string }>;
};

/** Index -> new key from a multi-object write response. */
export function writtenKeys(r: WriteResult): Map<number, string> {
  const out = new Map<number, string>();
  for (const [i, v] of Object.entries(r.successful ?? {})) {
    out.set(Number(i), typeof v === "string" ? v : v.key);
  }
  for (const [i, v] of Object.entries(r.success ?? {})) {
    if (!out.has(Number(i))) out.set(Number(i), v);
  }
  for (const [i, v] of Object.entries(r.unchanged ?? {})) {
    if (!out.has(Number(i))) out.set(Number(i), v);
  }
  return out;
}

export function failures(r: WriteResult): string[] {
  return Object.values(r.failed ?? {}).map((f) => f.message ?? `code ${f.code ?? "?"}`);
}

/** Create up to 50 items per request. Returns keys by input index. */
export async function createItems(
  z: ZClient,
  items: ZoteroItemData[]
): Promise<{ keys: Map<number, string>; errors: string[] }> {
  const keys = new Map<number, string>();
  const errors: string[] = [];
  for (let i = 0; i < items.length; i += 50) {
    const r = await z.post<WriteResult>(`/${z.prefix}/items`, items.slice(i, i + 50), { writeToken: true });
    for (const [j, k] of writtenKeys(r)) keys.set(i + j, k);
    errors.push(...failures(r));
  }
  return { keys, errors };
}

/** Update existing items (PATCH semantics); each needs key and version. */
export async function updateItems(z: ZClient, items: ZoteroItemData[]): Promise<string[]> {
  const errors: string[] = [];
  for (let i = 0; i < items.length; i += 50) {
    const r = await z.post<WriteResult>(`/${z.prefix}/items`, items.slice(i, i + 50));
    errors.push(...failures(r));
  }
  return errors;
}

export async function updateCollections(
  z: ZClient,
  cols: { key: string; version: number; name?: string; parentCollection?: string | false }[]
): Promise<string[]> {
  if (cols.length === 0) return [];
  const r = await z.post<WriteResult>(`/${z.prefix}/collections`, cols);
  return failures(r);
}

export async function createCollection(z: ZClient, name: string, parentCollection?: string): Promise<string> {
  const body = parentCollection ? [{ name, parentCollection }] : [{ name }];
  const r = await z.post<WriteResult>(`/${z.prefix}/collections`, body, { writeToken: true });
  const key = writtenKeys(r).get(0);
  if (!key) throw new ZoteroError(failures(r).join(" ") || "Zotero did not create the collection.", 500);
  return key;
}
