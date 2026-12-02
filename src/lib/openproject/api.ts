import type { OpWorkPackage } from "./stages";
import { idFromHref } from "./stages";

/**
 * SERVER ONLY. A small OpenProject API v3 client. Authentication is
 * HTTP Basic with the user name "apikey" and the API token as password,
 * as OpenProject documents for API tokens.
 */

export class OpError extends Error {
  status: number;
  identifier: string | null;
  constructor(message: string, status: number, identifier: string | null = null) {
    super(message);
    this.status = status;
    this.identifier = identifier;
  }
}

export type OpClient = {
  baseUrl: string;
  get<T>(path: string): Promise<T>;
  send<T>(method: "POST" | "PATCH", path: string, body: unknown): Promise<T>;
};

type HalError = {
  _type?: string;
  errorIdentifier?: string;
  message?: string;
  _embedded?: { errors?: { message?: string }[]; details?: { attribute?: string } };
};

function friendly(status: number, err: HalError | null, path: string): string {
  const msg =
    err?._embedded?.errors?.map((e) => e.message).filter(Boolean).join(" ") ||
    err?.message ||
    "";
  if (status === 401) return "OpenProject rejected the API token. Create a new one under My account > Access tokens > + API token and paste it again.";
  if (status === 403) return `The OpenProject user behind the token is not allowed to do this (${path}). Check its role in the project.${msg ? ` ${msg}` : ""}`;
  if (status === 404) return `OpenProject could not find ${path}, or the token's user cannot see it.`;
  if (status === 409) return "Someone edited the work package at the same moment. Try again.";
  return msg ? `OpenProject: ${msg}` : `OpenProject answered ${status} for ${path}.`;
}

export function opClient(baseUrl: string, token: string): OpClient {
  const auth = `Basic ${Buffer.from(`apikey:${token}`).toString("base64")}`;
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = path.startsWith("http") ? path : `${baseUrl}${path.startsWith("/api/v3") ? path : `/api/v3${path}`}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: auth,
          Accept: "application/hal+json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new OpError(
        `Could not reach OpenProject at ${baseUrl} (${e instanceof Error ? e.message : "network error"}).`,
        0
      );
    }
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const err = json as HalError | null;
      throw new OpError(friendly(res.status, err, path), res.status, err?.errorIdentifier ?? null);
    }
    if (json === null && text) {
      throw new OpError(`${baseUrl} did not answer like an OpenProject server. Check the URL.`, res.status);
    }
    return json as T;
  }
  return {
    baseUrl,
    get: (path) => call("GET", path),
    send: (method, path, body) => call(method, path, body),
  };
}

// ----------------------------------------------------------------------
// Typed helpers
// ----------------------------------------------------------------------

export async function getWorkPackage(op: OpClient, id: number): Promise<OpWorkPackage> {
  return op.get<OpWorkPackage>(`/work_packages/${id}`);
}

/** Child work packages of a parent (id and subject). */
export async function listChildren(op: OpClient, parentId: number): Promise<{ id: number; subject: string }[]> {
  const filters = encodeURIComponent(JSON.stringify([{ parent: { operator: "=", values: [String(parentId)] } }]));
  const res = await op.get<{ _embedded?: { elements?: OpWorkPackage[] } }>(
    `/work_packages?filters=${filters}&pageSize=100`
  );
  return (res._embedded?.elements ?? []).map((w) => ({ id: w.id, subject: w.subject ?? `#${w.id}` }));
}

export type OpStatus = { id: number; name: string; isClosed?: boolean; isDefault?: boolean };

export async function listStatuses(op: OpClient): Promise<OpStatus[]> {
  const res = await op.get<{ _embedded?: { elements?: OpStatus[] } }>(`/statuses`);
  return (res._embedded?.elements ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    isClosed: s.isClosed,
    isDefault: s.isDefault,
  }));
}

/** The type for new stage subtasks: "Task" if the project has it, else the first non-milestone type. */
export async function pickTaskType(op: OpClient, opProjectId: number): Promise<{ href: string } | null> {
  const res = await op.get<{
    _embedded?: { elements?: { id: number; name: string; isMilestone?: boolean }[] };
  }>(`/projects/${opProjectId}/types`);
  const types = res._embedded?.elements ?? [];
  const t =
    types.find((x) => /^task$/i.test(x.name)) ??
    types.find((x) => !x.isMilestone);
  return t ? { href: `/api/v3/types/${t.id}` } : null;
}

export async function createChild(
  op: OpClient,
  args: { opProjectId: number; parentId: number; subject: string; typeHref: string | null; description: string }
): Promise<OpWorkPackage> {
  return op.send<OpWorkPackage>("POST", `/projects/${args.opProjectId}/work_packages?notify=false`, {
    subject: args.subject,
    description: { format: "markdown", raw: args.description },
    _links: {
      parent: { href: `/api/v3/work_packages/${args.parentId}` },
      ...(args.typeHref ? { type: { href: args.typeHref } } : {}),
    },
  });
}

/**
 * Sets the SimpleSLR-owned fields only: % complete and, if mapped, the
 * status. lockVersion guards against overwriting a concurrent edit.
 */
export async function patchProgress(
  op: OpClient,
  wp: OpWorkPackage,
  fields: { percentageDone?: number; statusId?: number }
): Promise<OpWorkPackage> {
  const body: Record<string, unknown> = { lockVersion: wp.lockVersion };
  if (fields.percentageDone !== undefined) body.percentageDone = fields.percentageDone;
  if (fields.statusId !== undefined) {
    body._links = { status: { href: `/api/v3/statuses/${fields.statusId}` } };
  }
  return op.send<OpWorkPackage>("PATCH", `/work_packages/${wp.id}?notify=false`, body);
}

export async function addComment(op: OpClient, wpId: number, text: string): Promise<void> {
  await op.send("POST", `/work_packages/${wpId}/activities?notify=false`, {
    comment: { raw: text },
  });
}

/** Whether % complete is writable for this work package (false in status-based progress mode). */
export async function progressWritable(op: OpClient, wp: OpWorkPackage): Promise<boolean | null> {
  const href = wp._links?.schema?.href;
  if (!href) return null;
  try {
    const schema = await op.get<{ percentageDone?: { writable?: boolean } }>(href);
    return schema.percentageDone?.writable ?? null;
  } catch {
    return null;
  }
}

export type OpPerson = { id: number; name: string; email: string | null };

/**
 * Users who are members of the OpenProject project. Email addresses
 * only come back when the token's user may see them (an admin, or a
 * role with permission to view users' email addresses); without them,
 * the owner pairs people by hand.
 */
export async function listProjectPeople(op: OpClient, opProjectId: number): Promise<OpPerson[]> {
  const filters = encodeURIComponent(JSON.stringify([{ project: { operator: "=", values: [String(opProjectId)] } }]));
  const res = await op.get<{
    _embedded?: { elements?: { _links?: { principal?: { href?: string; title?: string } } }[] };
  }>(`/memberships?filters=${filters}&pageSize=200`);
  const people = new Map<number, OpPerson>();
  for (const m of res._embedded?.elements ?? []) {
    const href = m._links?.principal?.href ?? "";
    // Groups and placeholder users cannot be matched to a person.
    if (!/\/users\/\d+$/.test(href)) continue;
    const id = idFromHref(href);
    if (id === null || people.has(id)) continue;
    people.set(id, { id, name: m._links?.principal?.title ?? `User ${id}`, email: null });
  }
  // Emails, best effort and capped so a big project stays quick.
  const list = [...people.values()].slice(0, 60);
  await Promise.all(
    list.map(async (p) => {
      try {
        const u = await op.get<{ email?: string | null; name?: string }>(`/users/${p.id}`);
        p.email = u.email ? u.email.toLowerCase() : null;
        if (u.name) p.name = u.name;
      } catch {
        /* not visible to the token's user */
      }
    })
  );
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}
